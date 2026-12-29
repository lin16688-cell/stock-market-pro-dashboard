#!/usr/bin/env python3
"""Unified Taiwan market quote & directory service (Single Source of Truth).

Centralizes all Taiwan market data resolution so every endpoint
(`/api/xq_groups`, `/api/quotes`, `/api/smart_screener`, `/api/special_quotes`,
and `/api/historical`) shares one consistent, fast, thread-safe pipeline:

  Priority 1: Live XQ DDE quotes (real-time tick stream, including futures/indices)
  Priority 2: Official TWSE/TPEx MIS batch real-time quotes (`tse_` + `otc_` + indices)
  Priority 3: Full-market daily snapshot (TWSE `STOCK_DAY_ALL` + TPEx `tpex_mainboard_quotes`)
  Priority 4: Local on-demand/static JSON last-bar fallback
"""

from __future__ import annotations

import concurrent.futures
import datetime as dt
import json
import re
import ssl
import sys
import threading
import time
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Any

if str(Path(__file__).resolve().parent) not in sys.path:
    sys.path.insert(0, str(Path(__file__).resolve().parent))
from data_gateway import (  # noqa: E402
    fetch_cnyes_live_batch,
    fetch_taifex_live_futures,
    fetch_yahoo_live_batch,
    resolve_quotes_batch,
)

ROOT_DIR = Path(__file__).resolve().parent.parent
DATA_DIR = ROOT_DIR / "data"
ON_DEMAND_CACHE_DIR = ROOT_DIR / "bridge" / "on_demand_cache"

SSL_CTX = ssl._create_unverified_context()
HTTP_HEADERS = {
    "User-Agent": (
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
        "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36"
    ),
    "Accept-Language": "zh-TW,zh;q=0.9,en;q=0.8",
}

_DIR_LOCK = threading.Lock()
_DIR_CACHE: tuple[float, dict[str, dict[str, str]]] | None = None

_SNAP_LOCK = threading.Lock()
_SNAP_CACHE: tuple[float, dict[str, dict[str, Any]], dict[str, int]] | None = None

_MIS_LOCK = threading.Lock()
_MIS_CACHE: dict[str, tuple[float, dict[str, Any] | None]] = {}
_MIS_BACKOFF_UNTIL: float = 0.0


def parse_float(val: Any) -> float | None:
    if val is None:
        return None
    s = str(val).replace(",", "").replace("+", "").replace("X", "").strip()
    if s in {"", "-", "--", "---", "N/A", "除息", "除權", "除權息"}:
        return None
    try:
        return float(s)
    except ValueError:
        return None


def _http_get_json(url: str, timeout: float = 6.0) -> Any:
    req = urllib.request.Request(url, headers=HTTP_HEADERS)
    with urllib.request.urlopen(req, context=SSL_CTX, timeout=timeout) as resp:
        return json.loads(resp.read().decode("utf-8", errors="replace"))


def is_premarket_tw_cash() -> bool:
    """Return True during Taiwan cash equity pre-market trial-matching (Mon-Fri 08:30~08:59)."""
    tz_tw = dt.timezone(dt.timedelta(hours=8))
    now = dt.datetime.now(tz_tw)
    if now.weekday() >= 5:
        return False
    hhmm = now.hour * 100 + now.minute
    return 830 <= hhmm < 900


def is_market_open_tw() -> bool:
    tz_tw = dt.timezone(dt.timedelta(hours=8))
    now = dt.datetime.now(tz_tw)
    wd = now.weekday()
    hhmm = now.hour * 100 + now.minute
    if wd <= 4 and (830 <= hhmm <= 1345 or hhmm >= 1500):
        return True
    if 1 <= wd <= 5 and hhmm <= 500:
        return True
    return False


def last_trading_date_str(is_fut: bool = False) -> str:
    tz_tw = dt.timezone(dt.timedelta(hours=8))
    now = dt.datetime.now(tz_tw)
    d = now.date()
    hhmm = now.hour * 100 + now.minute
    if is_fut:
        if d.weekday() == 5:
            d += dt.timedelta(days=2)
        elif d.weekday() == 6:
            d += dt.timedelta(days=1)
        elif hhmm >= 1500:
            d += dt.timedelta(days=1)
            while d.weekday() >= 5:
                d += dt.timedelta(days=1)
        return d.strftime("%Y/%m/%d")
    if d.weekday() == 5:
        d -= dt.timedelta(days=1)
    elif d.weekday() == 6:
        d -= dt.timedelta(days=2)
    elif hhmm < 900:
        d -= dt.timedelta(days=1)
        while d.weekday() >= 5:
            d -= dt.timedelta(days=1)
    return d.strftime("%Y/%m/%d")


def load_market_directory(ttl_sec: float = 300.0) -> dict[str, dict[str, str]]:
    """Return cached code -> {code, name, market} map covering all TWSE & TPEx stocks."""
    global _DIR_CACHE
    now = time.monotonic()
    with _DIR_LOCK:
        if _DIR_CACHE and (now - _DIR_CACHE[0]) < ttl_sec:
            return _DIR_CACHE[1]
        out: dict[str, dict[str, str]] = {}
        dir_file = DATA_DIR / "market_directory.json"
        if dir_file.exists():
            try:
                rows = json.loads(dir_file.read_text(encoding="utf-8")).get("stocks", [])
                for s in rows:
                    c = str(s.get("code", "")).strip()
                    if c:
                        out[c] = {
                            "code": c,
                            "name": str(s.get("name", c)).strip() or c,
                            "market": str(s.get("market", "tse")).strip().lower() or "tse",
                        }
            except Exception:
                pass
        _DIR_CACHE = (now, out)
        return out


def resolve_symbol_market(code: str, market_hint: str = "") -> str:
    """Resolve canonical market ('idx' | 'global' | 'fut' | 'otc' | 'tse') reliably."""
    c = str(code or "").strip()
    cu = c.upper()
    mh = str(market_hint or "").strip().lower()
    if mh == "idx" or cu in {"TAIEX", "TPEX", "^TWII", "^TWOII"}:
        return "idx"
    if mh == "fut" or "*" in c or cu.startswith("FITX"):
        return "fut"
    if mh == "global" or cu.startswith("^") or "=" in cu or "-USD" in cu or bool(re.fullmatch(r"[A-Z]{1,5}(?:\.[A-Z])?", cu)):
        return "global"
    dir_entry = load_market_directory().get(c)
    if dir_entry and dir_entry.get("market") in {"tse", "otc"}:
        return dir_entry["market"]
    return "otc" if mh == "otc" else "tse"


def _parse_roc_or_ymd_date(raw: Any, fallback: str) -> str:
    """Parse TWSE/TPEx ROC date ('1151214' or '115/12/14') or AD date into 'YYYY/MM/DD'."""
    s = str(raw or "").strip()
    if not s:
        return fallback
    digits = re.sub(r"\D", "", s)
    try:
        if len(digits) == 7:
            y, m, d = int(digits[:3]) + 1911, int(digits[3:5]), int(digits[5:7])
            return dt.date(y, m, d).strftime("%Y/%m/%d")
        if len(digits) == 8:
            y, m, d = int(digits[:4]), int(digits[4:6]), int(digits[6:8])
            return dt.date(y, m, d).strftime("%Y/%m/%d")
    except ValueError:
        pass
    return fallback


def _fetch_twse_day_all() -> dict[str, dict[str, Any]]:
    rows = _http_get_json("https://openapi.twse.com.tw/v1/exchangeReport/STOCK_DAY_ALL", timeout=7.0)
    out: dict[str, dict[str, Any]] = {}
    fallback_date = last_trading_date_str(False)
    for r in rows or []:
        c = str(r.get("Code", "")).strip()
        cp = parse_float(r.get("ClosingPrice"))
        if not c or cp is None or cp <= 0:
            continue
        trade_date = _parse_roc_or_ymd_date(r.get("Date"), fallback_date)
        chg = parse_float(r.get("Change")) or 0.0
        prev_c = round(cp - chg, 2)
        op = parse_float(r.get("OpeningPrice")) or cp
        hi = parse_float(r.get("HighestPrice")) or cp
        lo = parse_float(r.get("LowestPrice")) or cp
        vol_s = parse_float(r.get("TradeVolume")) or 0.0
        vol_lots = int(round(vol_s / 1000.0))
        amt_ntd = parse_float(r.get("TradeValue")) or (cp * vol_s)
        out[c] = {
            "code": c,
            "name": str(r.get("Name", c)).strip() or c,
            "market": "tse",
            "price": round(cp, 2),
            "open": round(op, 2),
            "high": round(hi, 2),
            "low": round(lo, 2),
            "prevClose": prev_c if prev_c > 0 else round(cp, 2),
            "change": round(chg, 2),
            "changePct": round((chg / prev_c * 100.0), 2) if prev_c > 0 else 0.0,
            "volume": vol_lots,
            "amount": round(amt_ntd, 2),
            "date": trade_date,
            "source": "twse_day_all",
        }
    return out


def _fetch_tpex_day_all() -> dict[str, dict[str, Any]]:
    rows = _http_get_json("https://www.tpex.org.tw/openapi/v1/tpex_mainboard_quotes", timeout=7.0)
    out: dict[str, dict[str, Any]] = {}
    fallback_date = last_trading_date_str(False)
    for r in rows or []:
        c = str(r.get("SecuritiesCompanyCode", "")).strip()
        cp = parse_float(r.get("Close"))
        if not c or cp is None or cp <= 0:
            continue
        trade_date = _parse_roc_or_ymd_date(r.get("Date"), fallback_date)
        chg = parse_float(r.get("Change")) or 0.0
        prev_c = round(cp - chg, 2)
        op = parse_float(r.get("Open")) or cp
        hi = parse_float(r.get("High")) or cp
        lo = parse_float(r.get("Low")) or cp
        vol_s = parse_float(r.get("TradingShares")) or 0.0
        vol_lots = int(round(vol_s / 1000.0))
        amt_ntd = parse_float(r.get("TransactionAmount")) or (cp * vol_s)
        out[c] = {
            "code": c,
            "name": str(r.get("CompanyName", c)).strip() or c,
            "market": "otc",
            "price": round(cp, 2),
            "open": round(op, 2),
            "high": round(hi, 2),
            "low": round(lo, 2),
            "prevClose": prev_c if prev_c > 0 else round(cp, 2),
            "change": round(chg, 2),
            "changePct": round((chg / prev_c * 100.0), 2) if prev_c > 0 else 0.0,
            "volume": vol_lots,
            "amount": round(amt_ntd, 2),
            "date": trade_date,
            "source": "tpex_quotes",
        }
    return out


def fetch_full_market_snapshot(force: bool = False) -> tuple[dict[str, dict[str, Any]], dict[str, int]]:
    """Fetch combined TWSE + TPEx full-market quotes in parallel (cached 180s)."""
    global _SNAP_CACHE
    now = time.monotonic()
    with _SNAP_LOCK:
        if not force and _SNAP_CACHE and (now - _SNAP_CACHE[0]) < 180.0:
            return _SNAP_CACHE[1], _SNAP_CACHE[2]

    tse_map: dict[str, dict[str, Any]] = {}
    otc_map: dict[str, dict[str, Any]] = {}
    with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
        f_tse = pool.submit(_fetch_twse_day_all)
        f_otc = pool.submit(_fetch_tpex_day_all)
        try:
            tse_map = f_tse.result()
        except Exception:
            tse_map = {}
        try:
            otc_map = f_otc.result()
        except Exception:
            otc_map = {}

    merged: dict[str, dict[str, Any]] = {}
    merged.update(otc_map)
    merged.update(tse_map)
    stats = {"tse": len(tse_map), "otc": len(otc_map), "total": len(merged)}

    with _SNAP_LOCK:
        if merged:
            _SNAP_CACHE = (now, merged, stats)
            return merged, stats
        if _SNAP_CACHE:
            return _SNAP_CACHE[1], _SNAP_CACHE[2]
        return {}, stats


def _fetch_mis_chunk(ex_channels: list[str], timeout: float = 4.0) -> dict[str, dict[str, Any]]:
    if not ex_channels:
        return {}
    ex_list = "|".join(ex_channels)
    url = (
        "https://mis.twse.com.tw/stock/api/getStockInfo.jsp"
        f"?ex_ch={urllib.parse.quote(ex_list, safe='|_')}&json=1&delay=0"
    )
    out: dict[str, dict[str, Any]] = {}
    try:
        payload = _http_get_json(url, timeout=timeout)
        if payload.get("rtcode") != "0000":
            return out
        for item in payload.get("msgArray", []):
            raw_code = str(item.get("c", "")).strip()
            if not raw_code:
                continue
            code = "TAIEX" if raw_code == "t00" else ("TPEx" if raw_code == "o00" else raw_code)
            y_val = parse_float(item.get("y"))
            z_val = parse_float(item.get("z"))
            pz_val = parse_float(item.get("pz"))
            bids = [parse_float(x) for x in str(item.get("b", "")).split("_") if x]
            asks = [parse_float(x) for x in str(item.get("a", "")).split("_") if x]
            top_bid = next((x for x in bids if x is not None and x > 0), None)
            top_ask = next((x for x in asks if x is not None and x > 0), None)

            is_premarket = False
            price = z_val if (z_val is not None and z_val > 0) else None
            if price is None and pz_val is not None and pz_val > 0:
                price = pz_val
                is_premarket = True
            if price is None and top_bid is not None and top_ask is not None:
                price = round((top_bid + top_ask) / 2.0, 2)
                is_premarket = True
            elif price is None:
                price = top_bid or top_ask
                if price is not None:
                    is_premarket = True
            if price is None or price <= 0 or y_val is None or y_val <= 0:
                continue

            d_raw = str(item.get("d", ""))
            d_fmt = (
                f"{d_raw[:4]}/{d_raw[4:6]}/{d_raw[6:8]}"
                if len(d_raw) == 8
                else last_trading_date_str(False)
            )
            op = parse_float(item.get("o")) or price
            hi = parse_float(item.get("h")) or price
            lo = parse_float(item.get("l")) or price
            vol = int(round(parse_float(item.get("v")) or 0))
            t_str = str(item.get("t", "")).strip() or dt.datetime.now(dt.timezone(dt.timedelta(hours=8))).strftime("%H:%M:%S")
            if is_premarket and vol > 0 and t_str >= "09:00:00":
                is_premarket = False
            out[code] = {
                "code": code,
                "name": str(item.get("n", code)).strip() or code,
                "price": round(price, 2),
                "open": round(op, 2),
                "high": round(max(hi, op, price), 2),
                "low": round(min(lo, op, price), 2),
                "prevClose": round(y_val, 2),
                "volume": vol,
                "bid": top_bid,
                "ask": top_ask,
                "time": t_str,
                "date": d_fmt,
                "preMarket": is_premarket,
                "source": "twse_mis",
            }
    except Exception:
        return out
    return out


def fetch_mis_batch_quotes(
    symbols: list[tuple[str, str]],
    chunk_size: int = 20,
    max_workers: int = 2,
) -> dict[str, dict[str, Any]]:
    """Batch-fetch real-time TWSE/TPEx/index quotes via official MIS API with TTL cache & rate-limit backoff."""
    global _MIS_BACKOFF_UNTIL
    now = time.monotonic()
    market_open = is_market_open_tw()
    premarket = is_premarket_tw_cash()
    ttl = 3.5 if premarket else (15.0 if market_open else 90.0)
    stale_ttl = 600.0
    result: dict[str, dict[str, Any]] = {}
    stale_fallback: dict[str, dict[str, Any]] = {}
    need_channels: list[str] = []
    need_codes: list[str] = []
    seen_codes: set[str] = set()

    with _MIS_LOCK:
        in_backoff = now < _MIS_BACKOFF_UNTIL
        for raw_code, mkt_hint in symbols:
            code = str(raw_code or "").strip()
            if not code or code in seen_codes:
                continue
            seen_codes.add(code)
            mkt = resolve_symbol_market(code, mkt_hint)
            if mkt in {"global", "fut"}:
                continue
            hit = _MIS_CACHE.get(code)
            if hit and (now - hit[0]) < ttl:
                if hit[1] is not None:
                    result[code] = hit[1]
                continue
            if hit and hit[1] is not None and (now - hit[0]) < stale_ttl:
                stale_fallback[code] = hit[1]
            if in_backoff:
                continue
            need_codes.append(code)
            cu = code.upper()
            if cu in {"TAIEX", "^TWII"}:
                need_channels.append("tse_t00.tw")
            elif cu in {"TPEX", "^TWOII"}:
                need_channels.append("otc_o00.tw")
            else:
                need_channels.append(f"{'otc' if mkt == 'otc' else 'tse'}_{code}.tw")

    if not need_channels:
        for c, q in stale_fallback.items():
            result.setdefault(c, q)
        return result

    chunks = [need_channels[i : i + chunk_size] for i in range(0, len(need_channels), chunk_size)]
    fetched_all: dict[str, dict[str, Any]] = {}
    succeeded_chunks = 0

    def _run_chunk(ch: list[str], allow_split: bool = False) -> dict[str, dict[str, Any]]:
        res = _fetch_mis_chunk(ch, timeout=5.5)
        if not res and allow_split and len(ch) > 10:
            time.sleep(0.15)
            mid = len(ch) // 2
            res.update(_fetch_mis_chunk(ch[:mid], timeout=5.5))
            time.sleep(0.15)
            res.update(_fetch_mis_chunk(ch[mid:], timeout=5.5))
        return res

    if len(chunks) == 1:
        r0 = _run_chunk(chunks[0], allow_split=True)
        if r0:
            succeeded_chunks += 1
            fetched_all.update(r0)
    else:
        # 節制併發上限，避免觸發證交所 MIS 連線限流（Remote end closed connection）
        eff_workers = max(1, min(int(max_workers or 2), 2, len(chunks)))
        consecutive_fails = 0
        # 若為多批次查詢，先測試第一批；若首批即遭斷線則立即退避，避免連續撞牆延長封鎖時間
        first_res = _run_chunk(chunks[0], allow_split=False)
        if first_res:
            succeeded_chunks += 1
            fetched_all.update(first_res)
            rest_chunks = chunks[1:]
            with concurrent.futures.ThreadPoolExecutor(max_workers=eff_workers) as pool:
                futs = [pool.submit(_run_chunk, ch, False) for ch in rest_chunks]
                for fut in concurrent.futures.as_completed(futs):
                    try:
                        rc = fut.result() or {}
                        if rc:
                            succeeded_chunks += 1
                            fetched_all.update(rc)
                            consecutive_fails = 0
                        else:
                            consecutive_fails += 1
                    except Exception:
                        consecutive_fails += 1
        else:
            consecutive_fails = len(chunks)

        if succeeded_chunks == 0 and consecutive_fails >= 1:
            with _MIS_LOCK:
                _MIS_BACKOFF_UNTIL = time.monotonic() + 45.0

    ts = time.monotonic()
    with _MIS_LOCK:
        if len(_MIS_CACHE) > 2500:
            _MIS_CACHE.clear()
        for c, q in fetched_all.items():
            _MIS_CACHE[c] = (ts, q)
        # 僅在所有批次皆成功回應時才對缺值快取 None，避免單批逾時或限流污染快取
        if succeeded_chunks == len(chunks):
            for c in need_codes:
                if c not in fetched_all:
                    _MIS_CACHE[c] = (ts, None)
    result.update(fetched_all)
    for c, q in stale_fallback.items():
        if c not in result:
            result[c] = q
    return result


def _read_local_last_bar_quote(code: str) -> dict[str, Any] | None:
    """Priority 4 fallback: read latest bar from local on-demand cache or data JSON."""
    safe = "".join(ch if (ch.isalnum() or ch in "._-") else "_" for ch in str(code or ""))
    if not safe:
        return None
    for fp in (ON_DEMAND_CACHE_DIR / f"{safe}.json", DATA_DIR / f"{safe}.json"):
        if not fp.is_file():
            continue
        try:
            obj = json.loads(fp.read_text(encoding="utf-8"))
            kd = obj.get("klineData") or []
            if not kd:
                continue
            last = kd[-1]
            cp = parse_float(last.get("close"))
            if cp is None or cp <= 0:
                continue
            prev_c = parse_float(last.get("prevClose")) or (
                parse_float(kd[-2].get("close")) if len(kd) >= 2 else cp
            )
            return {
                "code": code,
                "name": str((obj.get("meta") or {}).get("name") or code),
                "price": round(cp, 2),
                "prevClose": round(prev_c, 2) if prev_c else round(cp, 2),
                "volume": int(round(parse_float(last.get("volume")) or 0)),
                "date": str(last.get("date") or ""),
                "source": "local_cache",
            }
        except Exception:
            continue
    return None


def get_unified_quotes_for_symbols(
    symbols: list[tuple[str, str]],
    live_dde_quotes: dict[str, dict[str, Any]] | None = None,
    include_mis_batch: bool = True,
    mis_priority_codes: set[str] | None = None,
) -> dict[str, dict[str, Any]]:
    """Resolve freshest verified quotes across all tiers via Data Gateway:
    P1 XQ DDE -> P2 TAIFEX/cnyes/Official MIS -> P3 Yahoo v8 live -> P4 Official EOD -> P5 Local Cache.
    """
    live = live_dde_quotes or {}
    snap_map, _stats = fetch_full_market_snapshot()
    taifex_map: dict[str, dict[str, Any]] = {}
    cnyes_map: dict[str, dict[str, Any]] = {}
    mis_map: dict[str, dict[str, Any]] = {}
    yahoo_map: dict[str, dict[str, Any]] = {}

    if include_mis_batch:
        # P2 Futures: TAIFEX official real-time (day + night) + cnyes fallback when XQ is offline
        fut_codes = [
            c for c, m in symbols
            if m == "fut" and not (c in live and live[c].get("source") == "xq_dde")
        ]
        if fut_codes:
            taifex_map = fetch_taifex_live_futures(fut_codes)

        # Query P2 cnyes / MIS for non-XQ symbols (priority group + indices + futures missed by TAIFEX)
        mis_targets: list[tuple[str, str]] = []
        cnyes_targets: list[tuple[str, str]] = []
        for c, m in symbols:
            if c in live and live[c].get("source") == "xq_dde":
                continue
            if m == "fut":
                if c not in taifex_map:
                    cnyes_targets.append((c, m))
                continue
            if m == "global":
                cnyes_targets.append((c, m))
                continue
            if mis_priority_codes is not None:
                if c in mis_priority_codes or m == "idx":
                    mis_targets.append((c, m))
            else:
                mis_targets.append((c, m))
        if mis_targets:
            mis_map = fetch_mis_batch_quotes(mis_targets[:280])
            # P2 cnyes fast batch for any priority symbols missed by MIS (or whenever market is open)
            cnyes_needed = [
                (c, m) for c, m in mis_targets
                if c not in mis_map
            ][:80]
            cnyes_targets.extend(cnyes_needed)
        if cnyes_targets:
            cnyes_map = fetch_cnyes_live_batch(cnyes_targets[:100])
        if mis_targets and is_market_open_tw():
            tw_today = dt.datetime.now(dt.timezone(dt.timedelta(hours=8))).strftime("%Y/%m/%d")
            missing_yf = [
                (c, m) for c, m in mis_targets
                if (c not in mis_map or str(mis_map[c].get("date") or "") < tw_today)
                and (c not in cnyes_map or str(cnyes_map[c].get("date") or "") < tw_today)
            ][:40]
            if missing_yf:
                yahoo_map = fetch_yahoo_live_batch(missing_yf, require_today_date=tw_today, max_workers=8)

    local_map: dict[str, dict[str, Any]] = {}
    for code, mkt in symbols:
        if mkt in {"fut", "idx"} and code not in live and code not in taifex_map and code not in cnyes_map and code not in mis_map and code not in snap_map:
            lq = _read_local_last_bar_quote(code)
            if lq:
                local_map[code] = lq

    return resolve_quotes_batch(
        symbols=symbols,
        dde_quotes=live,
        taifex_quotes=taifex_map,
        cnyes_quotes=cnyes_map,
        mis_quotes=mis_map,
        yahoo_quotes=yahoo_map,
        snap_quotes=snap_map,
        local_quotes=local_map,
        require_today=False,
    )


def get_snapshot_stats() -> dict[str, int]:
    with _SNAP_LOCK:
        if _SNAP_CACHE:
            return dict(_SNAP_CACHE[2])
    return {"tse": 0, "otc": 0, "total": 0}
