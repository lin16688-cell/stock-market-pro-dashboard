#!/usr/bin/env python3
"""Smart stock screener engine aligned with the dashboard's flagship, MA, and subchart math.

Computes real OHLCV-based technical signals (SuperTrend, KDJ swing & double break,
step lines, Ehlers US filter, WMA/EMA resonance, dual-river D/W/M resonance,
7 trend blocks, ATR trailing stop, MA1..MA4, VOL, MACD, RSI, TOWER, BBP+RSI,
and RS-MACD 1..74) and an AI multi-factor buy/sell recommendation score.
"""

from __future__ import annotations

import concurrent.futures
import datetime as dt
import json
import math
import re
import threading
import time
import urllib.parse
from pathlib import Path
from typing import Any

from fetch_twse_data import (
    GLOBAL_MARKET_CATEGORIES,
    ROOT_DIR,
    http_get_json,
    is_global_symbol,
    parse_num,
)

_BARS_LOCK = threading.Lock()
_BARS_MEM_CACHE: dict[tuple[str, str], tuple[float, list[dict[str, Any]]]] = {}
_BARS_TTL_SEC = 300.0
_MIN_BARS_LOCK = threading.Lock()
_MIN_BARS_MEM_CACHE: dict[tuple[str, str, int], tuple[float, list[dict[str, Any]]]] = {}
_MIN_BARS_TTL_SEC = 60.0
_SUPPORTED_TFS = {"1D", "1W", "1M", "60m", "30m", "15m", "10m", "5m", "3m", "1m"}
_TF_LABELS = {
    "1D": "日K",
    "1W": "週K",
    "1M": "月K",
    "60m": "60分K",
    "30m": "30分K",
    "15m": "15分K",
    "10m": "10分K",
    "5m": "5分K",
    "3m": "3分K",
    "1m": "1分K",
}

_HOT_TW_LOCK = threading.Lock()
_HOT_TW_CACHE: tuple[float, list[dict[str, str]]] | None = None
_HOT_TW_TTL_SEC = 300.0

_DIR_MAP_LOCK = threading.Lock()
_DIR_MAP_CACHE: dict[str, dict[str, str]] | None = None

RS_MACD_BULL_SET = {
    1, 2, 3, 16, 20, 24, 25, 32, 34, 37, 39, 40,
    44, 51, 55, 58, 60, 64, 65, 68, 73, 74,
}
RS_MACD_BEAR_SET = {
    5, 6, 9, 12, 14, 15, 17, 18, 21, 23, 27, 29,
    30, 38, 45, 46, 47, 49, 53, 54, 57, 59, 63, 71,
}
RS_MACD_SUPER_BULL = {16, 32, 65, 73, 74}

DEFAULT_FLAGSHIP_CFG: dict[str, Any] = {
    "enableSystem": True,
    "enableST": True, "stPeriods": 8, "stMultiplier": 2.0, "stChangeATR": True,
    "enableKDJSwing": True, "kdjLength": 21, "kdjRSVt": 5, "kdjKt": 2, "kdjJType": 0, "confirmBars": 2,
    "enableStepLines": True, "d2": 1.02, "dm2": 0.98,
    "enableUSMA": True, "usShortLen": 5, "usMedLen": 20, "usLongLen": 60,
    "enableWMAReso": True, "wmaP1": 3, "wmaP2": 50, "wmaP3": 26, "wmaP4": 9, "emaP1": 10, "emaP2": 20,
    "enableRiverModule": True, "len1": 10, "len2": 46, "shortDiffTol": 0.5, "longDiffTol": 0.5,
    "sigMode": 1, "filterMode": 1,
    "enableTrendBlock": False, "entanglePct": 1.5,
    "enableATR_TS": True, "atrtsLength": 10, "atrtsMultiplier": 2.0,
    "enableBestAutoMA": True,
    "bestMaChartMode": 2, "bestMaTradeMode": 1, "bestMaIncludeOpen": 0,
    "bestMaStatMode": 750, "bestMaStartDate": 20200101, "bestMaEndDate": 20251231,
    "bestMaOptMode": 1, "bestMaFloor": 5, "bestMaCeiling": 240, "bestMaStep": 5,
    "bestMaMinGroups": 5, "bestMaMinTrades": 10, "bestMaKeepPct": 80, "bestMaWinGap": 5,
}

DEFAULT_MA_CONFIGS: list[dict[str, Any]] = [
    {"id": "ma1", "period": 5, "enabled": False},
    {"id": "ma2", "period": 10, "enabled": False},
    {"id": "ma3", "period": 20, "enabled": False},
    {"id": "ma4", "period": 60, "enabled": False},
]

DEFAULT_SUB_SLOT: dict[str, Any] = {
    "enabled": True,
    "type": "vol",
    "tfLevel": "auto",
    "vma1Enabled": True, "vma1Period": 5,
    "vma2Enabled": True, "vma2Period": 10,
    "macdFast": 12, "macdSlow": 26, "macdSignal": 9,
    "rsi1Enabled": True, "rsi1Period": 6,
    "rsi2Enabled": True, "rsi2Period": 12,
    "towerLen": 3, "towerMode": 1, "towerMALen": 5, "towerTrendMALen": 20,
    "bbpLen1": 5, "bbpLen2": 20, "bbpRsiLen": 5, "bbpRsiLen2": 20,
    "bbpRsiNeutral": 50, "bbpLookback": 20,
    "rsFastLen": 6, "rsSlowLen": 38, "rsMacdLen": 64,
    "rsRsiShortLen": 5, "rsRsiLongLen": 60, "rsShortPeakLen": 5,
}

DEFAULT_SUB_SLOTS: list[dict[str, Any]] = [
    {**DEFAULT_SUB_SLOT, "enabled": False, "type": "vol"},
    {**DEFAULT_SUB_SLOT, "enabled": True, "type": "tower"},
    {**DEFAULT_SUB_SLOT, "enabled": True, "type": "bbp_rsi"},
]

SCREENER_CONDITION_LABELS: dict[str, str] = {
    # 旗艦模組一 SuperTrend
    "st_bull": "ST多頭軌道",
    "st_flip_buy": "ST近2日翻多",
    "st_bear": "ST空頭軌道",
    "st_flip_sell": "ST近2日翻空",
    # 旗艦模組二 KDJ
    "kdj_double_break": "KDJ雙重突破(對標+波段高)",
    "kdj_above_target": "突破對標壓力線(=買)",
    "kdj_below_target": "處於對標壓力線下",
    # 旗艦模組三 昨收步進線
    "step_up2": "漲幅達步進上階",
    "step_dn2": "跌幅達步進下階",
    # 旗艦模組四 US濾波
    "us_bull": "US均線多排",
    "us_bear": "US均線空排",
    # 旗艦模組五 WMA/EMA
    "wma_cond_bull": "WMA/EMA多方共振",
    "wma_dist_bull": "WMA極強多頭共振",
    "wma_cond_bear": "WMA/EMA空方共振",
    "wma_dist_bear": "WMA極強空頭共振",
    # 系統二 雙均線河流與共振
    "river_bull": "雙河流多頭",
    "river_buy_sig": "雙河流買訊",
    "river_dw_reso": "河流日週以上共振",
    "river_dwm_reso": "河流日週月大共振",
    "river_bear": "雙河流空頭",
    "river_sell_sig": "雙河流賣訊",
    # 系統二延伸 7大趨勢
    "trend_1_strong_bull": "趨勢區塊1.強多",
    "trend_2_pullback": "趨勢區塊2.多回檔",
    "trend_6_bear_to_bull": "趨勢區塊6.空轉多",
    "trend_4_strong_bear": "趨勢區塊4.強空",
    "trend_3_bull_rev": "趨勢區塊3.多反轉",
    "trend_7_entangle": "趨勢區塊7.糾結整理",
    # 系統三 ATR軌道
    "atr_bull": "ATR動態軌道偏多",
    "atr_bear": "ATR動態軌道偏空",
    # 旗艦模組七 最佳自動均線 V44
    "bestma_above": "股價大於最佳均線(↑)",
    "bestma_cross_up": "近2K上穿最佳均線",
    "bestma_plateau_bull": "高原穩定且站上最佳均線",
    "bestma_below": "股價小於最佳均線",
    "bestma_cross_dn": "近2K下穿最佳均線",
    # 均線 MA1~MA4
    "ma_bull_align": "均線多排且站上短均",
    "ma_golden_cross": "均線黃金交叉",
    "ma_bear_align": "均線空排且破短均",
    "ma_death_cross": "均線死亡交叉",
    # 副圖 VOL
    "vol_expand": "成交量放量(>1.3x VMA)",
    "vol_shrink": "成交量萎縮(<0.7x VMA)",
    # 副圖 MACD
    "macd_bull": "MACD多方(DIF>DEA,OSC>0)",
    "macd_golden": "MACD黃金交叉",
    "macd_bear": "MACD空方(DIF<DEA,OSC<0)",
    "macd_death": "MACD死亡交叉",
    # 副圖 RSI
    "rsi_bull": "RSI多方(R1>50且>R2)",
    "rsi_oversold": "RSI超賣(<30)",
    "rsi_overbought": "RSI超買(>75)",
    # 副圖 TOWER 寶塔線
    "tower_red": "寶塔線多頭紅磚",
    "tower_flip_red": "寶塔線近2日翻紅",
    "tower_best_buy": "寶塔線★最佳買點",
    "tower_green": "寶塔線空頭綠磚",
    "tower_flip_green": "寶塔線近2日翻綠",
    "tower_take_profit": "寶塔線停利/清倉",
    # 副圖 BBP+RSI
    "bbp_sync_bull": "BBP多頭共振",
    "bbp_entry_buy": "BBP多頭進場",
    "bbp_common_buy": "BBP共同買點",
    "bbp_exit_sell": "BBP空頭進場",
    # 副圖 RS-MACD
    "rsmacd_bull": "RS-MACD多頭動能",
    "rsmacd_super_buy": "RS-MACD強力突破",
    "rsmacd_bear": "RS-MACD空頭動能",
}


def _expected_latest_daily_tw() -> str:
    tz_tw = dt.timezone(dt.timedelta(hours=8))
    now = dt.datetime.now(tz_tw)
    d = now.date()
    if d.weekday() == 5:
        d -= dt.timedelta(days=1)
    elif d.weekday() == 6:
        d -= dt.timedelta(days=2)
    elif now.hour * 100 + now.minute < 1430:
        d -= dt.timedelta(days=1)
        while d.weekday() >= 5:
            d -= dt.timedelta(days=1)
    return d.strftime("%Y/%m/%d")


def _load_directory_map() -> dict[str, dict[str, str]]:
    global _DIR_MAP_CACHE
    with _DIR_MAP_LOCK:
        if _DIR_MAP_CACHE is not None:
            return _DIR_MAP_CACHE
        out: dict[str, dict[str, str]] = {}
        dir_file = ROOT_DIR / "data" / "market_directory.json"
        if dir_file.exists():
            try:
                rows = json.loads(dir_file.read_text(encoding="utf-8")).get("stocks", [])
                for r in rows:
                    c = str(r.get("code", "")).strip()
                    if c:
                        out[c] = {"name": str(r.get("name", c)), "market": str(r.get("market", "tse"))}
            except Exception:  # noqa: BLE001
                pass
        _DIR_MAP_CACHE = out
        return out


def _fetch_hot_tw_symbols(limit: int = 60) -> list[dict[str, str]]:
    """Fetch top active common stocks & ETFs from TWSE + TPEx by volume."""
    global _HOT_TW_CACHE
    now_mono = time.monotonic()
    with _HOT_TW_LOCK:
        if _HOT_TW_CACHE and (now_mono - _HOT_TW_CACHE[0]) < _HOT_TW_TTL_SEC:
            return _HOT_TW_CACHE[1][:limit]

    dir_map = _load_directory_map()
    ranked: list[tuple[float, str, str, str]] = []
    try:
        with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
            f_tse = pool.submit(http_get_json, "https://openapi.twse.com.tw/v1/exchangeReport/STOCK_DAY_ALL", 8)
            f_otc = pool.submit(http_get_json, "https://www.tpex.org.tw/openapi/v1/tpex_mainboard_quotes", 8)
            tse_rows = []
            otc_rows = []
            try:
                tse_rows = f_tse.result() or []
            except Exception:  # noqa: BLE001
                pass
            try:
                otc_rows = f_otc.result() or []
            except Exception:  # noqa: BLE001
                pass

        for row in tse_rows:
            code = str(row.get("Code", "")).strip()
            if not code or (len(code) > 5 and not code.startswith("00")):
                continue
            cp = parse_num(row.get("ClosingPrice"))
            vol = parse_num(row.get("TradeVolume")) or 0.0
            if cp is None or cp <= 0 or vol <= 0:
                continue
            name = str(row.get("Name", "")).strip() or dir_map.get(code, {}).get("name", code)
            ranked.append((vol, code, name, "tse"))

        for row in otc_rows:
            code = str(row.get("SecuritiesCompanyCode", "")).strip()
            if not code or (len(code) > 5 and not code.startswith("00")):
                continue
            cp = parse_num(row.get("Close"))
            vol = parse_num(row.get("TradingShares")) or 0.0
            if cp is None or cp <= 0 or vol <= 0:
                continue
            name = str(row.get("CompanyName", "")).strip() or dir_map.get(code, {}).get("name", code)
            ranked.append((vol, code, name, "otc"))

        ranked.sort(key=lambda x: x[0], reverse=True)
    except Exception:  # noqa: BLE001
        pass

    out: list[dict[str, str]] = []
    seen: set[str] = set()
    for _vol, code, name, mkt in ranked[:100]:
        if code in seen:
            continue
        seen.add(code)
        out.append({"code": code, "name": name, "market": dir_map.get(code, {}).get("market", mkt)})

    if not out:
        # 離線備援：以 market_directory 前面與本機既有熱門股代碼為標的池
        for code, info in list(dir_map.items())[:80]:
            out.append({"code": code, "name": info.get("name", code), "market": info.get("market", "tse")})

    with _HOT_TW_LOCK:
        _HOT_TW_CACHE = (now_mono, out)
    return out[:limit]


def _fetch_yahoo_1y_bars(code: str, market: str) -> list[dict[str, Any]]:
    is_glob = is_global_symbol(code, market)
    candidates: list[str] = []
    if is_glob:
        candidates = [code]
    elif code.upper() in {"TAIEX", "^TWII"}:
        candidates = ["^TWII"]
    elif market == "otc":
        candidates = [f"{code}.TWO", f"{code}.TW"]
    else:
        candidates = [f"{code}.TW", f"{code}.TWO"]

    tz_tw = dt.timezone(dt.timedelta(hours=8))
    for y_sym in candidates:
        url = (
            f"https://query1.finance.yahoo.com/v8/finance/chart/{urllib.parse.quote(y_sym)}"
            "?range=1y&interval=1d"
        )
        try:
            payload = http_get_json(url, timeout=6)
        except Exception:  # noqa: BLE001
            continue
        result = (payload.get("chart", {}).get("result") or [None])[0]
        if not result:
            continue
        timestamps = result.get("timestamp") or []
        quote = (result.get("indicators", {}).get("quote") or [{}])[0]
        opens = quote.get("open") or []
        highs = quote.get("high") or []
        lows = quote.get("low") or []
        closes = quote.get("close") or []
        vols = quote.get("volume") or []

        by_date: dict[str, dict[str, Any]] = {}
        for idx, ts in enumerate(timestamps):
            if idx >= len(closes):
                break
            c = closes[idx]
            o = opens[idx] if idx < len(opens) else None
            h = highs[idx] if idx < len(highs) else None
            l = lows[idx] if idx < len(lows) else None
            v = vols[idx] if idx < len(vols) else 0
            if None in (c, o, h, l) or float(c) <= 0:
                continue
            fo, fh, fl, fc = float(o), float(h), float(l), float(c)
            fv = float(v or 0)
            if not is_glob and code.upper() not in {"TAIEX", "^TWII"} and fv <= 0 and fo == fh == fl == fc:
                continue
            d_str = dt.datetime.fromtimestamp(int(ts), tz_tw).strftime("%Y/%m/%d")
            vol_val = int(round(fv / (1.0 if is_glob else 1000.0)))
            dec = 4 if (is_glob and abs(fc) < 20) else 2
            by_date[d_str] = {
                "date": d_str,
                "open": round(fo, dec),
                "high": round(fh, dec),
                "low": round(fl, dec),
                "close": round(fc, dec),
                "volume": max(0, vol_val),
            }
        if by_date:
            out = [by_date[k] for k in sorted(by_date.keys())]
            for i, b in enumerate(out):
                b["prevClose"] = out[i - 1]["close"] if i > 0 else b["open"]
            return out
    return []


def _normalize_bars(raw_bars: list[dict[str, Any]], max_bars: int = 1050, drop_zero_vol_flat: bool = False) -> list[dict[str, Any]]:
    tail = raw_bars[-max_bars:] if len(raw_bars) > max_bars else raw_bars
    out: list[dict[str, Any]] = []
    for b in tail:
        c = b.get("close")
        if c is None or float(c) <= 0:
            continue
        c_f = float(c)
        o_f = float(b.get("open") if b.get("open") is not None else c_f)
        h_f = float(b.get("high") if b.get("high") is not None else c_f)
        l_f = float(b.get("low") if b.get("low") is not None else c_f)
        v_f = float(b.get("volume") or 0)
        if drop_zero_vol_flat and v_f <= 0 and o_f == h_f == l_f == c_f:
            continue
        out.append({
            "date": str(b.get("date", "")),
            "open": o_f,
            "high": max(h_f, o_f, c_f),
            "low": min(l_f, o_f, c_f),
            "close": c_f,
            "volume": v_f,
            "prevClose": float(b.get("prevClose") or o_f),
        })
    for i, b in enumerate(out):
        if i > 0:
            b["prevClose"] = out[i - 1]["close"]
    return out


def _apply_live_quote_overlay(
    bars: list[dict[str, Any]],
    code: str,
    market: str,
    live_quote: dict[str, Any] | None,
) -> list[dict[str, Any]]:
    if not bars or not live_quote:
        return bars
    price = live_quote.get("price")
    q_date = str(live_quote.get("date") or "")
    if price is None or float(price) <= 0 or not q_date:
        return bars

    out = [dict(b) for b in bars]
    last = out[-1]
    p_f = float(price)
    o_f = float(live_quote.get("open") or p_f)
    h_f = float(live_quote.get("high") or p_f)
    l_f = float(live_quote.get("low") or p_f)
    v_f = float(live_quote.get("volume") or 0)

    if q_date == last["date"]:
        last["close"] = p_f
        last["high"] = max(last["high"], h_f, p_f)
        last["low"] = min(last["low"], l_f, p_f)
        if v_f > 0:
            last["volume"] = v_f
        return out

    if q_date > last["date"]:
        try:
            wd = dt.datetime.strptime(q_date, "%Y/%m/%d").weekday()
        except Exception:
            wd = 0
        if wd >= 5:
            return out

        is_glob = is_global_symbol(code, market)
        is_fut = not is_glob and (market == "fut" or "*" in code or code.upper().startswith("FITX"))
        tz_tw = dt.timezone(dt.timedelta(hours=8))
        now_tw = dt.datetime.now(tz_tw)
        tw_date = now_tw.strftime("%Y/%m/%d")
        tw_hhmm = f"{now_tw.hour:02d}:{now_tw.minute:02d}"

        if is_glob:
            session_ready = True
        elif is_fut:
            session_ready = q_date < tw_date or (q_date == tw_date and (tw_hhmm <= "05:05" or tw_hhmm >= "08:45"))
        else:
            session_ready = q_date < tw_date or (q_date == tw_date and tw_hhmm >= "09:00")

        same_ohlcv = (
            o_f == last["open"]
            and h_f == last["high"]
            and l_f == last["low"]
            and p_f == last["close"]
            and v_f == last["volume"]
        )
        if session_ready and not same_ohlcv and (is_glob or v_f > 0):
            out.append({
                "date": q_date,
                "open": o_f,
                "high": max(h_f, o_f, p_f),
                "low": min(l_f, o_f, p_f),
                "close": p_f,
                "volume": v_f,
                "prevClose": float(live_quote.get("prevClose") or last["close"]),
            })
    return out


def load_symbol_daily_bars(
    code: str,
    market: str,
    cache_dir: Path,
    data_dir: Path,
    live_quote: dict[str, Any] | None = None,
) -> list[dict[str, Any]]:
    key = (code, market or "tse")
    now_mono = time.monotonic()
    bars: list[dict[str, Any]] | None = None

    with _BARS_LOCK:
        hit = _BARS_MEM_CACHE.get(key)
        if hit:
            ttl = _BARS_TTL_SEC if hit[1] else 120.0
            if (now_mono - hit[0]) < ttl:
                bars = hit[1]

    if bars is None:
        safe_code = re.sub(r"[^A-Za-z0-9._-]", "_", code)
        expected_date = _expected_latest_daily_tw()
        is_glob = is_global_symbol(code, market)
        is_fut = not is_glob and (market == "fut" or "*" in code or code.upper().startswith("FITX"))
        is_idx = code.upper() in {"TAIEX", "^TWII", "TPEX"} or market == "idx"
        drop_flat = not is_glob and not is_fut and not is_idx
        stale_bars: list[dict[str, Any]] | None = None
        for fp in (cache_dir / f"{safe_code}.json", data_dir / f"{safe_code}.json"):
            if not fp.exists():
                continue
            try:
                obj = json.loads(fp.read_text(encoding="utf-8"))
                kd = obj.get("klineData") or []
                if kd:
                    norm_kd = _normalize_bars(kd, drop_zero_vol_flat=drop_flat)
                    if str(kd[-1].get("date", "")) >= expected_date or is_glob or is_fut:
                        bars = norm_kd
                        break
                    if stale_bars is None:
                        stale_bars = norm_kd
            except Exception:  # noqa: BLE001
                continue

        if bars is None and not is_fut:
            fetched = _fetch_yahoo_1y_bars(code, market)
            if fetched:
                bars = _normalize_bars(fetched, drop_zero_vol_flat=drop_flat)
        if bars is None:
            bars = stale_bars or []

        with _BARS_LOCK:
            if len(_BARS_MEM_CACHE) >= 300:
                oldest = min(_BARS_MEM_CACHE, key=lambda k: _BARS_MEM_CACHE[k][0])
                _BARS_MEM_CACHE.pop(oldest, None)
            _BARS_MEM_CACHE[key] = (now_mono, bars)

    if not bars:
        return []
    return _apply_live_quote_overlay(bars, code, market, live_quote)


def _fetch_fast_yahoo_minute_bars(
    code: str,
    market: str,
    interval_min: int,
    data_dir: Path,
) -> list[dict[str, Any]]:
    """Fast single-request real Yahoo Finance intraday bar fetcher with rolling local cache fallback."""
    is_glob = is_global_symbol(code, market)
    cu = code.upper()
    is_idx = cu in {"TAIEX", "^TWII"}
    if is_glob:
        candidates = [code]
    elif is_idx:
        candidates = ["^TWII"]
    elif market == "otc":
        candidates = [f"{code}.TWO", f"{code}.TW"]
    else:
        candidates = [f"{code}.TW", f"{code}.TWO"]

    interval_min = max(1, int(interval_min))
    if interval_min >= 60 and interval_min % 60 == 0:
        y_int, y_range, agg_min = "60m", "60d", (None if interval_min == 60 else interval_min)
    elif interval_min == 30:
        y_int, y_range, agg_min = "30m", "30d", None
    elif interval_min == 15:
        y_int, y_range, agg_min = "15m", "15d", None
    elif interval_min == 10:
        y_int, y_range, agg_min = "5m", "15d", 10
    elif interval_min == 5:
        y_int, y_range, agg_min = "5m", "10d", None
    elif interval_min == 3:
        y_int, y_range, agg_min = "1m", "5d", 3
    else:
        y_int, y_range, agg_min = "1m", "5d", (None if interval_min == 1 else interval_min)

    vol_div = 1.0 if is_glob else 1000.0
    fetched_rows: list[dict[str, Any]] = []
    used_sym = candidates[0]
    for y_sym in candidates:
        url = (
            f"https://query1.finance.yahoo.com/v8/finance/chart/{urllib.parse.quote(y_sym)}"
            f"?range={y_range}&interval={y_int}"
        )
        try:
            payload = http_get_json(url, timeout=6)
        except Exception:  # noqa: BLE001
            continue
        res = (payload.get("chart", {}).get("result") or [None])[0]
        if not res:
            continue
        timestamps = res.get("timestamp") or []
        quote = (res.get("indicators", {}).get("quote") or [{}])[0]
        opens = quote.get("open") or []
        highs = quote.get("high") or []
        lows = quote.get("low") or []
        closes = quote.get("close") or []
        volumes = quote.get("volume") or []
        for i, ts in enumerate(timestamps):
            o = opens[i] if i < len(opens) else None
            h = highs[i] if i < len(highs) else None
            l = lows[i] if i < len(lows) else None
            c = closes[i] if i < len(closes) else None
            v = volumes[i] if i < len(volumes) else 0
            if None in (ts, o, h, l, c) or float(c) <= 0:
                continue
            fetched_rows.append({
                "ts": int(ts),
                "o": float(o),
                "h": float(h),
                "l": float(l),
                "c": float(c),
                "v": float(v or 0) / vol_div,
            })
        if fetched_rows:
            used_sym = y_sym
            break

    # 合併既有本機分鐘歷史快取以確保暖身根數充足（不寫檔避免高併發 I/O 鎖競爭）
    merged_map: dict[int, dict[str, Any]] = {}
    safe_sym = re.sub(r"[^A-Za-z0-9._-]", "_", used_sym)
    cache_file = data_dir / "cache_on_demand" / "minute_history" / f"{safe_sym}_{y_int}.json"
    if cache_file.exists():
        try:
            cached = json.loads(cache_file.read_text(encoding="utf-8"))
            if isinstance(cached, list):
                for row in cached[-600:]:
                    if isinstance(row, dict) and "ts" in row:
                        merged_map[int(row["ts"])] = row
        except Exception:  # noqa: BLE001
            pass
    for row in fetched_rows:
        merged_map[row["ts"]] = row
    if not merged_map:
        return []

    sorted_rows = [merged_map[t] for t in sorted(merged_map.keys())[-600:]]
    tz_tw = dt.timezone(dt.timedelta(hours=8))
    if agg_min is None:
        out: list[dict[str, Any]] = []
        for idx, b in enumerate(sorted_rows):
            dt_tw = dt.datetime.fromtimestamp(b["ts"], tz_tw)
            out.append({
                "date": dt_tw.strftime("%Y/%m/%d %H:%M"),
                "open": float(b["o"]),
                "high": float(b["h"]),
                "low": float(b["l"]),
                "close": float(b["c"]),
                "volume": float(b.get("v") or 0),
                "prevClose": float(sorted_rows[idx - 1]["c"]) if idx > 0 else float(b["o"]),
            })
        return out

    buckets: dict[str, dict[str, Any]] = {}
    order: list[str] = []
    for b in sorted_rows:
        dt_tw = dt.datetime.fromtimestamp(b["ts"], tz_tw)
        total_min = dt_tw.hour * 60 + dt_tw.minute
        slot_start = (total_min // agg_min) * agg_min if is_glob else (540 + (max(0, total_min - 540) // agg_min) * agg_min)
        hh, mm = divmod(slot_start, 60)
        key = f"{dt_tw.strftime('%Y/%m/%d')} {hh:02d}:{mm:02d}"
        if key not in buckets:
            order.append(key)
            buckets[key] = {
                "date": key,
                "open": float(b["o"]),
                "high": float(b["h"]),
                "low": float(b["l"]),
                "close": float(b["c"]),
                "volume": float(b.get("v") or 0),
            }
        else:
            bk = buckets[key]
            bk["high"] = max(bk["high"], float(b["h"]))
            bk["low"] = min(bk["low"], float(b["l"]))
            bk["close"] = float(b["c"])
            bk["volume"] += float(b.get("v") or 0)
    out = [buckets[k] for k in order]
    for idx, b in enumerate(out):
        b["prevClose"] = out[idx - 1]["close"] if idx > 0 else b["open"]
    return out


def _is_valid_session_minute(
    date_str: str,
    hh: int,
    mm: int,
    code: str,
    market: str,
) -> bool:
    """Reject out-of-session / weekend snapshot poll timestamps from fabricating phantom minute bars."""
    if not (0 <= hh <= 23 and 0 <= mm <= 59):
        return False
    try:
        wd = dt.datetime.strptime(date_str[:10], "%Y/%m/%d").weekday()
    except Exception:
        return False
    mins = hh * 60 + mm
    cu = code.upper()
    is_glob = is_global_symbol(code, market)
    if is_glob:
        if any(cu.endswith(suf) for suf in ("-USD", "USDT")):
            return True
        return wd < 5
    is_fut = market == "fut" or "*" in code or cu.startswith("FITX")
    if is_fut:
        if wd == 6:
            return False
        if wd == 5:
            return mins <= 305
        return (525 <= mins <= 825) or (mins >= 900) or (wd >= 1 and mins <= 305)
    # 台股現貨與加權/櫃買指數：僅週一至週五 09:00 ~ 13:35
    return wd < 5 and (540 <= mins <= 815)


def _apply_live_minute_overlay(
    bars: list[dict[str, Any]],
    code: str,
    market: str,
    interval_min: int,
    live_quote: dict[str, Any] | None,
    intraday_ticks: list[dict[str, Any]] | None = None,
) -> list[dict[str, Any]]:
    """Merge real-time ticks / live quote into the latest intraday K-bar bucket."""
    if not bars:
        return bars
    out = [dict(b) for b in bars]
    m_step = max(1, int(interval_min or 5))
    by_date = {b["date"]: b for b in out}

    if intraday_ticks:
        q_date = str((live_quote or {}).get("date") or out[-1]["date"][:10])[:10]
        for t in intraday_ticks[-120:]:
            hhmm = str(t.get("time", ""))[:5]
            if ":" not in hhmm:
                continue
            try:
                hh_i, mm_i = int(hhmm.split(":", 1)[0]), int(hhmm.split(":", 1)[1])
                p = float(t.get("price") or t.get("close") or 0)
                v = float(t.get("volume") or 0)
            except Exception:
                continue
            if p <= 0 or not _is_valid_session_minute(q_date, hh_i, mm_i, code, market):
                continue
            slot = ((hh_i * 60 + mm_i) // m_step) * m_step
            bh, bm = divmod(slot, 60)
            key = f"{q_date} {bh:02d}:{bm:02d}"
            if key in by_date:
                ex = by_date[key]
                ex["high"] = max(ex["high"], p)
                ex["low"] = min(ex["low"], p)
                ex["close"] = p
                ex["volume"] = max(ex["volume"], v)
            elif key > out[-1]["date"]:
                nb = {"date": key, "open": p, "high": p, "low": p, "close": p, "volume": v, "prevClose": out[-1]["close"]}
                by_date[key] = nb
                out.append(nb)

    if live_quote:
        q_src = str(live_quote.get("source") or "")
        price = live_quote.get("price")
        q_date = str(live_quote.get("date") or "")[:10]
        q_time = str(live_quote.get("time") or "")[:5]
        if q_src not in ("twse_day_all", "tpex_quotes") and price is not None and float(price) > 0 and q_date and ":" in q_time:
            try:
                hh_i, mm_i = int(q_time.split(":", 1)[0]), int(q_time.split(":", 1)[1])
                p_f = float(price)
                if _is_valid_session_minute(q_date, hh_i, mm_i, code, market):
                    slot = ((hh_i * 60 + mm_i) // m_step) * m_step
                    bh, bm = divmod(slot, 60)
                    key = f"{q_date} {bh:02d}:{bm:02d}"
                    o_f = float(live_quote.get("open") or 0)
                    h_f = float(live_quote.get("high") or 0)
                    l_f = float(live_quote.get("low") or 0)
                    v_f = float(live_quote.get("volume") or 0)
                    if key in by_date:
                        ex = by_date[key]
                        ex["high"] = max(ex["high"], p_f)
                        ex["low"] = min(ex["low"], p_f)
                        ex["close"] = p_f
                    elif key > out[-1]["date"]:
                        is_new_day = q_date > out[-1]["date"][:10]
                        if is_new_day:
                            bar_o = o_f if o_f > 0 else p_f
                            bar_h = max(h_f, bar_o, p_f) if h_f > 0 else max(bar_o, p_f)
                            bar_l = min(l_f, bar_o, p_f) if l_f > 0 else min(bar_o, p_f)
                            out.append({
                                "date": key,
                                "open": bar_o,
                                "high": bar_h,
                                "low": bar_l,
                                "close": p_f,
                                "volume": v_f,
                                "prevClose": float(live_quote.get("prevClose") or out[-1]["close"]),
                            })
                        else:
                            prev_c = out[-1]["close"]
                            out.append({
                                "date": key,
                                "open": prev_c,
                                "high": max(prev_c, p_f),
                                "low": min(prev_c, p_f),
                                "close": p_f,
                                "volume": 0.0,
                                "prevClose": prev_c,
                            })
            except Exception:
                pass

    out.sort(key=lambda x: x["date"])
    for idx, b in enumerate(out):
        b["prevClose"] = out[idx - 1]["close"] if idx > 0 else b["open"]
    return out


def load_symbol_minute_bars(
    code: str,
    market: str,
    interval_min: int,
    data_dir: Path,
    live_quote: dict[str, Any] | None = None,
    intraday_ticks: list[dict[str, Any]] | None = None,
    taifex_intraday_fetcher: Any = None,
) -> list[dict[str, Any]]:
    m_int = max(1, int(interval_min or 5))
    key = (code, market or "tse", m_int)
    now_mono = time.monotonic()
    bars: list[dict[str, Any]] | None = None

    with _MIN_BARS_LOCK:
        hit = _MIN_BARS_MEM_CACHE.get(key)
        if hit:
            ttl = _MIN_BARS_TTL_SEC if hit[1] else 45.0
            if (now_mono - hit[0]) < ttl:
                bars = hit[1]

    if bars is None:
        cu = code.upper()
        is_glob = is_global_symbol(code, market)
        is_fut = not is_glob and (market == "fut" or "*" in code or cu.startswith("FITX"))
        raw_bars: list[dict[str, Any]] = []
        if is_fut and callable(taifex_intraday_fetcher):
            try:
                raw_bars = taifex_intraday_fetcher(interval_min=m_int) or []
            except Exception:  # noqa: BLE001
                raw_bars = []
        elif cu == "TPEX" and callable(taifex_intraday_fetcher):
            try:
                raw_bars = taifex_intraday_fetcher(interval_min=m_int, spot_symbol="GTF-S") or []
            except Exception:  # noqa: BLE001
                raw_bars = []
        else:
            raw_bars = _fetch_fast_yahoo_minute_bars(code, market, m_int, data_dir)
            if not raw_bars and cu in {"TAIEX", "^TWII"} and callable(taifex_intraday_fetcher):
                try:
                    raw_bars = taifex_intraday_fetcher(interval_min=m_int, spot_symbol="TXF-S") or []
                except Exception:  # noqa: BLE001
                    raw_bars = []
        bars = _normalize_bars(raw_bars[-420:]) if raw_bars else []
        with _MIN_BARS_LOCK:
            if len(_MIN_BARS_MEM_CACHE) >= 320:
                oldest = min(_MIN_BARS_MEM_CACHE, key=lambda k: _MIN_BARS_MEM_CACHE[k][0])
                _MIN_BARS_MEM_CACHE.pop(oldest, None)
            _MIN_BARS_MEM_CACHE[key] = (now_mono, bars)

    if not bars:
        return []
    return _apply_live_minute_overlay(bars, code, market, m_int, live_quote, intraday_ticks)


# ---------------------------------------------------------------------------
# Technical Math Helpers (Exact parity with index.html)
# ---------------------------------------------------------------------------
def _calc_sma(closes: list[float], idx: int, period: int) -> float | None:
    if idx < period - 1 or period <= 0:
        return None
    return sum(closes[idx - period + 1 : idx + 1]) / period


def _calc_partial_sma(closes: list[float], idx: int, period: int) -> float:
    p = max(1, period)
    start = max(0, idx - p + 1)
    return sum(closes[start : idx + 1]) / (idx - start + 1)


def _calc_wma(closes: list[float], idx: int, period: int) -> float | None:
    if idx < period - 1 or period <= 0:
        return None
    s = 0.0
    ws = 0
    for j in range(period):
        w = period - j
        s += closes[idx - j] * w
        ws += w
    return s / ws


def _compute_ehlers_us(closes: list[float], period: int) -> list[float]:
    p = max(2, int(period or 5))
    a1 = math.exp(-1.414 * math.pi / p)
    b1 = 2.0 * a1 * math.cos(1.414 * math.pi / p)
    c2 = b1
    c3 = -a1 * a1
    c1 = (1.0 + c2 - c3) / 4.0
    n = len(closes)
    out = [0.0] * n
    for i in range(n):
        c = closes[i]
        if i < 2:
            out[i] = c
        else:
            out[i] = (
                (1.0 - c1) * c
                + (2.0 * c1 - c2) * closes[i - 1]
                - (c1 + c3) * closes[i - 2]
                + c2 * out[i - 1]
                + c3 * out[i - 2]
            )
    return out


def _calc_rsi_series(closes: list[float], period: int) -> list[float]:
    p = max(1, int(period or 6))
    n = len(closes)
    if n == 0:
        return []
    out = [50.0] * n
    avg_g = 0.0
    avg_l = 0.0
    for i in range(1, n):
        diff = closes[i] - closes[i - 1]
        gain = diff if diff > 0 else 0.0
        loss = -diff if diff < 0 else 0.0
        if i <= p:
            avg_g += gain / p
            avg_l += loss / p
            if i == p:
                rs = 100.0 if avg_l == 0 else (avg_g / avg_l)
                out[i] = 100.0 - 100.0 / (1.0 + rs)
            else:
                out[i] = 50.0
        else:
            avg_g = (avg_g * (p - 1) + gain) / p
            avg_l = (avg_l * (p - 1) + loss) / p
            rs = 100.0 if avg_l == 0 else (avg_g / avg_l)
            out[i] = 100.0 - 100.0 / (1.0 + rs)
    return out


def _week_mon_key(date_str: str) -> str:
    try:
        d = dt.datetime.strptime(date_str[:10], "%Y/%m/%d").date()
        mon = d - dt.timedelta(days=d.weekday())
        return mon.strftime("%Y/%m/%d")
    except Exception:
        return date_str[:10]


def _aggregate_weekly(bars: list[dict[str, Any]]) -> list[dict[str, Any]]:
    groups: list[dict[str, Any]] = []
    cur_k = ""
    cur: dict[str, Any] | None = None
    for b in bars:
        wk = _week_mon_key(b["date"])
        if wk != cur_k:
            if cur is not None:
                groups.append(cur)
            cur_k = wk
            cur = {
                "date": b["date"],
                "open": b["open"],
                "high": b["high"],
                "low": b["low"],
                "close": b["close"],
                "volume": b.get("volume", 0.0),
            }
        elif cur is not None:
            cur["date"] = b["date"]
            cur["high"] = max(cur["high"], b["high"])
            cur["low"] = min(cur["low"], b["low"])
            cur["close"] = b["close"]
            cur["volume"] += b.get("volume", 0.0)
    if cur is not None:
        groups.append(cur)
    for i, g in enumerate(groups):
        g["prevClose"] = groups[i - 1]["close"] if i > 0 else g["open"]
    return groups


def _aggregate_monthly(bars: list[dict[str, Any]]) -> list[dict[str, Any]]:
    groups: list[dict[str, Any]] = []
    cur_k = ""
    cur: dict[str, Any] | None = None
    for b in bars:
        mk = b["date"][:7]
        if mk != cur_k:
            if cur is not None:
                groups.append(cur)
            cur_k = mk
            cur = {
                "date": mk,
                "open": b["open"],
                "high": b["high"],
                "low": b["low"],
                "close": b["close"],
                "volume": b.get("volume", 0.0),
            }
        elif cur is not None:
            cur["high"] = max(cur["high"], b["high"])
            cur["low"] = min(cur["low"], b["low"])
            cur["close"] = b["close"]
            cur["volume"] += b.get("volume", 0.0)
    if cur is not None:
        groups.append(cur)
    for i, g in enumerate(groups):
        g["prevClose"] = groups[i - 1]["close"] if i > 0 else g["open"]
    return groups


def _compute_river_bull_map(
    bars: list[dict[str, Any]], len1: int, len2: int, short_tol: float, long_tol: float
) -> dict[str, bool]:
    out: dict[str, bool] = {}
    if not bars:
        return out
    closes = [b["close"] for b in bars]
    k1 = 2.0 / (len1 + 1)
    k2 = 2.0 / (len2 + 1)
    ema1 = closes[0]
    ema2 = closes[0]
    for i, b in enumerate(bars):
        c = closes[i]
        ema1 = c * k1 + ema1 * (1.0 - k1)
        ema2 = c * k2 + ema2 * (1.0 - k2)
        sma1 = _calc_sma(closes, i, len1)
        sma2 = _calc_sma(closes, i, len2)
        s1 = sma1 if sma1 is not None else ema1
        s2 = sma2 if sma2 is not None else ema2
        mid1 = (s1 + ema1) / 2.0
        mid2 = (s2 + ema2) / 2.0
        is_bull = (
            ema1 >= s1 * (1.0 - short_tol * 0.01)
            and ema2 >= s2 * (1.0 - long_tol * 0.01)
            and mid1 > mid2
            and c > min(s1, ema1)
        )
        out[b["date"]] = is_bull
    return out


# ---------------------------------------------------------------------------
# Flagship + MA + Subchart Evaluators
# ---------------------------------------------------------------------------
def compute_flagship_flags(bars: list[dict[str, Any]], cfg: dict[str, Any]) -> dict[str, bool]:
    """Evaluate all Plot1~Plot88 flagship conditions on the latest 2 daily bars."""
    n = len(bars)
    if n < 3:
        return {}
    c_cfg = {**DEFAULT_FLAGSHIP_CFG, **(cfg or {})}
    closes = [b["close"] for b in bars]
    highs = [b["high"] for b in bars]
    lows = [b["low"] for b in bars]

    st_n = max(1, int(c_cfg.get("stPeriods") or 8))
    st_mult = float(c_cfg.get("stMultiplier") or 2.0)
    st_change_atr = bool(c_cfg.get("stChangeATR", True))
    k_len = max(1, int(c_cfg.get("kdjLength") or 21))
    k_rsvt = max(1, int(c_cfg.get("kdjRSVt") or 5))
    k_kt = max(1, int(c_cfg.get("kdjKt") or 2))
    k_jtype = int(c_cfg.get("kdjJType") or 0)
    c_bars = max(1, int(c_cfg.get("confirmBars") or 2))
    len1 = max(1, int(c_cfg.get("len1") or 10))
    len2 = max(1, int(c_cfg.get("len2") or 46))
    short_tol = float(c_cfg.get("shortDiffTol") or 0.5)
    long_tol = float(c_cfg.get("longDiffTol") or 0.5)
    atr_len = max(1, int(c_cfg.get("atrtsLength") or 10))
    atr_mult = float(c_cfg.get("atrtsMultiplier") or 2.0)
    entangle_pct = float(c_cfg.get("entanglePct") or 1.5)
    sig_mode = int(c_cfg.get("sigMode") or 1)
    filter_mode = int(c_cfg.get("filterMode") or 1)
    d2 = float(c_cfg.get("d2") or 1.02)
    dm2 = float(c_cfg.get("dm2") or 0.98)

    tr = [0.0] * n
    st_atr = [0.0] * n
    ts_atr = [0.0] * n
    st_sum = 0.0
    ts_sum = 0.0
    for i in range(n):
        tr[i] = (
            highs[i] - lows[i]
            if i == 0
            else max(highs[i] - lows[i], abs(highs[i] - closes[i - 1]), abs(lows[i] - closes[i - 1]))
        )
        if st_change_atr:
            if i < st_n:
                st_sum += tr[i]
                st_atr[i] = st_sum / (i + 1)
            else:
                st_atr[i] = (st_atr[i - 1] * (st_n - 1) + tr[i]) / st_n
        else:
            cnt = min(st_n, i + 1)
            st_atr[i] = sum(tr[i - cnt + 1 : i + 1]) / cnt
        if i < atr_len:
            ts_sum += tr[i]
            ts_atr[i] = ts_sum / (i + 1)
        else:
            ts_atr[i] = (ts_atr[i - 1] * (atr_len - 1) + tr[i]) / atr_len

    us_short = _compute_ehlers_us(closes, int(c_cfg.get("usShortLen") or 5))
    us_med = _compute_ehlers_us(closes, int(c_cfg.get("usMedLen") or 20))
    us_long = _compute_ehlers_us(closes, int(c_cfg.get("usLongLen") or 60))

    weekly_bars = _aggregate_weekly(bars)
    monthly_bars = _aggregate_monthly(bars)
    week_bull_map = _compute_river_bull_map(weekly_bars, len1, len2, short_tol, long_tol)
    month_bull_map = _compute_river_bull_map(monthly_bars, len1, len2, short_tol, long_tol)
    latest_week_bull = week_bull_map.get(weekly_bars[-1]["date"], False) if weekly_bars else False
    latest_month_bull = month_bull_map.get(monthly_bars[-1]["date"], False) if monthly_bars else False
    week_by_mon = {_week_mon_key(wb["date"]): week_bull_map.get(wb["date"], False) for wb in weekly_bars}

    st_final_up = 0.0
    st_final_dn = 0.0
    st_trend = 1
    k_val = 50.0
    d_val = 50.0
    k_arr = [50.0] * n
    diff_arr = [0.0] * n
    xq_ready_bar = max(int(c_cfg.get("usLongLen") or 60), int(c_cfg.get("lookback") or 60), k_len + c_bars * 2 + 5) - 1
    ready_start = max(2, c_bars * 2 + 1, xq_ready_bar if n > xq_ready_bar else 0)
    target_price = 0.0
    k_high_price = 0.0
    k_low_price = 0.0
    last_k_high = 0.0
    last_k_low = 0.0
    is_k_high_active = False
    is_k_low_active = False
    ema1 = closes[0]
    ema2 = closes[0]
    prev_ema_diff = 0.0
    rv_ema1 = closes[0]
    rv_ema2 = closes[0]
    in_pos = 0
    atr_trail = closes[0]

    k1 = 2.0 / (max(1, int(c_cfg.get("emaP1") or 10)) + 1)
    k2 = 2.0 / (max(1, int(c_cfg.get("emaP2") or 20)) + 1)
    rk1 = 2.0 / (len1 + 1)
    rk2 = 2.0 / (len2 + 1)
    wp1 = max(1, int(c_cfg.get("wmaP1") or 3))
    wp2 = max(1, int(c_cfg.get("wmaP2") or 50))
    wp3 = max(1, int(c_cfg.get("wmaP3") or 26))
    wp4 = max(1, int(c_cfg.get("wmaP4") or 9))

    states: list[dict[str, Any]] = []
    for i in range(n):
        c = closes[i]
        pc = closes[i - 1] if i > 0 else c
        hl2 = (highs[i] + lows[i]) / 2.0
        b_up = hl2 - st_mult * st_atr[i]
        b_dn = hl2 + st_mult * st_atr[i]
        st_final_up = max(b_up, st_final_up) if (i > 0 and pc > st_final_up) else b_up
        st_final_dn = min(b_dn, st_final_dn) if (i > 0 and pc < st_final_dn) else b_dn
        prev_st = st_trend
        if st_trend == 1 and c < st_final_up:
            st_trend = -1
        elif st_trend == -1 and c > st_final_dn:
            st_trend = 1
        st_sig_up = i > 0 and st_trend == 1 and prev_st == -1
        st_sig_dn = i > 0 and st_trend == -1 and prev_st == 1

        start_k = max(0, i - k_len + 1)
        hh = max(highs[start_k : i + 1])
        ll = min(lows[start_k : i + 1])
        rsv = ((c - ll) / (hh - ll) * 100.0) if hh > ll else 50.0
        k_val = rsv if i == 0 else (k_val * (k_rsvt - 1) + rsv) / k_rsvt
        d_val = k_val if i == 0 else (d_val * (k_kt - 1) + k_val) / k_kt
        j_val = (3.0 * d_val - 2.0 * k_val) if k_jtype == 1 else (3.0 * k_val - 2.0 * d_val)
        val_diff_kd = k_val - d_val
        k_arr[i] = k_val
        diff_arr[i] = val_diff_kd

        is_double_break = False
        if i >= ready_start:
            if i >= 2 and diff_arr[i - 1] > diff_arr[i - 2] and diff_arr[i - 1] > diff_arr[i] and diff_arr[i - 1] > 0:
                target_price = closes[i - 1]

            win_k = k_arr[i - 2 * c_bars : i + 1]
            highest_k = max(win_k)
            lowest_k = min(win_k)
            k_mid = k_arr[i - c_bars]
            k_before_mid = k_arr[i - c_bars - 1]
            is_swing_high = (k_mid == highest_k) and (k_mid > k_before_mid) and (k_val < k_mid)
            is_swing_low = (k_mid == lowest_k) and (k_mid < k_before_mid) and (k_val > k_mid)

            if is_swing_high and (not is_k_high_active or k_mid != last_k_high):
                k_high_price = closes[i - c_bars]
                last_k_high = k_mid
                is_k_high_active = True

            is_double_break = (target_price > 0 and c > target_price) and (is_k_high_active and c > k_high_price)

            if is_k_high_active and (c > k_high_price or k_val > last_k_high):
                is_k_high_active = False

            if is_swing_low and (not is_k_low_active or k_mid != last_k_low):
                k_low_price = closes[i - c_bars]
                last_k_low = k_mid
                is_k_low_active = True

            if is_k_low_active and (c < k_low_price or k_val < last_k_low):
                is_k_low_active = False

        is_us_bull = us_short[i] > us_med[i] > us_long[i]
        is_us_bear = us_short[i] < us_med[i] < us_long[i]

        w3 = _calc_wma(closes, i, wp1) or c
        w9 = _calc_wma(closes, i, wp4) or c
        w26 = _calc_wma(closes, i, wp3) or c
        w50 = _calc_wma(closes, i, wp2) or c
        ema1 = c * k1 + ema1 * (1.0 - k1)
        ema2 = c * k2 + ema2 * (1.0 - k2)
        ema_diff = ema1 - ema2
        cond_bull = w3 > w9 > w26 > w50 and ema_diff > 0 and ema_diff > prev_ema_diff and is_us_bull
        cond_bear = w3 < w9 < w26 < w50 and ema_diff < 0 and ema_diff < prev_ema_diff and is_us_bear
        dist_bull = cond_bull and st_trend == 1 and c > w9
        dist_bear = cond_bear and st_trend == -1 and c < w9
        prev_ema_diff = ema_diff

        rv_sma1 = _calc_partial_sma(closes, i, len1)
        rv_sma2 = _calc_partial_sma(closes, i, len2)
        rv_ema1 = c * rk1 + rv_ema1 * (1.0 - rk1)
        rv_ema2 = c * rk2 + rv_ema2 * (1.0 - rk2)
        mid1 = (rv_sma1 + rv_ema1) / 2.0
        mid2 = (rv_sma2 + rv_ema2) / 2.0
        s_upper, s_lower = max(rv_sma1, rv_ema1), min(rv_sma1, rv_ema1)
        l_upper, l_lower = max(rv_sma2, rv_ema2), min(rv_sma2, rv_ema2)

        is_bull_reso = (
            rv_ema1 >= rv_sma1 * (1.0 - short_tol * 0.01)
            and rv_ema2 >= rv_sma2 * (1.0 - long_tol * 0.01)
            and mid1 > mid2
            and c > s_lower
        )
        is_bear_reso = (
            rv_ema1 <= rv_sma1 * (1.0 + short_tol * 0.01)
            and rv_ema2 <= rv_sma2 * (1.0 + long_tol * 0.01)
            and mid1 < mid2
            and c < s_upper
        )
        raw_entry = sig_mode in (1, 2) and is_bull_reso
        raw_exit = sig_mode in (1, 3) and is_bear_reso
        if filter_mode == 2:
            final_entry = False
            final_exit = False
            if raw_entry and in_pos <= 0:
                final_entry = True
                in_pos = 1
            elif raw_exit and in_pos >= 0:
                final_exit = True
                in_pos = -1
        else:
            final_entry = raw_entry
            final_exit = raw_exit

        cur_day = bars[i]["date"][:10]
        w_bull = week_by_mon.get(_week_mon_key(cur_day), latest_week_bull)
        m_bull = month_bull_map.get(cur_day[:7], latest_month_bull)
        if is_bull_reso and w_bull and m_bull:
            reso_type = "dwm"
        elif is_bull_reso and w_bull:
            reso_type = "dw"
        elif is_bull_reso:
            reso_type = "d"
        elif w_bull:
            reso_type = "w"
        elif m_bull:
            reso_type = "m"
        else:
            reso_type = "none"

        entangle_w = (abs(mid1 - mid2) / max(0.01, c)) * 100.0
        if entangle_w <= entangle_pct:
            trend_code = 7
        elif mid1 > mid2 and s_lower > l_upper and c > s_upper:
            trend_code = 1
        elif mid1 > mid2 and l_lower <= c <= s_upper:
            trend_code = 2
        elif mid1 > mid2 and c < l_lower:
            trend_code = 3
        elif mid1 < mid2 and s_upper < l_lower and c < s_lower:
            trend_code = 4
        elif mid1 < mid2 and s_lower <= c <= l_upper:
            trend_code = 5
        elif mid1 < mid2 and c > l_upper:
            trend_code = 6
        else:
            trend_code = 7

        n_loss = atr_mult * ts_atr[i]
        if i == 0:
            atr_trail = c - n_loss
        elif c > atr_trail and pc > atr_trail:
            atr_trail = max(atr_trail, c - n_loss)
        elif c < atr_trail and pc < atr_trail:
            atr_trail = min(atr_trail, c + n_loss)
        else:
            atr_trail = c - n_loss if c > atr_trail else c + n_loss
        atr_trend = 1 if c >= atr_trail else -1

        if i >= n - 2:
            prev_c = bars[i].get("prevClose") or pc
            states.append({
                "close": c,
                "prevClose": prev_c,
                "stTrend": st_trend,
                "stSigUp": st_sig_up,
                "stSigDn": st_sig_dn,
                "targetPrice": target_price,
                "jVal": j_val,
                "isDoubleBreak": is_double_break,
                "isUSBull": is_us_bull,
                "isUSBear": is_us_bear,
                "condBull": cond_bull,
                "condBear": cond_bear,
                "distBull": dist_bull,
                "distBear": dist_bear,
                "isBullReso": is_bull_reso,
                "isBearReso": is_bear_reso,
                "finalEntry": final_entry,
                "finalExit": final_exit,
                "resoType": reso_type,
                "trendCode": trend_code,
                "atrTrend": atr_trend,
            })

    cur_s = states[-1]
    prev_s = states[-2] if len(states) >= 2 else cur_s
    pc_ref = cur_s["prevClose"] or prev_s["close"]

    return {
        "st_bull": cur_s["stTrend"] == 1,
        "st_flip_buy": cur_s["stSigUp"] or prev_s["stSigUp"],
        "st_bear": cur_s["stTrend"] == -1,
        "st_flip_sell": cur_s["stSigDn"] or prev_s["stSigDn"],
        "kdj_double_break": cur_s["isDoubleBreak"] or prev_s["isDoubleBreak"],
        "kdj_above_target": cur_s["targetPrice"] > 0 and cur_s["close"] > cur_s["targetPrice"],
        "kdj_below_target": cur_s["targetPrice"] > 0 and cur_s["close"] <= cur_s["targetPrice"],
        "step_up2": pc_ref > 0 and cur_s["close"] >= pc_ref * d2,
        "step_dn2": pc_ref > 0 and cur_s["close"] <= pc_ref * dm2,
        "us_bull": cur_s["isUSBull"],
        "us_bear": cur_s["isUSBear"],
        "wma_cond_bull": cur_s["condBull"],
        "wma_dist_bull": cur_s["distBull"],
        "wma_cond_bear": cur_s["condBear"],
        "wma_dist_bear": cur_s["distBear"],
        "river_bull": cur_s["isBullReso"],
        "river_buy_sig": cur_s["finalEntry"] or prev_s["finalEntry"],
        "river_dw_reso": cur_s["resoType"] in ("dw", "dwm"),
        "river_dwm_reso": cur_s["resoType"] == "dwm",
        "river_bear": cur_s["isBearReso"],
        "river_sell_sig": cur_s["finalExit"] or prev_s["finalExit"],
        "trend_1_strong_bull": cur_s["trendCode"] == 1,
        "trend_2_pullback": cur_s["trendCode"] == 2,
        "trend_3_bull_rev": cur_s["trendCode"] == 3,
        "trend_4_strong_bear": cur_s["trendCode"] == 4,
        "trend_6_bear_to_bull": cur_s["trendCode"] == 6,
        "trend_7_entangle": cur_s["trendCode"] == 7,
        "atr_bull": cur_s["atrTrend"] == 1,
        "atr_bear": cur_s["atrTrend"] == -1,
    }


def _parse_ymd_int(date_str: str) -> int:
    s = str(date_str or "")[:10]
    digits = "".join(ch for ch in s if ch.isdigit())
    if len(digits) >= 8:
        try:
            return int(digits[:8])
        except Exception:
            return 0
    return 0


def compute_best_auto_ma_flags(
    bars: list[dict[str, Any]],
    cfg_raw: dict[str, Any],
) -> tuple[dict[str, bool], dict[str, Any]]:
    """Exact port of 最佳均線 V44 (全自動單點最佳／高原代表) for smart screener."""
    cfg = {**DEFAULT_FLAGSHIP_CFG, **(cfg_raw or {})}
    total_len = len(bars)
    if total_len < 4:
        return {}, {}

    ring_size = 3000
    max_cands = 500
    sub_bars = bars[-ring_size:] if total_len > ring_size else bars
    m = len(sub_bars)

    cond_chart_mode = 1 if int(cfg.get("bestMaChartMode") or 2) == 1 else 2
    raw_tm = int(cfg.get("bestMaTradeMode") or 1)
    cond_trade_mode = raw_tm if raw_tm in (-1, 1, 2) else 1
    cond_include_open = 1 if int(cfg.get("bestMaIncludeOpen") or 0) == 1 else 0
    raw_sm = int(cfg.get("bestMaStatMode") or 750)
    cond_stat_mode = -1 if raw_sm == -1 else max(10, raw_sm)
    cond_start_date = int(cfg.get("bestMaStartDate") or 20200101)
    cond_end_date = int(cfg.get("bestMaEndDate") or 20251231)
    cond_opt_mode = 1 if int(cfg.get("bestMaOptMode") or 2) == 1 else 2

    ma_floor = max(2, int(cfg.get("bestMaFloor") or 5))
    ma_step = max(1, int(cfg.get("bestMaStep") or 5))
    ma_ceiling = min(1000, max(ma_floor, int(cfg.get("bestMaCeiling") or 240)))
    min_groups = max(1, int(cfg.get("bestMaMinGroups") or 5))
    min_trades = max(0, int(cfg.get("bestMaMinTrades") or 10))
    keep_pct = max(0.0, min(100.0, float(cfg.get("bestMaKeepPct") if cfg.get("bestMaKeepPct") is not None else 80.0)))
    win_gap = max(0.0, float(cfg.get("bestMaWinGap") if cfg.get("bestMaWinGap") is not None else 5.0))

    num_cands = min(max_cands, max(1, (ma_ceiling - ma_floor) // ma_step + 1))
    cand_ma = [ma_floor + k * ma_step for k in range(num_cands)]

    closes = [float(b["close"]) for b in sub_bars]
    pref = [0.0] * (m + 1)
    acc = 0.0
    for i, c in enumerate(closes):
        acc += c
        pref[i + 1] = acc

    if cond_stat_mode == -1:
        win_start = -1
        win_end = -1
        for b_idx, b_obj in enumerate(sub_bars):
            d_int = _parse_ymd_int(str(b_obj.get("date", "")))
            if cond_start_date <= d_int <= cond_end_date:
                if win_start < 0:
                    win_start = b_idx
                win_end = b_idx
        if win_start < 1:
            win_start = 1
    else:
        win_end = m - 1
        win_start = max(1, m - cond_stat_mode)

    if win_start < 1 or win_end <= win_start:
        return {}, {}

    cand_win_rate = [0.0] * num_cands
    cand_ret = [0.0] * num_cands
    cand_trades = [0] * num_cands
    end_c = closes[win_end]

    for k in range(num_cands):
        p = cand_ma[k]
        sim_pos = 0
        entry_px = 0.0
        equity = 1.0
        wins = 0
        losses = 0
        start_b = win_start if win_start >= p else p
        if start_b <= win_end:
            inv_p = 1.0 / p
            for b in range(start_b, win_end + 1):
                ma_now = (pref[b + 1] - pref[b + 1 - p]) * inv_p
                ma_prev = (pref[b] - pref[b - p]) * inv_p
                c_now = closes[b]
                c_prev = closes[b - 1]
                cross_up = (c_prev <= ma_prev) and (c_now > ma_now)
                cross_dn = (c_prev >= ma_prev) and (c_now < ma_now)
                if cond_trade_mode == 1:
                    if sim_pos == 0 and cross_up:
                        sim_pos = 1
                        entry_px = c_now
                    elif sim_pos == 1 and cross_dn:
                        ret_pct = ((c_now - entry_px) / entry_px * 100.0) if entry_px > 0 else 0.0
                        equity *= (1.0 + ret_pct * 0.01)
                        if ret_pct > 0:
                            wins += 1
                        else:
                            losses += 1
                        sim_pos = 0
                elif cond_trade_mode == -1:
                    if sim_pos == 0 and cross_dn:
                        sim_pos = -1
                        entry_px = c_now
                    elif sim_pos == -1 and cross_up:
                        ret_pct = ((entry_px - c_now) / entry_px * 100.0) if entry_px > 0 else 0.0
                        equity *= (1.0 + ret_pct * 0.01)
                        if ret_pct > 0:
                            wins += 1
                        else:
                            losses += 1
                        sim_pos = 0
                else:
                    if sim_pos == 0:
                        if cross_up:
                            sim_pos = 1
                            entry_px = c_now
                        elif cross_dn:
                            sim_pos = -1
                            entry_px = c_now
                    elif sim_pos == 1 and cross_dn:
                        ret_pct = ((c_now - entry_px) / entry_px * 100.0) if entry_px > 0 else 0.0
                        equity *= (1.0 + ret_pct * 0.01)
                        if ret_pct > 0:
                            wins += 1
                        else:
                            losses += 1
                        sim_pos = -1
                        entry_px = c_now
                    elif sim_pos == -1 and cross_up:
                        ret_pct = ((entry_px - c_now) / entry_px * 100.0) if entry_px > 0 else 0.0
                        equity *= (1.0 + ret_pct * 0.01)
                        if ret_pct > 0:
                            wins += 1
                        else:
                            losses += 1
                        sim_pos = 1
                        entry_px = c_now

        open_ret = 0.0
        if sim_pos == 1 and entry_px > 0:
            open_ret = (end_c - entry_px) / entry_px * 100.0
        elif sim_pos == -1 and entry_px > 0:
            open_ret = (entry_px - end_c) / entry_px * 100.0

        if cond_include_open == 1 and sim_pos != 0:
            total_ret = (equity * (1.0 + open_ret * 0.01) - 1.0) * 100.0
            eval_trades = wins + losses + 1
            eval_wins = wins + (1 if open_ret > 0 else 0)
        else:
            total_ret = (equity - 1.0) * 100.0
            eval_trades = wins + losses
            eval_wins = wins

        cand_ret[k] = total_ret
        cand_trades[k] = eval_trades
        cand_win_rate[k] = (eval_wins / eval_trades * 100.0) if eval_trades > 0 else 0.0

    best_idx = 0
    has_trade_best = False
    best_s1 = -1e18
    best_s2 = -1e18
    for k in range(num_cands):
        if cand_trades[k] > 0:
            s1 = cand_win_rate[k] if cond_opt_mode == 1 else cand_ret[k]
            s2 = cand_ret[k] if cond_opt_mode == 1 else cand_win_rate[k]
            if (not has_trade_best) or (s1 > best_s1) or (s1 == best_s1 and s2 > best_s2):
                has_trade_best = True
                best_idx = k
                best_s1 = s1
                best_s2 = s2

    best_ret = cand_ret[best_idx]
    best_win = cand_win_rate[best_idx]
    ret_thresh = best_ret - abs(best_ret) * (1.0 - keep_pct / 100.0)
    win_thresh = best_win - win_gap

    best_seg_start = -1
    best_seg_end = -1
    best_seg_len = 0
    best_seg_avg = -1e18
    in_seg = False
    seg_start = 0
    seg_end = 0
    seg_sum = 0.0
    for k in range(num_cands):
        ok_k = (cand_trades[k] >= min_trades) and (cand_ret[k] >= ret_thresh) and (cand_win_rate[k] >= win_thresh)
        if ok_k:
            if not in_seg:
                in_seg = True
                seg_start = k
                seg_sum = cand_ret[k]
            else:
                seg_sum += cand_ret[k]
            seg_end = k
        if ((not ok_k) or (k == num_cands - 1)) and in_seg:
            seg_len = seg_end - seg_start + 1
            if seg_len >= min_groups:
                avg_r = seg_sum / seg_len
                if seg_len > best_seg_len or (seg_len == best_seg_len and avg_r > best_seg_avg):
                    best_seg_start = seg_start
                    best_seg_end = seg_end
                    best_seg_len = seg_len
                    best_seg_avg = avg_r
            in_seg = False

    plateau_status = 1 if (best_seg_len >= min_groups and 0 <= best_seg_start <= best_seg_end < num_cands) else 0
    plateau_rep_idx = (best_seg_start + best_seg_end) // 2 if plateau_status == 1 else 0
    chart_idx = plateau_rep_idx if (cond_chart_mode == 2 and plateau_status == 1) else best_idx
    chart_ma = cand_ma[chart_idx]

    if m < chart_ma:
        return {}, {}

    ma_last = (pref[m] - pref[m - chart_ma]) / chart_ma
    c_last = closes[m - 1]
    above = c_last > ma_last
    below = c_last < ma_last
    cross_up = False
    cross_dn = False
    if m >= chart_ma + 1:
        ma_prev = (pref[m - 1] - pref[m - 1 - chart_ma]) / chart_ma
        c_prev = closes[m - 2]
        cross_up = (c_prev <= ma_prev) and (c_last > ma_last)
        cross_dn = (c_prev >= ma_prev) and (c_last < ma_last)
        if m >= chart_ma + 2:
            ma_prev2 = (pref[m - 2] - pref[m - 2 - chart_ma]) / chart_ma
            c_prev2 = closes[m - 3]
            cross_up = cross_up or ((c_prev2 <= ma_prev2) and (c_prev > ma_prev))
            cross_dn = cross_dn or ((c_prev2 >= ma_prev2) and (c_prev < ma_prev))

    flags = {
        "bestma_above": above,
        "bestma_below": below,
        "bestma_cross_up": cross_up,
        "bestma_cross_dn": cross_dn,
        "bestma_plateau_bull": (plateau_status == 1) and above,
    }
    meta = {
        "bestMaPeriod": chart_ma,
        "bestMaVal": round(ma_last, 4),
        "bestMaPlateau": plateau_status == 1,
    }
    return flags, meta


def compute_ma_flags(bars: list[dict[str, Any]], ma_configs: list[dict[str, Any]]) -> dict[str, bool]:
    n = len(bars)
    if n < 3:
        return {}
    closes = [b["close"] for b in bars]
    active = [m for m in (ma_configs or DEFAULT_MA_CONFIGS) if m.get("enabled")]
    calc_list = active if len(active) >= 2 else [m for m in DEFAULT_MA_CONFIGS[:3]]
    periods = sorted({max(1, int(m.get("period") or 5)) for m in calc_list})
    if len(periods) < 2:
        periods = [5, 10, 20]

    cur_vals = [_calc_sma(closes, n - 1, p) for p in periods]
    prev_vals = [_calc_sma(closes, n - 2, p) for p in periods]
    valid_cur = [v for v in cur_vals if v is not None]
    c_now = closes[-1]

    bull_align = len(valid_cur) >= 2 and c_now > valid_cur[0] and all(
        valid_cur[k] > valid_cur[k + 1] for k in range(len(valid_cur) - 1)
    )
    bear_align = len(valid_cur) >= 2 and c_now < valid_cur[0] and all(
        valid_cur[k] < valid_cur[k + 1] for k in range(len(valid_cur) - 1)
    )

    golden = False
    death = False
    if len(cur_vals) >= 2 and None not in (cur_vals[0], cur_vals[1], prev_vals[0], prev_vals[1]):
        golden = prev_vals[0] <= prev_vals[1] and cur_vals[0] > cur_vals[1]
        death = prev_vals[0] >= prev_vals[1] and cur_vals[0] < cur_vals[1]
        if n >= 4:
            p2_0 = _calc_sma(closes, n - 3, periods[0])
            p2_1 = _calc_sma(closes, n - 3, periods[1])
            if None not in (p2_0, p2_1):
                golden = golden or (p2_0 <= p2_1 and prev_vals[0] > prev_vals[1])
                death = death or (p2_0 >= p2_1 and prev_vals[0] < prev_vals[1])

    return {
        "ma_bull_align": bull_align,
        "ma_golden_cross": golden,
        "ma_bear_align": bear_align,
        "ma_death_cross": death,
    }


def _eval_single_sub_type(bars: list[dict[str, Any]], slot: dict[str, Any], sub_type: str) -> dict[str, bool]:
    lvl = str(slot.get("tfLevel") or "auto")
    src = bars
    if lvl == "1W":
        src = _aggregate_weekly(bars)
    elif lvl == "1M":
        src = _aggregate_monthly(bars)
    n = len(src)
    if n < 3:
        return {}

    closes = [b["close"] for b in src]
    highs = [b["high"] for b in src]
    lows = [b["low"] for b in src]
    opens = [b["open"] for b in src]
    vols = [float(b.get("volume") or 0.0) for b in src]

    if sub_type == "vol":
        p1 = max(1, int(slot.get("vma1Period") or 5))
        p2 = max(1, int(slot.get("vma2Period") or 10))
        vma1 = _calc_sma(vols, n - 1, p1) or 0.0
        vma2 = _calc_sma(vols, n - 1, p2) or 0.0
        v_now = vols[-1]
        return {
            "vol_expand": vma1 > 0 and vma2 > 0 and v_now > vma1 * 1.3 and v_now > vma2,
            "vol_shrink": vma1 > 0 and v_now < vma1 * 0.7,
        }

    if sub_type == "macd":
        kf = 2.0 / (max(1, int(slot.get("macdFast") or 12)) + 1)
        ks = 2.0 / (max(2, int(slot.get("macdSlow") or 26)) + 1)
        kd = 2.0 / (max(1, int(slot.get("macdSignal") or 9)) + 1)
        ef = closes[0]
        es = closes[0]
        dea = 0.0
        hist: list[tuple[float, float, float]] = []
        for c in closes:
            ef = c * kf + ef * (1.0 - kf)
            es = c * ks + es * (1.0 - ks)
            dif = ef - es
            dea = dif * kd + dea * (1.0 - kd)
            hist.append((dif, dea, (dif - dea) * 2.0))
        d0, e0, o0 = hist[-1]
        d1, e1, _ = hist[-2]
        d2, e2, _ = hist[-3]
        return {
            "macd_bull": d0 > e0 and o0 > 0,
            "macd_golden": (d1 <= e1 and d0 > e0) or (d2 <= e2 and d1 > e1),
            "macd_bear": d0 < e0 and o0 < 0,
            "macd_death": (d1 >= e1 and d0 < e0) or (d2 >= e2 and d1 < e1),
        }

    if sub_type == "rsi":
        r1 = _calc_rsi_series(closes, int(slot.get("rsi1Period") or 6))
        r2 = _calc_rsi_series(closes, int(slot.get("rsi2Period") or 12))
        v1 = r1[-1]
        v2 = r2[-1]
        return {
            "rsi_bull": v1 > 50.0 and v1 > v2,
            "rsi_oversold": v1 < 30.0,
            "rsi_overbought": v1 > 75.0,
        }

    if sub_type == "tower":
        tlen = max(1, int(slot.get("towerLen") or 3))
        tmode = int(slot.get("towerMode") or 1)
        tma_len = max(1, int(slot.get("towerMALen") or 5))
        ttr_len = max(1, int(slot.get("towerTrendMALen") or 20))

        trends: list[int] = [0] * n
        b_tops: list[float] = [0.0] * n
        b_bots: list[float] = [0.0] * n
        tmas: list[float | None] = [None] * n
        ttrs: list[float | None] = [None] * n
        out_states: list[dict[str, Any]] = []

        for i in range(n):
            c, o = closes[i], opens[i]
            if i == 0:
                tr = 1 if c >= o else -1
                bt, bb = max(o, c), min(o, c)
            else:
                pc = closes[i - 1]
                lb = min(tlen, i)
                if tmode == 1:
                    rh = max(closes[i - lb : i])
                    rl = min(closes[i - lb : i])
                elif tmode == 2:
                    rh = max(highs[i - lb : i])
                    rl = min(lows[i - lb : i])
                else:
                    rh = max(b_tops[i - lb : i])
                    rl = min(b_bots[i - lb : i])
                tr = (-1 if c < rl else 1) if trends[i - 1] == 1 else (1 if c > rh else -1)
                if c != pc:
                    bt, bb = max(c, pc), min(c, pc)
                else:
                    bt, bb = b_tops[i - 1], b_bots[i - 1]
            trends[i], b_tops[i], b_bots[i] = tr, bt, bb
            tmas[i] = _calc_sma(closes, i, tma_len)
            ttrs[i] = _calc_sma(closes, i, ttr_len)

            flip_r = i > 0 and tr == 1 and trends[i - 1] == -1
            flip_g = i > 0 and tr == -1 and trends[i - 1] == 1
            best_buy = False
            take_prof = False
            if i > 0:
                ma_n = tmas[i] if tmas[i] is not None else c
                ma_p = tmas[i - 1] if tmas[i - 1] is not None else closes[i - 1]
                tr_n = ttrs[i] if ttrs[i] is not None else c
                tr_p = ttrs[i - 1] if ttrs[i - 1] is not None else closes[i - 1]

                is_pb = ((c < ma_n) and (ma_n > tr_n) and (ma_n < ma_p)) or ((tr == -1) and (c <= ma_n) and (tr_n > tr_p))
                is_rb = not is_pb and (
                    ((tr == 1) and (c >= ma_n) and (tr_n < tr_p))
                    or ((c >= ma_n) and (ma_n < tr_n) and (ma_n > ma_p) and (tr_n > tr_p))
                    or ((c >= ma_n) and (c >= tr_n) and (ma_n < tr_n) and (ma_n > ma_p) and (tr_n < tr_p))
                )
                is_buy = not is_pb and not is_rb and (
                    ((c > ma_n) and (c > tr_n) and (ma_n > ma_p) and (tr_n > tr_p))
                    or ((c >= ma_n) and (ma_n > tr_n) and (tr_n > tr_p))
                )
                is_sell = not is_pb and not is_rb and (c < ma_n) and (c < tr_n) and (ma_n < ma_p)
                st_code = 3 if is_pb else (4 if is_rb else (1 if is_buy else (2 if is_sell else 5)))
                best_buy = (tr == 1) and (bt > b_tops[i - 1]) and (bt > ma_n) and (bt > tr_n)
                best_tp = (tr == -1) and (c < ma_n) and (ma_n < ma_p)
                best_cs = (st_code == 2) and (tr == -1) and (tr_n < tr_p)
                take_prof = best_tp or best_cs

            if i >= n - 2:
                out_states.append({
                    "trend": tr,
                    "flipRed": flip_r,
                    "flipGreen": flip_g,
                    "bestBuy": best_buy,
                    "takeProfit": take_prof,
                })
        cur_t = out_states[-1]
        prev_t = out_states[-2]
        return {
            "tower_red": cur_t["trend"] == 1,
            "tower_flip_red": cur_t["flipRed"] or prev_t["flipRed"],
            "tower_best_buy": cur_t["bestBuy"] or prev_t["bestBuy"],
            "tower_green": cur_t["trend"] == -1,
            "tower_flip_green": cur_t["flipGreen"] or prev_t["flipGreen"],
            "tower_take_profit": cur_t["takeProfit"],
        }

    if sub_type == "bbp_rsi":
        b1 = max(1, int(slot.get("bbpLen1") or 5))
        b2 = max(1, int(slot.get("bbpLen2") or 20))
        rl1 = max(1, int(slot.get("bbpRsiLen") or 5))
        r_neu = float(slot.get("bbpRsiNeutral") or 50)
        lb = max(1, int(slot.get("bbpLookback") or 20))
        r1_arr = _calc_rsi_series(closes, rl1)
        ke = 2.0 / (b2 + 1)
        ema_val = closes[0]
        bbp_pcts: list[float] = [0.0] * n
        bulls: list[float] = [0.0] * n
        p11 = p12 = p20 = p21 = False
        prev_bbp_rsi = 50.0
        for i in range(n):
            c = closes[i]
            ema_val = c if i == 0 else (c * ke + ema_val * (1.0 - ke))
            bull_p = highs[i] - ema_val
            bear_p = lows[i] - ema_val
            bulls[i] = bull_p
            bbp_pcts[i] = ((bull_p + bear_p) / ema_val * 100.0) if ema_val != 0 else 0.0
            st_i = max(0, i - lb + 1)
            max_b = max(abs(x) for x in bbp_pcts[st_i : i + 1])
            auto_s = (40.0 / max_b) if max_b != 0 else 1.0
            bbp_rsi = 50.0 + bbp_pcts[i] * auto_s
            rv = r1_arr[i]
            if i == n - 1:
                prev_bull = bulls[i - 1]
                p11 = rv > 50.0 and bbp_rsi > 50.0
                p12 = bull_p > prev_bull and rv > 50.0 and bbp_rsi > prev_bbp_rsi
                p20 = c > ema_val and bbp_rsi > 50.0 and bbp_rsi > prev_bbp_rsi and rv > r_neu
                p21 = c < ema_val and bbp_rsi < 50.0 and bbp_rsi < prev_bbp_rsi and rv < r_neu
            prev_bbp_rsi = bbp_rsi
        return {
            "bbp_sync_bull": p11,
            "bbp_common_buy": p12,
            "bbp_entry_buy": p20,
            "bbp_exit_sell": p21,
        }

    if sub_type == "rs_macd":
        kf = 2.0 / (max(1, int(slot.get("rsFastLen") or 6)) + 1)
        ks = 2.0 / (max(2, int(slot.get("rsSlowLen") or 38)) + 1)
        km = 2.0 / (max(1, int(slot.get("rsMacdLen") or 64)) + 1)
        rs_arr = _calc_rsi_series(closes, max(2, int(slot.get("rsRsiShortLen") or 5)))
        rl_arr = _calc_rsi_series(closes, max(2, int(slot.get("rsRsiLongLen") or 60)))
        peak_len = max(0, int(slot.get("rsShortPeakLen") if slot.get("rsShortPeakLen") is not None else 5))

        ef = es = macd_v = 0.0
        oscs = [0.0] * n
        for i in range(n):
            wc = (highs[i] + lows[i] + 2.0 * closes[i]) / 4.0
            if i == 0:
                ef = es = wc
            else:
                ef = wc * kf + ef * (1.0 - kf)
                es = wc * ks + es * (1.0 - ks)
            dif = ef - es
            macd_v = dif if i == 0 else (dif * km + macd_v * (1.0 - km))
            oscs[i] = dif - macd_v

        def _rs_conds(idx: int) -> set[int]:
            if idx < 2:
                return set()
            r_s, p_s, p2_s = rs_arr[idx], rs_arr[idx - 1], rs_arr[idx - 2]
            r_l, p_l, p2_l = rl_arr[idx], rl_arr[idx - 1], rl_arr[idx - 2]
            ov, po, p2o = oscs[idx], oscs[idx - 1], oscs[idx - 2]
            eq = lambda a, b: abs(a - b) <= 1e-6

            sp_high = p_s
            if peak_len > 0:
                sp_high = max(rs_arr[max(0, idx - 1 - j)] for j in range(peak_len))
            is_s_gt_pk = r_s > sp_high
            s_gt_l, s_lt_l = r_s > r_l, r_s < r_l
            s_up, s_dn, s_eq = r_s > p_s, r_s < p_s, eq(r_s, p_s)
            l_up, l_dn, l_eq = r_l > p_l, r_l < p_l, eq(r_l, p_l)
            s_gt50, s_lt50 = r_s > 50, r_s < 50
            l_gt50, l_lt50 = r_l > 50, r_l < 50
            o_pos, o_neg, o_up = ov > 0, ov < 0, ov > po

            fl: dict[int, bool] = {}
            fl[1] = s_gt_l and s_up and s_gt50 and l_up and l_gt50 and o_pos and o_up
            fl[2] = s_lt_l and s_up and s_gt50 and l_up and l_gt50 and o_neg and o_up
            fl[3] = s_gt_l and s_up and s_gt50 and l_up and l_gt50 and o_neg and o_up
            fl[5] = s_gt_l and s_dn and s_gt50 and l_dn and l_gt50 and o_pos and not o_up
            fl[6] = s_lt_l and s_dn and s_lt50 and l_dn and l_gt50 and o_pos and not o_up
            fl[9] = s_lt_l and s_dn and s_lt50 and l_dn and l_gt50 and o_neg and not o_up
            fl[12] = s_lt_l and s_dn and s_lt50 and l_dn and l_lt50 and o_neg and not o_up
            fl[14] = s_lt_l and s_dn and p_s > 50 and s_lt50 and l_dn and l_lt50 and o_neg and o_up
            fl[15] = s_lt_l and s_dn and p_s > 50 and s_lt50 and l_dn and l_gt50 and o_neg and o_up
            fl[16] = s_gt_l and s_up and p_s < 50 and s_gt50 and is_s_gt_pk and l_up and l_lt50 and o_neg and o_up
            fl[17] = s_lt_l and s_up and s_lt50 and l_up and l_lt50 and o_neg and not o_up
            fl[18] = s_lt_l and s_dn and s_gt50 and l_dn and l_gt50 and o_pos and not o_up
            fl[20] = s_lt_l and s_up and s_lt50 and l_up and l_gt50 and o_neg and o_up
            fl[21] = s_lt_l and s_dn and s_gt50 and l_dn and l_gt50 and o_neg and o_up
            fl[23] = s_lt_l and s_dn and s_gt50 and l_dn and l_gt50 and o_neg and not o_up
            fl[24] = s_gt_l and s_up and s_gt50 and l_up and l_gt50 and o_pos and not o_up
            fl[25] = s_lt_l and s_up and s_gt50 and l_up and l_gt50 and o_pos and o_up
            fl[27] = s_gt_l and s_dn and p_s > 50 and s_lt50 and l_dn and l_lt50 and o_neg and o_up
            fl[29] = s_lt_l and s_dn and s_lt50 and l_dn and l_lt50 and o_pos and not o_up
            fl[30] = s_lt_l and s_dn and s_lt50 and l_dn and l_gt50 and o_neg and o_up
            fl[32] = s_gt_l and s_up and s_gt50 and is_s_gt_pk and l_up and l_lt50 and o_neg and o_up
            fl[34] = s_gt_l and s_up and s_gt50 and l_up and l_lt50 and o_pos and o_up
            fl[37] = s_gt_l and s_up and s_lt50 and l_up and l_lt50 and o_neg and o_up
            fl[38] = (p_s > r_l and s_lt_l) and s_dn and s_lt50 and l_dn and l_gt50 and o_pos and o_up
            fl[39] = s_lt_l and (s_up or s_eq) and s_gt50 and (l_up or l_eq) and l_gt50 and o_pos and o_up
            fl[40] = s_gt_l and s_eq and p_s > p2_s and s_gt50 and l_eq and l_gt50 and o_pos and o_up
            fl[44] = s_gt_l and s_up and s_lt50 and l_up and l_lt50 and o_pos and o_up
            fl[45] = s_gt_l and s_dn and s_lt50 and l_dn and l_lt50 and o_pos and o_up
            fl[46] = s_lt_l and s_dn and s_lt50 and l_dn and l_lt50 and o_pos and o_up
            fl[47] = s_gt_l and s_dn and s_lt50 and l_dn and l_lt50 and o_pos and not o_up
            fl[49] = s_gt_l and s_dn and s_gt50 and l_dn and l_lt50 and o_pos and not o_up
            fl[51] = s_gt_l and s_up and p_s < r_l and l_up and l_lt50 and o_pos and not o_up
            fl[53] = s_gt_l and s_dn and s_lt50 and l_dn and l_lt50 and o_neg and o_up
            fl[54] = (s_dn or s_eq) and p_s < p2_s and s_gt50 and l_lt50 and l_dn and o_pos and o_up
            fl[55] = s_eq and s_lt50 and l_lt50 and l_eq and o_pos and o_up
            fl[57] = s_lt_l and s_eq and s_lt50 and l_lt50 and l_eq and o_neg and not o_up
            fl[58] = s_eq and s_gt50 and l_lt50 and l_eq and o_pos and o_up
            fl[59] = s_gt_l and s_dn and s_gt50 and l_dn and l_gt50 and o_neg and not o_up
            fl[63] = s_lt50 and l_gt50 and s_lt_l and s_eq and l_eq and o_neg and o_up
            fl[65] = p_s < 50 and p_s < r_l and s_gt50 and s_gt_l and l_gt50 and l_up and s_up and o_pos and not o_up
            fl[68] = s_gt_l and s_gt50 and l_gt50 and s_eq and l_eq and o_pos and o_up
            fl[71] = s_gt_l and s_gt50 and l_gt50 and s_eq and l_eq and o_neg and not o_up
            fl[73] = s_lt_l and s_lt50 and l_lt50 and s_up and l_up and o_pos and po < 0 and o_up and po < p2o
            fl[74] = s_lt_l and s_lt50 and l_lt50 and s_up and l_up and o_pos and o_up and po < p2o
            has_prev = any(fl.values())
            fl[60] = s_gt_l and s_gt50 and l_lt50 and s_up and l_up and o_neg and o_up and not has_prev
            fl[64] = s_gt_l and s_gt50 and l_gt50 and s_up and l_up and o_pos and not o_up and not has_prev and not fl[60]
            return {k for k, v in fl.items() if v}

        cur_c = _rs_conds(n - 1)
        prev_c = _rs_conds(n - 2)
        both_c = cur_c | prev_c
        return {
            "rsmacd_bull": bool(cur_c & RS_MACD_BULL_SET),
            "rsmacd_super_buy": bool(both_c & RS_MACD_SUPER_BULL),
            "rsmacd_bear": bool(cur_c & RS_MACD_BEAR_SET),
        }

    return {}


def compute_subcharts_flags(
    bars: list[dict[str, Any]], sub_slots: list[dict[str, Any]]
) -> dict[str, bool]:
    """Compute flags for all 6 subchart types using matching slot configs or defaults."""
    slots = sub_slots or DEFAULT_SUB_SLOTS
    by_type: dict[str, dict[str, Any]] = {}
    for s in slots:
        st = str(s.get("type") or "")
        if st and st not in by_type:
            by_type[st] = s
    flags: dict[str, bool] = {}
    for st in ("vol", "macd", "rsi", "tower", "bbp_rsi", "rs_macd"):
        cfg_slot = by_type.get(st, DEFAULT_SUB_SLOT)
        flags.update(_eval_single_sub_type(bars, cfg_slot, st))
    return flags


# ---------------------------------------------------------------------------
# AI Multi-Factor Recommendation Engine
# ---------------------------------------------------------------------------
def _get_active_modules(
    flagship_cfg: dict[str, Any],
    ma_configs: list[dict[str, Any]],
    sub_slots: list[dict[str, Any]],
    only_active: bool,
) -> tuple[set[str], list[str]]:
    if not only_active:
        all_mods = {"st", "kdj", "step", "us", "wma", "river", "trend", "atr", "bestma", "ma", "vol", "macd", "rsi", "tower", "bbp_rsi", "rs_macd"}
        return all_mods, ["全主圖旗艦 + 均線 + 全副圖"]

    mods: set[str] = set()
    labels: list[str] = []
    fs_on = bool(flagship_cfg.get("enableSystem", True))
    if fs_on:
        if flagship_cfg.get("enableST", True):
            mods.add("st")
            labels.append("SuperTrend")
        if flagship_cfg.get("enableKDJSwing", True):
            mods.add("kdj")
            labels.append("KDJ轉折")
        if flagship_cfg.get("enableUSMA", True):
            mods.add("us")
            labels.append("US濾波")
        if flagship_cfg.get("enableWMAReso", True):
            mods.add("wma")
            labels.append("WMA共振")
        if flagship_cfg.get("enableRiverModule", True):
            mods.add("river")
            labels.append("雙河流")
        if flagship_cfg.get("enableTrendBlock", False):
            mods.add("trend")
            labels.append("7大趨勢")
        if flagship_cfg.get("enableATR_TS", True):
            mods.add("atr")
            labels.append("ATR軌道")
        if flagship_cfg.get("enableBestAutoMA", True):
            mods.add("bestma")
            labels.append("最佳均線")
    if sum(1 for m in (ma_configs or []) if m.get("enabled")) >= 2:
        mods.add("ma")
        labels.append("主圖均線")

    sub_names = {"vol": "VOL", "macd": "MACD", "rsi": "RSI", "tower": "寶塔線", "bbp_rsi": "BBP+RSI", "rs_macd": "RS-MACD"}
    for sl in (sub_slots or []):
        if sl.get("enabled", True):
            st = str(sl.get("type") or "")
            if st in sub_names and st not in mods:
                mods.add(st)
                labels.append(sub_names[st])

    if not mods:
        return {"st", "river", "atr", "tower", "bbp_rsi"}, ["SuperTrend", "雙河流", "ATR軌道", "寶塔線", "BBP+RSI"]
    return mods, labels


def evaluate_ai_recommendation(
    flags: dict[str, bool],
    active_mods: set[str],
    sensitivity: str = "normal",
) -> dict[str, Any]:
    raw_score = 0.0
    max_weight = 0.0
    bull_tags: list[str] = []
    bear_tags: list[str] = []

    def _add(mod: str, weight: float, bull_cond: bool, bear_cond: bool, bull_lbl: str = "", bear_lbl: str = "", bonus_bull: bool = False, bonus_bear: bool = False) -> None:
        nonlocal raw_score, max_weight
        if mod not in active_mods:
            return
        max_weight += weight
        if bull_cond:
            raw_score += weight * (1.25 if bonus_bull else 1.0)
            if bull_lbl:
                bull_tags.append(bull_lbl)
        elif bear_cond:
            raw_score -= weight * (1.25 if bonus_bear else 1.0)
            if bear_lbl:
                bear_tags.append(bear_lbl)

    _add("st", 16.0, flags.get("st_bull", False), flags.get("st_bear", False), "ST剛翻多" if flags.get("st_flip_buy") else "ST多頭", "ST剛翻空" if flags.get("st_flip_sell") else "ST空頭", flags.get("st_flip_buy", False), flags.get("st_flip_sell", False))
    _add("kdj", 12.0, flags.get("kdj_double_break", False) or flags.get("kdj_above_target", False), flags.get("kdj_below_target", False), "KDJ雙重突破" if flags.get("kdj_double_break") else "站上KDJ目標", "破KDJ目標", flags.get("kdj_double_break", False), False)
    _add("us", 10.0, flags.get("us_bull", False), flags.get("us_bear", False), "US均線多排", "US均線空排")
    _add("wma", 12.0, flags.get("wma_dist_bull", False) or flags.get("wma_cond_bull", False), flags.get("wma_dist_bear", False) or flags.get("wma_cond_bear", False), "WMA極強多" if flags.get("wma_dist_bull") else "WMA多方共振", "WMA極強空" if flags.get("wma_dist_bear") else "WMA空方共振", flags.get("wma_dist_bull", False), flags.get("wma_dist_bear", False))
    _add("river", 18.0, flags.get("river_bull", False) or flags.get("river_buy_sig", False), flags.get("river_bear", False) or flags.get("river_sell_sig", False), "河流日週月共振" if flags.get("river_dwm_reso") else ("河流日週共振" if flags.get("river_dw_reso") else "雙河流多頭"), "雙河流賣訊" if flags.get("river_sell_sig") else "雙河流空頭", flags.get("river_dw_reso", False) or flags.get("river_buy_sig", False), flags.get("river_sell_sig", False))
    _add("trend", 10.0, flags.get("trend_1_strong_bull", False) or flags.get("trend_6_bear_to_bull", False), flags.get("trend_4_strong_bear", False) or flags.get("trend_3_bull_rev", False), "強多區塊" if flags.get("trend_1_strong_bull") else "空轉多區塊", "強空區塊" if flags.get("trend_4_strong_bear") else "多反轉區塊")
    _add("atr", 12.0, flags.get("atr_bull", False), flags.get("atr_bear", False), "ATR軌道多方", "ATR軌道空方")
    _add(
        "bestma", 14.0,
        flags.get("bestma_above", False) or flags.get("bestma_cross_up", False),
        flags.get("bestma_below", False) or flags.get("bestma_cross_dn", False),
        "剛上穿最佳MA" if flags.get("bestma_cross_up") else ("高原最佳MA↑" if flags.get("bestma_plateau_bull") else "站上最佳MA↑"),
        "剛跌破最佳MA" if flags.get("bestma_cross_dn") else "破最佳MA",
        flags.get("bestma_cross_up", False) or flags.get("bestma_plateau_bull", False),
        flags.get("bestma_cross_dn", False),
    )
    _add("ma", 10.0, flags.get("ma_bull_align", False) or flags.get("ma_golden_cross", False), flags.get("ma_bear_align", False) or flags.get("ma_death_cross", False), "均線金叉" if flags.get("ma_golden_cross") else "均線多排", "均線死叉" if flags.get("ma_death_cross") else "均線空排", flags.get("ma_golden_cross", False), flags.get("ma_death_cross", False))
    _add("vol", 6.0, flags.get("vol_expand", False) and (flags.get("st_bull") or flags.get("river_bull")), flags.get("vol_expand", False) and (flags.get("st_bear") or flags.get("river_bear")), "放量攻擊", "放量下殺")
    _add("macd", 12.0, flags.get("macd_bull", False) or flags.get("macd_golden", False), flags.get("macd_bear", False) or flags.get("macd_death", False), "MACD金叉" if flags.get("macd_golden") else "MACD多方", "MACD死叉" if flags.get("macd_death") else "MACD空方", flags.get("macd_golden", False), flags.get("macd_death", False))
    if "rsi" in active_mods:
        max_weight += 8.0
        if flags.get("rsi_overbought"):
            raw_score -= 3.0
            bear_tags.append("RSI>75過熱")
        elif flags.get("rsi_oversold"):
            raw_score += 3.0
            bull_tags.append("RSI<30超賣")
        elif flags.get("rsi_bull"):
            raw_score += 8.0
            bull_tags.append("RSI偏多")
        else:
            raw_score -= 6.0
    _add("tower", 16.0, flags.get("tower_best_buy", False) or flags.get("tower_red", False), flags.get("tower_take_profit", False) or flags.get("tower_green", False), "寶塔★最佳買點" if flags.get("tower_best_buy") else ("寶塔翻紅" if flags.get("tower_flip_red") else "寶塔紅磚"), "寶塔停利清倉" if flags.get("tower_take_profit") else ("寶塔翻綠" if flags.get("tower_flip_green") else "寶塔綠磚"), flags.get("tower_best_buy", False) or flags.get("tower_flip_red", False), flags.get("tower_take_profit", False) or flags.get("tower_flip_green", False))
    _add("bbp_rsi", 14.0, flags.get("bbp_entry_buy", False) or flags.get("bbp_common_buy", False) or flags.get("bbp_sync_bull", False), flags.get("bbp_exit_sell", False), "BBP多頭進場" if flags.get("bbp_entry_buy") else "BBP多頭共振", "BBP空頭進場", flags.get("bbp_entry_buy", False), flags.get("bbp_exit_sell", False))
    _add("rs_macd", 14.0, flags.get("rsmacd_super_buy", False) or flags.get("rsmacd_bull", False), flags.get("rsmacd_bear", False), "RS-MACD強突破" if flags.get("rsmacd_super_buy") else "RS-MACD多方", "RS-MACD空方", flags.get("rsmacd_super_buy", False), False)

    score = int(round(max(-100.0, min(100.0, (raw_score / max(1.0, max_weight)) * 100.0))))
    thresholds = {
        "strict": (42, 65),
        "normal": (26, 52),
        "loose": (16, 38),
    }.get(sensitivity, (26, 52))
    buy_th, strong_th = thresholds

    if score >= strong_th:
        action, label = "strong_buy", "強力買進"
    elif score >= buy_th:
        action, label = "buy", "建議買進"
    elif score <= -strong_th:
        action, label = "strong_sell", "強力賣出"
    elif score <= -buy_th:
        action, label = "sell", "建議賣出"
    else:
        action, label = "neutral", "中性觀望"

    if score > 0 and bull_tags:
        summary = f"多方共振 {len(bull_tags)} 項（{'、'.join(bull_tags[:4])}）"
        if bear_tags:
            summary += f"；留意 {bear_tags[0]}"
    elif score < 0 and bear_tags:
        summary = f"空方訊號 {len(bear_tags)} 項（{'、'.join(bear_tags[:4])}）"
        if bull_tags:
            summary += f"；僅見 {bull_tags[0]}"
    else:
        summary = "多空訊號分歧或處於盤整區間"

    return {
        "aiScore": score,
        "aiAction": action,
        "aiLabel": label,
        "aiSummary": summary,
        "bullTags": bull_tags[:6],
        "bearTags": bear_tags[:6],
    }


def _resolve_pool_symbols(
    pool: str,
    custom_symbols: list[dict[str, Any]],
    cache_dir: Path,
    data_dir: Path,
) -> list[dict[str, str]]:
    dir_map = _load_directory_map()
    if pool in ("xq_current", "watchlist") and custom_symbols:
        out: list[dict[str, str]] = []
        seen: set[str] = set()
        for s in custom_symbols:
            if isinstance(s, str):
                c = s.strip()
                s_obj: dict[str, Any] = {"code": c}
            elif isinstance(s, dict):
                c = str(s.get("code") or "").strip()
                s_obj = s
            else:
                continue
            if not c or c in seen:
                continue
            seen.add(c)
            d_info = dir_map.get(c, {})
            out.append({
                "code": c,
                "name": str(s_obj.get("name") or d_info.get("name") or c),
                "market": str(s_obj.get("market") or d_info.get("market") or "tse"),
            })
        return out[:80]

    if pool == "global_all":
        out = []
        for cat_id, cat_obj in GLOBAL_MARKET_CATEGORIES.items():
            for it in cat_obj.get("items", []):
                out.append({"code": it["code"], "name": it["name"], "market": "global"})
        return out

    if pool == "hot_tw":
        return _fetch_hot_tw_symbols(limit=60)

    # cached_all (default fallback or explicit)
    out = []
    seen = set()
    for folder in (cache_dir, data_dir):
        if not folder.exists():
            continue
        for fp in sorted(folder.glob("*.json"), key=lambda p: p.stat().st_mtime, reverse=True):
            stem = fp.stem
            if stem in ("stocks_index", "market_directory", "mops_cache", "tunnel_url", "user_settings") or stem.startswith("intraday_"):
                continue
            code = "FITXN*1" if stem == "FITXN_1" else stem
            d_info = dir_map.get(code, {})
            name = d_info.get("name", "")
            mkt = d_info.get("market", "")
            if not d_info:
                try:
                    meta = json.loads(fp.read_text(encoding="utf-8")).get("meta", {})
                    if meta.get("code"):
                        code = str(meta["code"]).strip()
                    d_info = dir_map.get(code, {})
                    name = d_info.get("name") or str(meta.get("name") or code)
                    mkt = d_info.get("market") or str(meta.get("market") or ("fut" if "*" in code else ("global" if is_global_symbol(code) else "tse")))
                except Exception:
                    name = name or code
                    mkt = mkt or "tse"
            if code in seen:
                continue
            seen.add(code)
            out.append({"code": code, "name": name, "market": mkt})
            if len(out) >= 80:
                return out
    return out


def run_smart_screener(
    req_body: dict[str, Any],
    live_quotes: dict[str, dict[str, Any]],
    cache_dir: Path,
    data_dir: Path,
    taifex_intraday_fetcher: Any = None,
    intraday_ticks_getter: Any = None,
    mis_batch_fetcher: Any = None,
    dde_quotes: dict[str, dict[str, Any]] | None = None,
) -> dict[str, Any]:
    t0 = time.perf_counter()
    mode = str(req_body.get("mode") or "ai_buy")
    realtime_dir = str(req_body.get("realtimeDir") or "buy")
    pool = str(req_body.get("pool") or "xq_current")
    req_tf = str(req_body.get("timeframe") or "1D").strip()
    main_tf = str(req_body.get("mainTimeframe") or "1D").strip()
    effective_tf = main_tf if req_tf == "follow" else req_tf
    if effective_tf not in _SUPPORTED_TFS:
        effective_tf = "1D"
    is_minute_tf = effective_tf.endswith("m")
    interval_min = int(effective_tf[:-1]) if is_minute_tf and effective_tf[:-1].isdigit() else 0

    conditions = [str(c) for c in (req_body.get("conditions") or []) if c in SCREENER_CONDITION_LABELS]
    match_logic = "OR" if str(req_body.get("matchLogic") or "AND").upper() == "OR" else "AND"
    ai_only_active = bool(req_body.get("aiOnlyActiveModules", True))
    apply_custom_with_ai = bool(req_body.get("applyCustomWithAi", False))
    sensitivity = str(req_body.get("aiSensitivity") or "normal")

    flagship_cfg = req_body.get("flagshipCfg") or DEFAULT_FLAGSHIP_CFG
    ma_configs = req_body.get("maConfigs") or DEFAULT_MA_CONFIGS
    sub_slots = req_body.get("subSlots") or DEFAULT_SUB_SLOTS
    custom_symbols = req_body.get("symbols") or []

    targets = _resolve_pool_symbols(pool, custom_symbols, cache_dir, data_dir)
    active_mods, active_mod_labels = _get_active_modules(flagship_cfg, ma_configs, sub_slots, ai_only_active)

    # 補齊所有待掃描台股/指數的官方即時 MIS 報價（優先度：XQ DDE > 官方 MIS 即時 > OpenAPI 盤後快照），
    # 避免非 DDE 訂閱股在盤中套用到前一交易日收盤價
    effective_quotes: dict[str, Any] = dict(live_quotes or {})
    if callable(mis_batch_fetcher) and targets:
        try:
            mis_pairs = [
                (t["code"], t["market"])
                for t in targets
                if t["market"] not in ("global", "fut") and not is_global_symbol(t["code"], t["market"])
            ]
            if mis_pairs:
                mis_live = mis_batch_fetcher(mis_pairs) or {}
                if mis_live:
                    effective_quotes.update(mis_live)
        except Exception:  # noqa: BLE001
            pass
    if dde_quotes:
        effective_quotes.update(dde_quotes)

    bars_by_code: dict[str, list[dict[str, Any]]] = {}

    def _load_one(sym: dict[str, str]) -> tuple[str, list[dict[str, Any]]]:
        c = sym["code"]
        m = sym["market"]
        lq = effective_quotes.get(c)
        if is_minute_tf:
            ticks = intraday_ticks_getter(c) if callable(intraday_ticks_getter) else None
            return c, load_symbol_minute_bars(
                c, m, interval_min, data_dir, lq, ticks, taifex_intraday_fetcher
            )
        daily = load_symbol_daily_bars(c, m, cache_dir, data_dir, lq)
        if effective_tf == "1W":
            return c, _aggregate_weekly(daily)
        if effective_tf == "1M":
            return c, _aggregate_monthly(daily)
        return c, daily

    with concurrent.futures.ThreadPoolExecutor(max_workers=12) as ex:
        for c, b_list in ex.map(_load_one, targets):
            if len(b_list) >= 3:
                bars_by_code[c] = b_list

    need_bestma = ("bestma" in active_mods) or any(c.startswith("bestma_") for c in conditions)
    matched_items: list[dict[str, Any]] = []
    for sym in targets:
        code = sym["code"]
        bars = bars_by_code.get(code)
        if not bars:
            continue

        short_bars = bars[-280:] if len(bars) > 280 else bars
        flags: dict[str, bool] = {}
        flags.update(compute_flagship_flags(short_bars, flagship_cfg))
        if need_bestma:
            bma_flags, _bma_meta = compute_best_auto_ma_flags(bars, flagship_cfg)
            flags.update(bma_flags)
        flags.update(compute_ma_flags(short_bars, ma_configs))
        flags.update(compute_subcharts_flags(short_bars, sub_slots))

        cond_matched = [SCREENER_CONDITION_LABELS[c] for c in conditions if flags.get(c, False)]
        if conditions:
            cond_ok = (len(cond_matched) >= 1) if match_logic == "OR" else (len(cond_matched) == len(conditions))
        else:
            cond_ok = True

        ai = evaluate_ai_recommendation(flags, active_mods, sensitivity=sensitivity)
        if mode == "ai_buy":
            if ai["aiAction"] not in ("strong_buy", "buy"):
                continue
            if apply_custom_with_ai and conditions and not cond_ok:
                continue
        elif mode == "ai_sell":
            if ai["aiAction"] not in ("strong_sell", "sell"):
                continue
            if apply_custom_with_ai and conditions and not cond_ok:
                continue
        elif mode == "realtime_ai":
            if realtime_dir == "sell":
                if ai["aiAction"] not in ("strong_sell", "sell"):
                    continue
            elif realtime_dir == "both":
                if ai["aiAction"] not in ("strong_buy", "buy", "strong_sell", "sell"):
                    continue
            else:
                if ai["aiAction"] not in ("strong_buy", "buy"):
                    continue
            if apply_custom_with_ai and conditions and not cond_ok:
                continue
        else:
            if conditions and not cond_ok:
                continue

        last = bars[-1]
        lq = effective_quotes.get(code) or {}
        price = float(last["close"])
        prev_c = 0.0
        if is_minute_tf:
            if lq.get("prevClose") and float(lq["prevClose"]) > 0:
                prev_c = float(lq["prevClose"])
            else:
                last_day = str(last["date"])[:10]
                for b_prev in reversed(bars[:-1]):
                    if str(b_prev["date"])[:10] != last_day:
                        prev_c = float(b_prev["close"])
                        break
        if prev_c <= 0:
            prev_c = float(last.get("prevClose") or (bars[-2]["close"] if len(bars) >= 2 else price))
        chg = price - prev_c
        pct = (chg / prev_c * 100.0) if prev_c > 0 else 0.0

        matched_items.append({
            "code": code,
            "name": sym["name"],
            "market": sym["market"],
            "price": price,
            "prevClose": prev_c,
            "change": round(chg, 4 if abs(price) < 20 else 2),
            "changePct": round(pct, 2),
            "volume": int(round(last.get("volume") or 0)),
            "lastDate": last["date"],
            "timeframe": effective_tf,
            "aiScore": ai["aiScore"],
            "aiAction": ai["aiAction"],
            "aiLabel": ai["aiLabel"],
            "aiSummary": ai["aiSummary"],
            "bullTags": ai["bullTags"],
            "bearTags": ai["bearTags"],
            "matchedConditions": cond_matched,
            "matchedCount": len(cond_matched),
        })

    if mode == "ai_sell" or (mode == "realtime_ai" and realtime_dir == "sell"):
        matched_items.sort(key=lambda x: (x["aiScore"], -x["matchedCount"], -x["volume"]))
    elif mode == "realtime_ai" and realtime_dir == "both":
        matched_items.sort(key=lambda x: (-abs(x["aiScore"]), -x["aiScore"], -x["volume"]))
    elif mode == "custom":
        matched_items.sort(key=lambda x: (-x["matchedCount"], -x["aiScore"], -x["volume"]))
    else:
        matched_items.sort(key=lambda x: (-x["aiScore"], -x["matchedCount"], -x["volume"]))

    elapsed_ms = round((time.perf_counter() - t0) * 1000.0, 1)
    now_tw = dt.datetime.now(dt.timezone(dt.timedelta(hours=8))).strftime("%H:%M:%S")
    return {
        "ok": True,
        "mode": mode,
        "realtimeDir": realtime_dir,
        "pool": pool,
        "requestedTimeframe": req_tf,
        "timeframe": effective_tf,
        "timeframeLabel": _TF_LABELS.get(effective_tf, effective_tf),
        "updatedAt": now_tw,
        "scannedCount": len(bars_by_code),
        "matchedCount": len(matched_items),
        "elapsedMs": elapsed_ms,
        "activeModulesSummary": active_mod_labels,
        "items": matched_items,
    }
