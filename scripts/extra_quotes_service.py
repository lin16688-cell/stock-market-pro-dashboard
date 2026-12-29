#!/usr/bin/env python3
"""Real-time extended Taiwan stock quote boards (Zero Mock Data).

Provides 3 real-data quote boards with live intraday price/change% overlay
(XQ DDE priority -> Cnyes full-market live -> Official TWSE/TPEx EOD):
  1. kind="chip"      : 外資 / 投信 / 自營 / 三大法人 / 主力(1/5/10日) / 大戶(集保400張+、1000張+、法人大額億元)
  2. kind="range"     : 區間漲幅 / 區間跌幅 (5日 / 10日 / 20日 / 60日，即時現價動態重算)
  3. kind="valuation" : 高殖利率 / 低本益比 / 高本益比 / 低股價淨值比 / 高息低估精選
"""

from __future__ import annotations

import concurrent.futures
import csv
import datetime as dt
import io
import json
import re
import ssl
import threading
import time
import urllib.request
from pathlib import Path
from typing import Any

from fetch_twse_data import fetch_t86_by_date, http_get_json, parse_num
from invest_report_pdf_data import (
    _fetch_moneydj_mainforce_page,
    _is_etf_code,
    _is_warrant_code,
    _load_or_fetch_daily_chip_day,
    _load_tw_industry_map,
    _parse_tw_num,
)
from money_flow_service import (
    _is_regular_stock_code,
    _is_tw_cash_live_window,
    _load_market_map,
    fetch_cnyes_full_market_live,
)

TZ_TW = dt.timezone(dt.timedelta(hours=8))
SSL_CTX = ssl._create_unverified_context()
HTTP_HEADERS = {
    "User-Agent": (
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
        "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36"
    ),
    "Accept-Language": "zh-TW,zh;q=0.9,en;q=0.8",
}

_CHIP_LOCK = threading.Lock()
_CHIP_CACHE: tuple[float, dict[str, Any]] | None = None

_MF_LOCK = threading.Lock()
_MF_CACHE: dict[tuple[str, int], tuple[float, list[dict[str, Any]]]] = {}

_TDCC_LOCK = threading.Lock()
_TDCC_CACHE: tuple[float, dict[str, Any]] | None = None

_VAL_LOCK = threading.Lock()
_VAL_CACHE: tuple[float, dict[str, Any]] | None = None

_HIST_CLOSES_LOCK = threading.Lock()
_HIST_CLOSES_CACHE: tuple[float, dict[str, list[tuple[str, float]]]] | None = None


def _clean_name(code: str, raw_name: str, names_map: dict[str, str]) -> str:
    official = str(names_map.get(code) or "").strip()
    if official and "\ufffd" not in official:
        return official
    cand = str(raw_name or "").strip()
    if cand and "\ufffd" not in cand:
        return cand
    return code


def _get_live_price_map(
    snap_quotes: dict[str, dict[str, Any]],
    dde_quotes: dict[str, dict[str, Any]],
    data_dir: Path,
    force: bool = False,
) -> tuple[dict[str, dict[str, Any]], dict[str, str], dict[str, str], bool, str]:
    """Build unified full-market live quote map (XQ DDE > Cnyes live > Official EOD)."""
    sectors_map, names_map = _load_tw_industry_map(data_dir)
    market_map = _load_market_map(data_dir)
    regular_codes = [c for c in sectors_map.keys() if _is_regular_stock_code(c)]

    in_live = _is_tw_cash_live_window()
    out: dict[str, dict[str, Any]] = {}

    # Base: official snapshot quotes
    for c, q in (snap_quotes or {}).items():
        if not isinstance(q, dict):
            continue
        px = parse_num(q.get("price"))
        if px is None or px <= 0:
            continue
        prev_c = parse_num(q.get("prevClose")) or px
        chg = px - prev_c
        pct = (chg / prev_c * 100.0) if prev_c > 0 else 0.0
        out[c] = {
            "code": c,
            "name": _clean_name(c, str(q.get("name") or ""), names_map),
            "market": market_map.get(c, str(q.get("market") or "tse")),
            "price": round(px, 2),
            "prevClose": round(prev_c, 2),
            "change": round(chg, 2),
            "changePct": round(pct, 2),
            "volume": int(round(parse_num(q.get("volume")) or 0)),
            "date": str(q.get("date") or "")[:10],
            "time": str(q.get("time") or "")[:8],
            "source": str(q.get("source") or "eod"),
        }

    # Live Cnyes full-market overlay (fast ~1.2s, 10s TTL)
    cnyes_live = fetch_cnyes_full_market_live(
        regular_codes,
        market_map,
        names_map,
        ttl_sec=10.0 if in_live else 45.0,
        force=force,
    )
    latest_time = ""
    live_cnt = 0
    for c, q in (cnyes_live or {}).items():
        if q.get("price") and float(q["price"]) > 0:
            q_copy = dict(q)
            q_copy["name"] = _clean_name(c, str(q.get("name") or ""), names_map)
            out[c] = q_copy
            live_cnt += 1
            t_s = str(q.get("time") or "")[:8]
            if t_s > latest_time:
                latest_time = t_s

    # Highest priority: XQ DDE live quotes
    for c, q in (dde_quotes or {}).items():
        if not isinstance(q, dict) or str(q.get("source") or "") != "xq_dde":
            continue
        px = parse_num(q.get("price"))
        if px is None or px <= 0:
            continue
        prev_c = parse_num(q.get("prevClose")) or out.get(c, {}).get("prevClose") or px
        chg = px - prev_c
        pct = (chg / prev_c * 100.0) if prev_c > 0 else 0.0
        out[c] = {
            "code": c,
            "name": _clean_name(c, str(q.get("name") or ""), names_map),
            "market": market_map.get(c, out.get(c, {}).get("market") or "tse"),
            "price": round(px, 2),
            "prevClose": round(prev_c, 2),
            "change": round(chg, 2),
            "changePct": round(pct, 2),
            "volume": int(round(parse_num(q.get("volume")) or out.get(c, {}).get("volume") or 0)),
            "date": str(q.get("date") or "")[:10],
            "time": str(q.get("time") or "")[:8],
            "source": "xq_dde",
        }
        live_cnt += 1
        t_s = str(q.get("time") or "")[:8]
        if t_s > latest_time:
            latest_time = t_s

    return out, names_map, market_map, (live_cnt >= 50), latest_time


def _fetch_tpex_3insti_split(d: dt.date) -> dict[str, dict[str, int]]:
    """Fetch TPEx daily institutional buy/sell split (foreign, trust, dealer, total in lots)."""
    d_slash = d.strftime("%Y/%m/%d")
    url = f"https://www.tpex.org.tw/www/zh-tw/insti/dailyTrade?type=Daily&sect=EW&date={d_slash}&response=json"
    out: dict[str, dict[str, int]] = {}
    try:
        req = urllib.request.Request(url, headers={**HTTP_HEADERS, "Accept": "application/json"})
        with urllib.request.urlopen(req, context=SSL_CTX, timeout=10) as resp:
            obj = json.loads(resp.read().decode("utf-8", errors="replace"))
        tb0 = (obj.get("tables") or [{}])[0]
        fields = [str(f or "") for f in (tb0.get("fields") or [])]
        rows = tb0.get("data") or []
        if not rows:
            return {}

        idx_foreign = next((i for i, f in enumerate(fields) if "外資" in f and "合計" in f and "買賣超" in f), None)
        if idx_foreign is None:
            idx_foreign = next((i for i, f in enumerate(fields) if "外資" in f and "買賣超" in f), 10)
        idx_trust = next((i for i, f in enumerate(fields) if "投信" in f and "買賣超" in f), 13)
        idx_dealer = next((i for i, f in enumerate(fields) if "自營商" in f and "合計" in f and "買賣超" in f), None)
        if idx_dealer is None:
            idx_dealer = next((i for i, f in enumerate(fields) if "自營商" in f and "買賣超" in f), 16)
        idx_total = len(fields) - 1 if fields else -1

        for r in rows:
            if not isinstance(r, list) or len(r) < 12:
                continue
            c = str(r[0]).strip()
            if not re.fullmatch(r"\d{4,6}[A-Z]?", c):
                continue
            f_sh = _parse_tw_num(r[idx_foreign]) if idx_foreign < len(r) else 0.0
            t_sh = _parse_tw_num(r[idx_trust]) if idx_trust < len(r) else 0.0
            d_sh = _parse_tw_num(r[idx_dealer]) if idx_dealer < len(r) else 0.0
            tot_sh = _parse_tw_num(r[idx_total]) if (idx_total >= 0 and idx_total < len(r)) else None
            f_lots = int(round((f_sh or 0.0) / 1000.0))
            t_lots = int(round((t_sh or 0.0) / 1000.0))
            d_lots = int(round((d_sh or 0.0) / 1000.0))
            tot_lots = int(round(tot_sh / 1000.0)) if tot_sh is not None else (f_lots + t_lots + d_lots)
            out[c] = {
                "foreign": f_lots,
                "trust": t_lots,
                "dealer": d_lots,
                "total": tot_lots,
            }
    except Exception:
        pass
    return out


def _load_latest_3insti_split(force: bool = False) -> dict[str, Any]:
    """Load latest TWSE (T86) + TPEx institutional split (foreign/trust/dealer/total in lots)."""
    global _CHIP_CACHE
    now_mono = time.monotonic()
    with _CHIP_LOCK:
        if _CHIP_CACHE and not force and (now_mono - _CHIP_CACHE[0]) < 300.0:
            return _CHIP_CACHE[1]

    today = dt.datetime.now(TZ_TW).date()
    twse_map: dict[str, Any] = {}
    tpex_map: dict[str, dict[str, int]] = {}
    twse_date = ""
    tpex_date = ""
    for offset in range(7):
        if twse_map and tpex_map:
            break
        d_obj = today - dt.timedelta(days=offset)
        if d_obj.weekday() >= 5:
            continue
        ymd = d_obj.strftime("%Y%m%d")
        d_str = d_obj.strftime("%Y/%m/%d")
        with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
            f_twse = pool.submit(fetch_t86_by_date, ymd, None) if not twse_map else None
            f_tpex = pool.submit(_fetch_tpex_3insti_split, d_obj) if not tpex_map else None
            if f_twse is not None:
                try:
                    r_tw = f_twse.result() or {}
                    if r_tw:
                        twse_map = r_tw
                        twse_date = d_str
                except Exception:
                    pass
            if f_tpex is not None:
                try:
                    r_tp = f_tpex.result() or {}
                    if r_tp:
                        tpex_map = r_tp
                        tpex_date = d_str
                except Exception:
                    pass

    merged: dict[str, dict[str, int]] = {}
    for c, v in twse_map.items():
        merged[c] = {
            "foreign": int(round(v.get("foreign") or 0)),
            "trust": int(round(v.get("trust") or 0)),
            "dealer": int(round(v.get("dealer") or 0)),
            "total": int(round(v.get("total") or 0)),
        }
    for c, v in tpex_map.items():
        if c not in merged:
            merged[c] = v

    if twse_date and tpex_date and twse_date != tpex_date:
        chip_date = f"市:{twse_date[5:]}/櫃:{tpex_date[5:]}"
    else:
        chip_date = twse_date or tpex_date

    res = {"date": chip_date, "data": merged}
    if merged:
        with _CHIP_LOCK:
            _CHIP_CACHE = (now_mono, res)
    return res


def _load_mainforce_cached(side: str, window_days: int, force: bool = False) -> list[dict[str, Any]]:
    """Fetch combined TWSE + TPEx MoneyDJ/XQ major-force buy/sell ranking (cached 5 min)."""
    key = (side, window_days)
    now_mono = time.monotonic()
    with _MF_LOCK:
        hit = _MF_CACHE.get(key)
        if hit and not force and (now_mono - hit[0]) < 300.0:
            return hit[1]

    with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
        f0 = pool.submit(_fetch_moneydj_mainforce_page, side, 0, window_days)
        f1 = pool.submit(_fetch_moneydj_mainforce_page, side, 1, window_days)
        rows = (f0.result() or []) + (f1.result() or [])

    if rows:
        with _MF_LOCK:
            _MF_CACHE[key] = (now_mono, rows)
    return rows


def _load_tdcc_big_holders(force: bool = False) -> dict[str, Any]:
    """Fetch official TDCC weekly shareholder dispersion table (400+ & 1000+ lots big-holder ratio%)."""
    global _TDCC_CACHE
    now_mono = time.monotonic()
    with _TDCC_LOCK:
        if _TDCC_CACHE and not force and (now_mono - _TDCC_CACHE[0]) < 21600.0:
            return _TDCC_CACHE[1]

    url = "https://smart.tdcc.com.tw/opendata/getOD.ashx?id=1-5"
    out_400: dict[str, float] = {}
    out_1000: dict[str, float] = {}
    data_date = ""
    try:
        req = urllib.request.Request(url, headers=HTTP_HEADERS)
        with urllib.request.urlopen(req, context=SSL_CTX, timeout=10) as resp:
            text = resp.read().decode("utf-8-sig", errors="replace")
        reader = csv.reader(io.StringIO(text))
        header = next(reader, None)
        if header and len(header) >= 6:
            for row in reader:
                if len(row) < 6:
                    continue
                d_raw = row[0].strip()
                if not data_date and len(d_raw) == 8 and d_raw.isdigit():
                    data_date = f"{d_raw[:4]}/{d_raw[4:6]}/{d_raw[6:8]}"
                code = row[1].strip()
                if not _is_regular_stock_code(code):
                    continue
                try:
                    lvl = int(row[2].strip())
                    pct = float(row[5].strip())
                except (TypeError, ValueError):
                    continue
                if 12 <= lvl <= 15:
                    out_400[code] = round(out_400.get(code, 0.0) + pct, 2)
                if lvl == 15:
                    out_1000[code] = round(pct, 2)
    except Exception:
        pass

    res = {"date": data_date, "big400": out_400, "big1000": out_1000}
    if out_400:
        with _TDCC_LOCK:
            _TDCC_CACHE = (now_mono, res)
    return res


def _load_valuation_table(force: bool = False) -> dict[str, Any]:
    """Fetch official TWSE BWIBBU_ALL + TPEx peratio_analysis (PE, Dividend Yield%, PB)."""
    global _VAL_CACHE
    now_mono = time.monotonic()
    with _VAL_LOCK:
        if _VAL_CACHE and not force and (now_mono - _VAL_CACHE[0]) < 1800.0:
            return _VAL_CACHE[1]

    table: dict[str, dict[str, Any]] = {}
    val_date = ""
    with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
        f_tw = pool.submit(http_get_json, "https://openapi.twse.com.tw/v1/exchangeReport/BWIBBU_ALL", 10)
        f_otc = pool.submit(http_get_json, "https://www.tpex.org.tw/openapi/v1/tpex_mainboard_peratio_analysis", 10)
        try:
            tw_rows = f_tw.result() or []
        except Exception:
            tw_rows = []
        try:
            otc_rows = f_otc.result() or []
        except Exception:
            otc_rows = []

    for r in tw_rows:
        c = str(r.get("Code") or "").strip()
        if not c or not _is_regular_stock_code(c):
            continue
        if not val_date and r.get("Date"):
            ds = re.sub(r"\D", "", str(r.get("Date")))
            if len(ds) == 7:
                val_date = f"{int(ds[:3]) + 1911:04d}/{ds[3:5]}/{ds[5:7]}"
            elif len(ds) == 8:
                val_date = f"{ds[:4]}/{ds[4:6]}/{ds[6:8]}"
        table[c] = {
            "name": str(r.get("Name") or "").strip(),
            "market": "tse",
            "pe": parse_num(r.get("PEratio")),
            "yield": parse_num(r.get("DividendYield")),
            "pb": parse_num(r.get("PBratio")),
        }
    for r in otc_rows:
        c = str(r.get("SecuritiesCompanyCode") or "").strip()
        if not c or c in table or not _is_regular_stock_code(c):
            continue
        table[c] = {
            "name": str(r.get("CompanyName") or "").strip(),
            "market": "otc",
            "pe": parse_num(r.get("PriceEarningRatio")),
            "yield": parse_num(r.get("YieldRatio")),
            "pb": parse_num(r.get("PriceBookRatio")),
        }

    res = {"date": val_date, "data": table}
    if table:
        with _VAL_LOCK:
            _VAL_CACHE = (now_mono, res)
    return res


def _load_historical_closes_map(data_dir: Path, cache_dir: Path, need_days: int = 60) -> dict[str, list[tuple[str, float]]]:
    """Build real historical daily close series per stock from disk caches (daily_rank_cache + data/ + on_demand_cache/)."""
    global _HIST_CLOSES_CACHE
    now_mono = time.monotonic()
    with _HIST_CLOSES_LOCK:
        if _HIST_CLOSES_CACHE and (now_mono - _HIST_CLOSES_CACHE[0]) < 300.0:
            return _HIST_CLOSES_CACHE[1]

    series_by_code: dict[str, dict[str, float]] = {}

    # 1. Scan daily_rank_cache (full-market ~2,000 stocks per day!)
    rank_dir = cache_dir / "daily_rank_cache"
    if rank_dir.is_dir():
        chip_files = sorted(rank_dir.glob("chip_*.json"))[-90:]
        for fp in chip_files:
            try:
                obj = json.loads(fp.read_text(encoding="utf-8"))
                d_str = str(obj.get("date") or "")[:10]
                closes = obj.get("closes") or {}
                if not d_str or not isinstance(closes, dict):
                    continue
                for c, tup in closes.items():
                    if not _is_regular_stock_code(c):
                        continue
                    px = float(tup[1]) if (isinstance(tup, (list, tuple)) and len(tup) >= 2) else 0.0
                    if px > 0:
                        series_by_code.setdefault(c, {})[d_str] = px
            except Exception:
                continue

    # 2. Supplement from data/*.json and bridge/on_demand_cache/*.json (deep history up to 60d+)
    for folder in (data_dir, cache_dir):
        if not folder.is_dir():
            continue
        for fp in folder.glob("*.json"):
            stem = fp.stem
            if not _is_regular_stock_code(stem):
                continue
            try:
                obj = json.loads(fp.read_text(encoding="utf-8"))
                kd = obj.get("klineData")
                if not isinstance(kd, list) or len(kd) < 5:
                    continue
                cmap = series_by_code.setdefault(stem, {})
                for b in kd[-80:]:
                    d_str = str(b.get("date") or "")[:10]
                    px = float(b.get("close") or 0.0)
                    if d_str and px > 0 and d_str not in cmap:
                        cmap[d_str] = px
            except Exception:
                continue

    # 3. If daily_rank_cache had fewer than 22 trading days, warm up to 22 trading days for full-market 5/10/20d accuracy
    sample_dates = set()
    for cmap in list(series_by_code.values())[:20]:
        sample_dates.update(cmap.keys())
    if len(sample_dates) < 6 and rank_dir.parent.exists():
        cur_d = dt.datetime.now(TZ_TW).date()
        cand_dates: list[dt.date] = []
        for off in range(1, 15):
            dd = cur_d - dt.timedelta(days=off)
            if dd.weekday() < 5:
                cand_dates.append(dd)
            if len(cand_dates) >= 7:
                break
        with concurrent.futures.ThreadPoolExecutor(max_workers=5) as pool:
            for res in pool.map(lambda d0: _load_or_fetch_daily_chip_day(d0, rank_dir), cand_dates):
                if not res:
                    continue
                d_str = str(res.get("date") or "")[:10]
                for c, tup in (res.get("closes") or {}).items():
                    if not _is_regular_stock_code(c):
                        continue
                    px = float(tup[1]) if (isinstance(tup, (list, tuple)) and len(tup) >= 2) else 0.0
                    if px > 0:
                        series_by_code.setdefault(c, {})[d_str] = px

    out: dict[str, list[tuple[str, float]]] = {}
    for c, cmap in series_by_code.items():
        if len(cmap) >= 2:
            out[c] = sorted(cmap.items(), key=lambda x: x[0])

    if out:
        with _HIST_CLOSES_LOCK:
            _HIST_CLOSES_CACHE = (now_mono, out)
    return out


def build_extra_quotes(
    kind: str,
    sub: str,
    period: int,
    side: str,
    snap_quotes: dict[str, dict[str, Any]],
    dde_quotes: dict[str, dict[str, Any]],
    data_dir: Path,
    cache_dir: Path,
    force: bool = False,
    limit: int = 30,
) -> dict[str, Any]:
    kind_k = str(kind or "chip").strip().lower()
    sub_k = str(sub or "").strip().lower()
    side_k = "loss" if str(side or "").strip().lower() in {"loss", "sell", "down"} else "gain"
    top_n = max(10, min(60, int(limit or 30)))

    live_map, names_map, market_map, is_live, latest_time = _get_live_price_map(
        snap_quotes, dde_quotes, data_dir, force=force
    )
    now_tw = dt.datetime.now(TZ_TW)
    tw_today = now_tw.strftime("%Y/%m/%d")
    time_tag = latest_time or now_tw.strftime("%H:%M:%S")
    live_prefix = f"● 即時價 ({tw_today} {time_tag})" if is_live else f"收盤價 ({tw_today})"

    def _make_row(code: str, metric_val: float, metric_label: str, sub_metric: str = "", raw_name: str = "") -> dict[str, Any]:
        q = live_map.get(code) or {}
        px = q.get("price")
        prev_c = q.get("prevClose")
        chg = q.get("change")
        pct = q.get("changePct")
        vol = q.get("volume")
        return {
            "code": code,
            "name": _clean_name(code, raw_name or str(q.get("name") or ""), names_map),
            "market": market_map.get(code, str(q.get("market") or "tse")),
            "price": px,
            "prevClose": prev_c,
            "change": chg,
            "changePct": pct,
            "volume": vol,
            "metricVal": metric_val,
            "metricLabel": metric_label,
            "subMetric": sub_metric,
            "isLive": bool(q.get("source") in {"xq_dde", "cnyes_live"}),
        }

    # -------------------- 1. 籌碼主力報價 --------------------
    if kind_k == "chip":
        sub_k = sub_k or "foreign_buy"
        if sub_k in {"main_buy", "main_sell"}:
            mf_side = "sell" if sub_k == "main_sell" else "buy"
            mf_win = period if period in (1, 5, 10) else 1
            mf_rows = _load_mainforce_cached(mf_side, mf_win, force=force)
            filtered = []
            for r in mf_rows:
                c = str(r.get("code") or "").strip()
                nm = str(r.get("name") or "")
                if not _is_regular_stock_code(c) or _is_warrant_code(c, nm):
                    continue
                lots = int(r.get("netLots") or 0)
                if mf_side == "sell" and lots > 0:
                    lots = -lots
                if mf_side == "buy" and lots <= 0:
                    continue
                if mf_side == "sell" and lots >= 0:
                    continue
                filtered.append((c, lots, nm))
            filtered.sort(key=lambda x: x[1], reverse=(mf_side == "buy"))
            items = [
                _make_row(
                    c,
                    float(lots),
                    f"主力{('+' if lots > 0 else '')}{lots:,}張",
                    f"{mf_win}日",
                    nm,
                )
                for c, lots, nm in filtered[:top_n]
            ]
            return {
                "ok": True,
                "kind": "chip",
                "sub": sub_k,
                "period": mf_win,
                "isRealtime": is_live,
                "updatedAt": time_tag,
                "source": f"{live_prefix} · 嘉實/XQ同源 主力{mf_win}日進出排行",
                "items": items,
            }

        if sub_k in {"big_400", "big_1000"}:
            tdcc = _load_tdcc_big_holders(force=force)
            src_map = tdcc["big1000"] if sub_k == "big_1000" else tdcc["big400"]
            lbl = "千張大戶" if sub_k == "big_1000" else "400張大戶"
            ranked = sorted(
                ((c, pct_v) for c, pct_v in src_map.items() if c in live_map and (live_map[c].get("volume") or 0) >= 100),
                key=lambda x: x[1],
                reverse=True,
            )[:top_n]
            items = [
                _make_row(c, pct_v, f"{lbl} {pct_v:.1f}%", f"集保{tdcc.get('date') or ''}")
                for c, pct_v in ranked
            ]
            return {
                "ok": True,
                "kind": "chip",
                "sub": sub_k,
                "isRealtime": is_live,
                "updatedAt": time_tag,
                "source": f"{live_prefix} · 集保TDCC官方股權分散表 ({tdcc.get('date') or '最新週報'})",
                "items": items,
            }

        # 外資 / 投信 / 自營 / 三大法人 / 法人大額金額(億)
        inst_res = _load_latest_3insti_split(force=force)
        inst_data = inst_res.get("data") or {}
        chip_date = inst_res.get("date") or ""
        field_map = {
            "foreign_buy": ("foreign", True, "外資"),
            "foreign_sell": ("foreign", False, "外資"),
            "trust_buy": ("trust", True, "投信"),
            "trust_sell": ("trust", False, "投信"),
            "dealer_buy": ("dealer", True, "自營"),
            "dealer_sell": ("dealer", False, "自營"),
            "inst_buy": ("total", True, "法人"),
            "inst_sell": ("total", False, "法人"),
            "big_amt_buy": ("amt", True, "大額"),
            "big_amt_sell": ("amt", False, "大額"),
        }
        f_key, is_buy, f_lbl = field_map.get(sub_k, ("foreign", True, "外資"))
        cands: list[tuple[str, float, str]] = []
        for c, rec in inst_data.items():
            if not _is_regular_stock_code(c):
                continue
            if f_key == "amt":
                tot_lots = int(rec.get("total") or 0)
                px = float((live_map.get(c) or {}).get("price") or 0.0)
                if px <= 0:
                    continue
                val_yi = (tot_lots * 1000.0 * px) / 1e8
                if is_buy and val_yi <= 0:
                    continue
                if (not is_buy) and val_yi >= 0:
                    continue
                cands.append((c, val_yi, f"{('+' if val_yi > 0 else '')}{val_yi:.2f}億"))
            else:
                lots = int(rec.get(f_key) or 0)
                if is_buy and lots <= 0:
                    continue
                if (not is_buy) and lots >= 0:
                    continue
                cands.append((c, float(lots), f"{f_lbl}{('+' if lots > 0 else '')}{lots:,}張"))

        cands.sort(key=lambda x: x[1], reverse=is_buy)
        items = [_make_row(c, v, lbl) for c, v, lbl in cands[:top_n]]
        return {
            "ok": True,
            "kind": "chip",
            "sub": sub_k,
            "isRealtime": is_live,
            "updatedAt": time_tag,
            "source": f"{live_prefix} · TWSE+TPEx 官方籌碼 (資料日:{chip_date or '-'})",
            "items": items,
        }

    # -------------------- 2. 區間漲跌幅報價 (5/10/20/60日) --------------------
    if kind_k == "range":
        p_days = period if period in (5, 10, 20, 60) else 5
        hist_map = _load_historical_closes_map(data_dir, cache_dir, need_days=p_days)
        cands_r: list[tuple[str, float, str, float]] = []
        for c, series in hist_map.items():
            q = live_map.get(c)
            if not q or not q.get("price") or float(q["price"]) <= 0:
                continue
            if (q.get("volume") or 0) < 50:
                continue
            live_px = float(q["price"])
            live_d = str(q.get("date") or tw_today)[:10]
            # Exclude today's date from historical lookback so N trading days ago is exact
            past = [(d, px) for d, px in series if d < live_d and px > 0]
            if len(past) < p_days:
                continue
            base_d, base_px = past[-p_days]
            if base_px <= 0:
                continue
            ret_pct = ((live_px - base_px) / base_px) * 100.0
            if abs(ret_pct) > 400.0:
                continue
            cands_r.append((c, round(ret_pct, 2), base_d, base_px))

        is_gain = (side_k != "loss")
        cands_r.sort(key=lambda x: x[1], reverse=is_gain)
        items = [
            _make_row(
                c,
                ret_p,
                f"{p_days}日{('+' if ret_p > 0 else '')}{ret_p:.2f}%",
                f"起{base_d[5:]}({base_px:.1f})",
            )
            for c, ret_p, base_d, base_px in cands_r[:top_n]
        ]
        return {
            "ok": True,
            "kind": "range",
            "period": p_days,
            "side": "gain" if is_gain else "loss",
            "isRealtime": is_live,
            "updatedAt": time_tag,
            "source": f"{live_prefix} · 真實歷史收盤起算 {p_days}日區間{'漲幅' if is_gain else '跌幅'} (涵蓋 {len(cands_r)} 檔)",
            "items": items,
        }

    # -------------------- 3. 估值與殖利率報價 (本益比 / 殖利率 / 淨值比) --------------------
    sub_k = sub_k or "yield_high"
    val_res = _load_valuation_table(force=force)
    val_data = val_res.get("data") or {}
    val_date = val_res.get("date") or ""
    cands_v: list[tuple[str, float, str, str, str]] = []
    for c, rec in val_data.items():
        q = live_map.get(c)
        if not q or (q.get("volume") or 0) < 50:
            continue
        pe = rec.get("pe")
        yr = rec.get("yield")
        pb = rec.get("pb")
        nm = str(rec.get("name") or "")
        if sub_k == "yield_high":
            if yr is None or yr <= 0 or yr > 40:
                continue
            pe_txt = f"PE {pe:.1f}" if (pe is not None and pe > 0) else "PE -"
            cands_v.append((c, float(yr), f"殖利{yr:.2f}%", pe_txt, nm))
        elif sub_k == "pe_low":
            if pe is None or pe <= 0 or pe >= 120:
                continue
            yr_txt = f"殖{yr:.1f}%" if (yr is not None and yr > 0) else ""
            cands_v.append((c, float(pe), f"PE {pe:.1f}x", yr_txt, nm))
        elif sub_k == "pe_high":
            if pe is None or pe <= 0:
                continue
            yr_txt = f"殖{yr:.1f}%" if (yr is not None and yr > 0) else ""
            cands_v.append((c, float(pe), f"PE {pe:.1f}x", yr_txt, nm))
        elif sub_k == "pb_low":
            if pb is None or pb <= 0:
                continue
            yr_txt = f"殖{yr:.1f}%" if (yr is not None and yr > 0) else ""
            cands_v.append((c, float(pb), f"PB {pb:.2f}x", yr_txt, nm))
        else:  # value_pick: 高息低估精選 (Yield >= 4% & 0 < PE <= 15)
            if yr is None or pe is None or yr < 4.0 or yr > 40 or pe <= 0 or pe > 15.0:
                continue
            cands_v.append((c, float(yr), f"殖{yr:.2f}%·PE{pe:.1f}", f"PB{pb:.2f}" if pb else "", nm))

    rev_sort = sub_k in {"yield_high", "pe_high", "value_pick"}
    cands_v.sort(key=lambda x: x[1], reverse=rev_sort)
    items = [_make_row(c, v, lbl, sub_m, nm) for c, v, lbl, sub_m, nm in cands_v[:top_n]]
    return {
        "ok": True,
        "kind": "valuation",
        "sub": sub_k,
        "isRealtime": is_live,
        "updatedAt": time_tag,
        "source": f"{live_prefix} · TWSE+TPEx 官方本益比/殖利率表 ({val_date or '最新'})",
        "items": items,
    }
