#!/usr/bin/env python3
"""Real-time Taiwan stock industry money flow aggregator.

Computes per-industry money flow (in 100M NTD / 億元), weighted change%, market turnover
share%, advancing/declining counts, and top constituent stocks strictly from official
TWSE/TPEx industry classifications and real market quotes (XQ DDE live + TWSE/TPEx full
market snapshot). Zero mock data is ever generated.
"""

from __future__ import annotations

import datetime as dt
import json
import re
import threading
import time
from pathlib import Path
from typing import Any

from invest_report_pdf_data import _is_etf_code, _load_tw_industry_map

TZ_TW = dt.timezone(dt.timedelta(hours=8))

_FLOW_LOCK = threading.Lock()
_FLOW_CACHE: dict[str, tuple[float, dict[str, Any]]] = {}


def _is_regular_stock_code(code: str) -> bool:
    c = str(code or "").strip()
    if not c or _is_etf_code(c):
        return False
    # Exclude 6-digit warrants (03xxxx~08xxxx) and ETNs (02xxxx)
    if c.startswith("02") and len(c) >= 6:
        return False
    if len(c) >= 6 and c[0] == "0" and c[1] in "345678":
        return False
    return bool(re.fullmatch(r"[1-9]\d{3}[A-Z]?", c))


def _load_prev_sector_totals(
    cache_dir: Path,
    market: str,
    cur_trade_date: str,
) -> tuple[str, dict[str, float]]:
    """Load previous trading day's sector total turnover (億元) if available locally."""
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
        # Keep latest 10 trading dates per market
        keys_sorted = sorted(by_mkt.keys())
        if len(keys_sorted) > 10:
            for old_k in keys_sorted[:-10]:
                by_mkt.pop(old_k, None)
        obj[market] = by_mkt
        hist_path.write_text(json.dumps(obj, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    except Exception:
        pass


def build_sector_money_flow(
    merged_quotes: dict[str, dict[str, Any]],
    data_dir: Path,
    cache_dir: Path,
    market: str = "all",
    is_market_open: bool = False,
    force: bool = False,
) -> dict[str, Any]:
    mkt_key = market if market in {"all", "tse", "otc"} else "all"
    ttl = 15.0 if is_market_open else 90.0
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

    # Aggregate real turnover & price performance per official TWSE/TPEx industry
    buckets: dict[str, dict[str, Any]] = {}
    trade_date_counts: dict[str, int] = {}
    total_market_amt = 0.0
    total_up_amt = 0.0
    total_down_amt = 0.0
    total_stocks = 0
    live_override_cnt = 0

    for code, q in (merged_quotes or {}).items():
        if not isinstance(q, dict) or not _is_regular_stock_code(code):
            continue
        sec_name = sectors_map.get(code)
        if not sec_name:
            continue
        q_mkt = str(q.get("market") or "tse").strip().lower()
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
            live_override_cnt += 1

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

        bk["stocks"].append({
            "code": code,
            "name": str(q.get("name") or names_map.get(code) or code).strip(),
            "market": q_mkt,
            "price": round(price, 2),
            "change": round(chg, 2),
            "changePct": round(chg_pct, 2),
            "volume": int(round(vol_lots)),
            "amountB": round(amt_ntd / 1e8, 2),
            "_amt": amt_ntd,
        })

    trade_date = max(trade_date_counts.items(), key=lambda kv: kv[1])[0] if trade_date_counts else dt.datetime.now(TZ_TW).strftime("%Y/%m/%d")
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
    _save_sector_totals_snapshot(cache_dir, mkt_key, trade_date, cur_totals_b)

    now_tw = dt.datetime.now(TZ_TW).strftime("%H:%M:%S")
    src_lbl = "TWSE/TPEx 官方全市場行情" + (f"＋即時報價({live_override_cnt})" if live_override_cnt > 0 else "")
    payload = {
        "ok": True,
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
