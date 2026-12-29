#!/usr/bin/env python3
"""Real-time Taiwan stock industry money flow aggregator.

Computes per-industry money flow (in 100M NTD / 億元), weighted change%, market turnover
share%, advancing/declining counts, and top constituent stocks strictly from official
TWSE/TPEx industry classifications and real market quotes:
  - Intraday / before official close tables update: Live Cnyes full-market batch quotes
    (~1,900 TWSE+TPEx stocks in ~1.5s) overlaid with live XQ DDE quotes.
  - After official TWSE/TPEx close tables publish for today: Official TWSE STOCK_DAY_ALL
    (exact TradeValue) + TPEx tpex_mainboard_quotes (exact TransactionAmount).
Zero mock data is ever generated.
"""

from __future__ import annotations

import concurrent.futures
import datetime as dt
import json
import re
import ssl
import threading
import time
import urllib.request
from pathlib import Path
from typing import Any

from invest_report_pdf_data import _is_etf_code, _load_tw_industry_map

TZ_TW = dt.timezone(dt.timedelta(hours=8))
SSL_CTX = ssl._create_unverified_context()
HTTP_HEADERS = {
    "User-Agent": (
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
        "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36"
    ),
}

_FLOW_LOCK = threading.Lock()
_FLOW_CACHE: dict[str, tuple[float, dict[str, Any]]] = {}

_CNYES_ALL_LOCK = threading.Lock()
_CNYES_ALL_CACHE: tuple[float, dict[str, dict[str, Any]]] | None = None


def _is_regular_stock_code(code: str) -> bool:
    c = str(code or "").strip()
    if not c or _is_etf_code(c):
        return False
    if c.startswith("02") and len(c) >= 6:
        return False
    if len(c) >= 6 and c[0] == "0" and c[1] in "345678":
        return False
    return bool(re.fullmatch(r"[1-9]\d{3}[A-Z]?", c))


def _load_market_map(data_dir: Path) -> dict[str, str]:
    out: dict[str, str] = {}
    fp = data_dir / "market_directory.json"
    if fp.exists():
        try:
            raw = json.loads(fp.read_text(encoding="utf-8"))
            for it in (raw.get("stocks") or []):
                c = str(it.get("code") or "").strip()
                m = str(it.get("market") or "tse").strip().lower()
                if c and m in {"tse", "otc"}:
                    out[c] = m
        except Exception:
            pass
    return out


def fetch_cnyes_full_market_live(
    codes: list[str],
    market_map: dict[str, str],
    names_map: dict[str, str],
    ttl_sec: float = 10.0,
    force: bool = False,
) -> dict[str, dict[str, Any]]:
    """Fetch live intraday quotes for all regular TWSE+TPEx stocks from Cnyes in parallel (~1.5s)."""
    global _CNYES_ALL_CACHE
    now_mono = time.monotonic()
    if not force:
        with _CNYES_ALL_LOCK:
            if _CNYES_ALL_CACHE and (now_mono - _CNYES_ALL_CACHE[0]) < ttl_sec:
                return _CNYES_ALL_CACHE[1]

    chunks = [codes[i : i + 100] for i in range(0, len(codes), 100)]

    def _fetch_chunk(ch: list[str]) -> list[dict[str, Any]]:
        syms = ",".join(f"TWS:{c}:STOCK" for c in ch)
        url = f"https://ws.api.cnyes.com/ws/api/v1/quote/quotes/{syms}"
        try:
            req = urllib.request.Request(url, headers=HTTP_HEADERS)
            with urllib.request.urlopen(req, context=SSL_CTX, timeout=6.0) as resp:
                obj = json.loads(resp.read().decode("utf-8", errors="replace"))
            return obj.get("data") or []
        except Exception:
            return []

    out: dict[str, dict[str, Any]] = {}
    with concurrent.futures.ThreadPoolExecutor(max_workers=12) as pool:
        for rows in pool.map(_fetch_chunk, chunks):
            for it in rows:
                if not isinstance(it, dict):
                    continue
                raw_sym = str(it.get("0") or "")
                parts = raw_sym.split(":")
                if len(parts) < 2:
                    continue
                code = parts[1].strip()
                px = it.get("6")
                if px is None:
                    continue
                try:
                    price = float(px)
                except (TypeError, ValueError):
                    continue
                if price <= 0:
                    continue
                prev_c = float(it.get("21") or price)
                chg = float(it["11"]) if it.get("11") is not None else (price - prev_c)
                chg_pct = float(it["56"]) if it.get("56") is not None else ((chg / prev_c * 100.0) if prev_c > 0 else 0.0)
                vol_lots = float(it.get("200013") or 0.0)
                ts_val = int(it.get("200007") or 0)
                if ts_val > 1_000_000_000:
                    d_dt = dt.datetime.fromtimestamp(ts_val, TZ_TW)
                    d_str = d_dt.strftime("%Y/%m/%d")
                    t_str = d_dt.strftime("%H:%M:%S")
                else:
                    d_dt = dt.datetime.now(TZ_TW)
                    d_str = d_dt.strftime("%Y/%m/%d")
                    t_str = d_dt.strftime("%H:%M:%S")
                out[code] = {
                    "code": code,
                    "name": str(it.get("200009") or names_map.get(code) or code).strip(),
                    "market": market_map.get(code, "tse"),
                    "price": round(price, 2),
                    "prevClose": round(prev_c, 2),
                    "change": round(chg, 2),
                    "changePct": round(chg_pct, 2),
                    "volume": int(round(vol_lots)),
                    "amount": round(price * vol_lots * 1000.0, 2),
                    "date": d_str,
                    "time": t_str,
                    "source": "cnyes_live",
                }

    if out:
        with _CNYES_ALL_LOCK:
            _CNYES_ALL_CACHE = (now_mono, out)
        return out
    with _CNYES_ALL_LOCK:
        return _CNYES_ALL_CACHE[1] if _CNYES_ALL_CACHE else {}


def _is_tw_cash_live_window() -> bool:
    """True on weekdays between 09:00 and 14:35 TW time (before TWSE/TPEx official close tables settle)."""
    now = dt.datetime.now(TZ_TW)
    if now.weekday() >= 5:
        return False
    hhmm = now.hour * 100 + now.minute
    return 900 <= hhmm <= 1435


def _load_prev_sector_totals(
    cache_dir: Path,
    market: str,
    cur_trade_date: str,
) -> tuple[str, dict[str, float]]:
    hist_path = cache_dir / "sector_flow_history.json"
    if not hist_path.exists():
        return "", {}
    try:
        obj = json.loads(hist_path.read_text(encoding="utf-8"))
        if not isinstance(obj, dict):
            return "", {}
        by_mkt = obj.get(market)
        if not isinstance(by_mkt, dict):
            return "", {}
        prev_dates = sorted(d for d in by_mkt.keys() if d and (not cur_trade_date or d < cur_trade_date))
        if not prev_dates:
            return "", {}
        last_d = prev_dates[-1]
        rec = by_mkt.get(last_d)
        if isinstance(rec, dict):
            return last_d, {str(k): float(v) for k, v in rec.items() if isinstance(v, (int, float))}
    except Exception:
        pass
    return "", {}


def _save_sector_totals_snapshot(
    cache_dir: Path,
    market: str,
    trade_date: str,
    totals_by_sector: dict[str, float],
) -> None:
    if not trade_date or not totals_by_sector:
        return
    try:
        cache_dir.mkdir(parents=True, exist_ok=True)
        hist_path = cache_dir / "sector_flow_history.json"
        obj: dict[str, Any] = {}
        if hist_path.exists():
            try:
                loaded = json.loads(hist_path.read_text(encoding="utf-8"))
                if isinstance(loaded, dict):
                    obj = loaded
            except Exception:
                obj = {}
        by_mkt = obj.get(market)
        if not isinstance(by_mkt, dict):
            by_mkt = {}
        by_mkt[trade_date] = {k: round(float(v), 2) for k, v in totals_by_sector.items()}
        keys_sorted = sorted(by_mkt.keys())
        if len(keys_sorted) > 10:
            for old_k in keys_sorted[:-10]:
                by_mkt.pop(old_k, None)
        obj[market] = by_mkt
        hist_path.write_text(json.dumps(obj, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    except Exception:
        pass


def build_sector_money_flow(
    snap_quotes: dict[str, dict[str, Any]],
    dde_quotes: dict[str, dict[str, Any]],
    data_dir: Path,
    cache_dir: Path,
    market: str = "all",
    is_market_open: bool = False,
    force: bool = False,
) -> dict[str, Any]:
    mkt_key = market if market in {"all", "tse", "otc"} else "all"
    in_live_window = _is_tw_cash_live_window()
    ttl = 8.0 if in_live_window else 60.0
    now_mono = time.monotonic()

    if not force:
        with _FLOW_LOCK:
            hit = _FLOW_CACHE.get(mkt_key)
            if hit and (now_mono - hit[0]) < ttl:
                return hit[1]

    sectors_map, names_map = _load_tw_industry_map(data_dir)
    if not sectors_map:
        return {
            "ok": False,
            "error": "無法載入 TWSE/TPEx 官方產業分類表",
            "sectors": [],
        }

    market_map = _load_market_map(data_dir)
    regular_codes = [c for c in sectors_map.keys() if _is_regular_stock_code(c)]

    # Determine snapshot date from official close tables
    snap_dates: dict[str, int] = {}
    for c, q in (snap_quotes or {}).items():
        if isinstance(q, dict) and q.get("date"):
            d0 = str(q["date"])[:10]
            snap_dates[d0] = snap_dates.get(d0, 0) + 1
    snap_main_date = max(snap_dates.items(), key=lambda kv: kv[1])[0] if snap_dates else ""
    today_tw = dt.datetime.now(TZ_TW).strftime("%Y/%m/%d")

    # Fetch live Cnyes full-market quotes whenever we are in live cash window OR snapshot lags behind today
    need_cnyes_live = in_live_window or (dt.datetime.now(TZ_TW).weekday() < 5 and snap_main_date < today_tw)
    cnyes_live_map: dict[str, dict[str, Any]] = {}
    if need_cnyes_live:
        cnyes_live_map = fetch_cnyes_full_market_live(
            codes=regular_codes,
            market_map=market_map,
            names_map=names_map,
            ttl_sec=8.0 if in_live_window else 45.0,
            force=force,
        )

    cnyes_dates: dict[str, int] = {}
    for q in cnyes_live_map.values():
        d0 = str(q.get("date") or "")[:10]
        if d0:
            cnyes_dates[d0] = cnyes_dates.get(d0, 0) + 1
    cnyes_main_date = max(cnyes_dates.items(), key=lambda kv: kv[1])[0] if cnyes_dates else ""

    # Use live Cnyes as primary when it has today's live session (or newer date than close snapshot)
    use_live_primary = bool(cnyes_live_map) and (in_live_window or (cnyes_main_date and cnyes_main_date > snap_main_date))

    effective_quotes: dict[str, dict[str, Any]] = {}
    if use_live_primary:
        effective_quotes.update(cnyes_live_map)
        # Overlay XQ DDE live quotes if XQ DDE is on the same or newer trading date
        for c, lq in (dde_quotes or {}).items():
            if not isinstance(lq, dict) or float(lq.get("price") or 0) <= 0:
                continue
            lq_date = str(lq.get("date") or "")[:10]
            if cnyes_main_date and lq_date and lq_date < cnyes_main_date:
                continue
            if float(lq.get("volume") or 0) <= 0:
                continue
            base = dict(effective_quotes.get(c) or {})
            prev_name = base.get("name")
            base.update(lq)
            if prev_name and "\ufffd" not in str(prev_name):
                base["name"] = prev_name
            elif "\ufffd" in str(base.get("name") or ""):
                base["name"] = names_map.get(c) or c
            if not base.get("market"):
                base["market"] = market_map.get(c, "tse")
            effective_quotes[c] = base
    else:
        if snap_quotes:
            effective_quotes.update(snap_quotes)
        for c, lq in (dde_quotes or {}).items():
            if isinstance(lq, dict) and float(lq.get("price") or 0) > 0 and float(lq.get("volume") or 0) > 0:
                lq_date = str(lq.get("date") or "")[:10]
                if snap_main_date and lq_date and lq_date < snap_main_date:
                    continue
                base = dict(effective_quotes.get(c) or {})
                prev_name = base.get("name")
                base.update(lq)
                if prev_name and "\ufffd" not in str(prev_name):
                    base["name"] = prev_name
                elif "\ufffd" in str(base.get("name") or ""):
                    base["name"] = names_map.get(c) or c
                effective_quotes[c] = base

    buckets: dict[str, dict[str, Any]] = {}
    trade_date_counts: dict[str, int] = {}
    total_market_amt = 0.0
    total_up_amt = 0.0
    total_down_amt = 0.0
    total_stocks = 0
    live_cnt = 0

    for code, q in effective_quotes.items():
        if not isinstance(q, dict) or not _is_regular_stock_code(code):
            continue
        sec_name = sectors_map.get(code)
        if not sec_name:
            continue
        q_mkt = str(q.get("market") or market_map.get(code, "tse")).strip().lower()
        if q_mkt not in {"tse", "otc"}:
            continue
        if mkt_key != "all" and q_mkt != mkt_key:
            continue

        price = float(q.get("price") or 0.0)
        if price <= 0:
            continue
        prev_c = float(q.get("prevClose") or 0.0)
        chg = float(q.get("change") if q.get("change") is not None else (price - prev_c if prev_c > 0 else 0.0))
        if q.get("changePct") is not None:
            chg_pct = float(q.get("changePct") or 0.0)
        elif prev_c > 0:
            chg_pct = (chg / prev_c) * 100.0
        else:
            chg_pct = 0.0

        vol_lots = float(q.get("volume") or 0.0)
        amt_ntd = float(q.get("amount") or 0.0)
        if amt_ntd <= 0 and vol_lots > 0:
            amt_ntd = price * vol_lots * 1000.0
        if amt_ntd <= 0:
            continue

        d_str = str(q.get("date") or "").strip()[:10]
        if d_str:
            trade_date_counts[d_str] = trade_date_counts.get(d_str, 0) + 1
        if str(q.get("source") or "") in {"xq_dde", "twse_mis", "cnyes_live"}:
            live_cnt += 1

        bk = buckets.get(sec_name)
        if bk is None:
            bk = {
                "name": sec_name,
                "totalAmt": 0.0,
                "upAmt": 0.0,
                "downAmt": 0.0,
                "flatAmt": 0.0,
                "weightedChgSum": 0.0,
                "chgPctSum": 0.0,
                "upCount": 0,
                "downCount": 0,
                "flatCount": 0,
                "stockCount": 0,
                "stocks": [],
            }
            buckets[sec_name] = bk

        bk["totalAmt"] += amt_ntd
        bk["weightedChgSum"] += amt_ntd * chg_pct
        bk["chgPctSum"] += chg_pct
        bk["stockCount"] += 1
        total_stocks += 1
        total_market_amt += amt_ntd

        if chg > 1e-6 or chg_pct > 1e-6:
            bk["upAmt"] += amt_ntd
            bk["upCount"] += 1
            total_up_amt += amt_ntd
        elif chg < -1e-6 or chg_pct < -1e-6:
            bk["downAmt"] += amt_ntd
            bk["downCount"] += 1
            total_down_amt += amt_ntd
        else:
            bk["flatAmt"] += amt_ntd
            bk["flatCount"] += 1

        raw_nm = str(names_map.get(code) or q.get("name") or code).strip()
        if "\ufffd" in raw_nm or not raw_nm:
            q_nm = str(q.get("name") or "").strip()
            raw_nm = q_nm if (q_nm and "\ufffd" not in q_nm) else code
        bk["stocks"].append({
            "code": code,
            "name": raw_nm,
            "market": q_mkt,
            "price": round(price, 2),
            "change": round(chg, 2),
            "changePct": round(chg_pct, 2),
            "volume": int(round(vol_lots)),
            "amountB": round(amt_ntd / 1e8, 2),
            "_amt": amt_ntd,
        })

    trade_date = max(trade_date_counts.items(), key=lambda kv: kv[1])[0] if trade_date_counts else today_tw
    prev_date, prev_totals = _load_prev_sector_totals(cache_dir, mkt_key, trade_date)
    has_prev_delta = bool(prev_totals)

    sectors_out: list[dict[str, Any]] = []
    cur_totals_b: dict[str, float] = {}

    for sec_name, bk in buckets.items():
        tot_b = bk["totalAmt"] / 1e8
        up_b = bk["upAmt"] / 1e8
        dn_b = bk["downAmt"] / 1e8
        net_b = up_b - dn_b
        w_chg = (bk["weightedChgSum"] / bk["totalAmt"]) if bk["totalAmt"] > 0 else 0.0
        avg_chg = (bk["chgPctSum"] / bk["stockCount"]) if bk["stockCount"] > 0 else 0.0
        share_pct = (bk["totalAmt"] / total_market_amt * 100.0) if total_market_amt > 0 else 0.0
        cur_totals_b[sec_name] = tot_b

        delta_b: float | None = None
        if has_prev_delta and sec_name in prev_totals:
            delta_b = round(tot_b - prev_totals[sec_name], 2)

        top_stks = sorted(bk["stocks"], key=lambda s: s["_amt"], reverse=True)[:15]
        for s in top_stks:
            s.pop("_amt", None)

        sectors_out.append({
            "name": sec_name,
            "totalAmtB": round(tot_b, 2),
            "upAmtB": round(up_b, 2),
            "downAmtB": round(dn_b, 2),
            "netFlowB": round(net_b, 2),
            "deltaAmtB": delta_b,
            "sharePct": round(share_pct, 2),
            "changePct": round(w_chg, 2),
            "avgChangePct": round(avg_chg, 2),
            "upCount": bk["upCount"],
            "downCount": bk["downCount"],
            "flatCount": bk["flatCount"],
            "stockCount": bk["stockCount"],
            "topStocks": top_stks,
        })

    sectors_out.sort(key=lambda x: (-x["netFlowB"], -x["totalAmtB"]))
    if not use_live_primary:
        _save_sector_totals_snapshot(cache_dir, mkt_key, trade_date, cur_totals_b)

    now_tw = dt.datetime.now(TZ_TW).strftime("%H:%M:%S")
    is_live_now = bool(use_live_primary and (in_live_window or is_market_open))
    src_lbl = (
        f"盤中即時 · 全市場 {live_cnt} 檔"
        if is_live_now
        else ("當日最新即時彙整" if use_live_primary else "TWSE/TPEx 官方收盤彙整")
    )
    payload = {
        "ok": True,
        "isLive": is_live_now,
        "market": mkt_key,
        "tradeDate": trade_date,
        "prevTradeDate": prev_date,
        "updatedAt": now_tw,
        "source": src_lbl,
        "totalMarketAmtB": round(total_market_amt / 1e8, 2),
        "totalUpAmtB": round(total_up_amt / 1e8, 2),
        "totalDownAmtB": round(total_down_amt / 1e8, 2),
        "totalNetFlowB": round((total_up_amt - total_down_amt) / 1e8, 2),
        "sectorCount": len(sectors_out),
        "stockCount": total_stocks,
        "hasPrevDelta": has_prev_delta,
        "sectors": sectors_out,
    }
    with _FLOW_LOCK:
        _FLOW_CACHE[mkt_key] = (now_mono, payload)
    return payload
