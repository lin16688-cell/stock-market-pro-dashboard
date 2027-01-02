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
import sys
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
_TF_ORDER = ["1m", "3m", "5m", "10m", "15m", "30m", "60m", "1D", "1W", "1M"]


def _eligible_mtf_protect_tfs(base_tf: str) -> list[str]:
    """Return eligible higher timeframes for 長線保護短線 confirmation.
    - Minute TF: minute TFs >= 2 levels higher + 1D / 1W / 1M
    - 1D: 1W / 1M
    - 1W: 1M
    - 1M: []
    """
    if base_tf not in _TF_ORDER:
        return []
    idx = _TF_ORDER.index(base_tf)
    if base_tf.endswith("m"):
        mins = [t for i, t in enumerate(_TF_ORDER) if t.endswith("m") and i >= idx + 2]
        return mins + ["1D", "1W", "1M"]
    if base_tf == "1D":
        return ["1W", "1M"]
    if base_tf == "1W":
        return ["1M"]
    return []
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
    "enableStrikeZone": False,
    "szLookback": 60, "szHtfMode": "current", "szDirection": "both",
    "szWickRatio": 0.45, "szReclaimBars": 3, "szRequireVol": False,
    "szVolMult": 1.2, "szMinRR": 2.0, "szBandAtrMult": 0.35,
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
    "rsRsiShortLen": 5, "rsRsiLongLen": 60, "rsRsiLongMaLen": 10, "rsShortPeakLen": 5,
    "ecLength": 20, "ecMaLength": 20,
    "ecKcMultLow": 2.0, "ecKcMultMid": 1.5, "ecKcMultHigh": 1.0,
    "ecMinSqzLevel": 1, "ecMinSqzBars": 1, "ecReleaseWindow": 8, "ecHighWinExitBars": 2,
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
    # 旗艦模組八 大刻度邊界 × 破底翻打擊區
    "sz_b1_spring": "大刻度·B1破底翻買訊",
    "sz_b2_retest": "大刻度·B2回測買點",
    "sz_long_zone": "大刻度·多方打擊區生效",
    "sz_near_lower": "大刻度·靠下緣支撐區(≤25%)",
    "sz_price_ge_upper": "大刻度·股價≥上邊界",
    "sz_upper_gt_prev": "大刻度·上邊界>前上邊界高點",
    "sz_price_mid_to_upper": "大刻度·股價位於中軸～上邊界",
    "sz_s1_upthrust": "大刻度·S1假突破賣訊",
    "sz_s2_retest": "大刻度·S2反彈空點",
    "sz_short_zone": "大刻度·空方打擊區生效",
    "sz_near_upper": "大刻度·靠上緣壓力區(≥75%)",
    "sz_price_le_lower": "大刻度·股價≤下邊界",
    "sz_lower_lt_prev": "大刻度·下邊界<前下邊界低點",
    "sz_price_mid_to_lower": "大刻度·股價位於下邊界～中軸",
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
    "bbp_bull_trend": "BBP多方趨勢",
    "bbp_bull_trend_strong": "BBP多頭趨勢",
    "bbp_cond1_bull": "BBP多(轉強)",
    "bbp_exit_sell": "BBP空頭進場",
    "bbp_cond2_bear": "BBP空(轉弱)",
    # 副圖 RS-MACD
    "rsmacd_rsi_long_above_ma": "RS-MACD長RSI站上均線",
    "rsmacd_rebound": "RS-MACD反彈(▲白)",
    "rsmacd_launch": "RS-MACD發動點(■藍)",
    "rsmacd_rally": "RS-MACD起漲(■黃)",
    "rsmacd_pullback_rally": "RS-MACD回檔起漲(■粉紅)",
    "rsmacd_strong_bull": "RS-MACD強多頭(■紅)",
    "rsmacd_bull": "RS-MACD多頭動能",
    "rsmacd_super_buy": "RS-MACD強力突破",
    "rsmacd_bear": "RS-MACD空頭動能",
    # 副圖 EXCEED CHARGE 充能爆發指標
    "ec_high_win_buy": "充能爆發·高勝率買點",
    "ec_high_ret_entry": "充能爆發·高報酬進場",
    "ec_sqz_release": "充能爆發·擠壓釋放",
    "ec_sqz_high": "充能爆發·極壓蓄勢",
    "ec_sqz_any": "充能爆發·擠壓蓄勢中",
    "ec_strong_bull_mom": "充能爆發·強多動能",
    "ec_mom_up": "充能爆發·動能大於前一值",
    "ec_mom_gt0": "充能爆發·動能>0",
    "ec_mom_ma_up": "充能爆發·動能均大於前一值",
    "ec_mom_ma_gt0": "充能爆發·動能均>0",
    "ec_high_win_sell": "充能爆發·高勝率賣點",
    "ec_high_ret_exit": "充能爆發·高報酬出場",
    # 副圖 KD/超級趨勢過濾
    "kdst_buy_signal": "KD超趨·建議買",
    "kdst_state_buy": "KD超趨·狀態1買進",
    "kdst_state_pullback_bull": "KD超趨·狀態2多回檔",
    "kdst_state_rebound": "KD超趨·狀態3反彈",
    "kdst_state_buy_or_rebound": "KD超趨·狀態4買進(多買進/盤反彈)",
    "kdst_state4_first_k_gt_d": "KD超趨·狀態4首日成立且K>D",
    "kdst_state5_buy_rebound_oversold": "KD超趨·狀態5買進(多買進/盤反彈/空跌深反彈)",
    "kdst_state6_first_k_gt_d": "KD超趨·狀態6買進首日成立且K>D",
    "kdst_trend_bull": "KD超趨·趨勢=多",
    "kdst_k_gt_d": "KD超趨·K>D",
    "kdst_kdavg_gt48_up_diff_pos": "KD超趨·KD均>48且上揚且K-D>0",
    "kdst_state_oversold_rebound": "KD超趨·趨勢=反彈(空/跌深反彈)",
    "kdst_sell_signal": "KD超趨·建議賣",
    "kdst_state_bear": "KD超趨·狀態6空",
    "kdst_trend_bear": "KD超趨·趨勢空",
    # 防追高過熱濾網（位階與漲幅風控）
    "anti_chase_combo": "防追高·綜合濾網(3日≤10%且乖離≤12%且無爆量長紅)",
    "anti_chase_prev3_le10": "防追高·前3日漲幅≤10%",
    "anti_chase_ma20_le12": "防追高·20MA乖離≤12%",
    "anti_chase_no_climax_vol": "防追高·排除高檔爆量長紅",
}

_BEAR_SCREENER_CONDITIONS: set[str] = {
    "st_bear", "st_flip_sell", "kdj_below_target", "step_dn2", "us_bear",
    "wma_cond_bear", "wma_dist_bear", "river_bear", "river_sell_sig",
    "trend_4_strong_bear", "trend_3_bull_rev", "atr_bear",
    "bestma_below", "bestma_cross_dn", "ma_bear_align", "ma_death_cross",
    "sz_s1_upthrust", "sz_s2_retest", "sz_short_zone", "sz_near_upper",
    "sz_price_le_lower", "sz_lower_lt_prev", "sz_price_mid_to_lower",
    "macd_bear", "macd_death", "tower_green", "tower_flip_green", "tower_take_profit",
    "bbp_exit_sell", "bbp_cond2_bear", "rsmacd_bear", "ec_high_win_sell", "ec_high_ret_exit",
    "kdst_sell_signal", "kdst_state_bear", "kdst_trend_bear",
}

_NEUTRAL_SCREENER_CONDITIONS: set[str] = {
    "trend_7_entangle", "vol_expand", "vol_shrink",
    "rsi_oversold", "rsi_overbought",
    "ec_sqz_release", "ec_sqz_high", "ec_sqz_any",
    "anti_chase_combo", "anti_chase_prev3_le10", "anti_chase_ma20_le12", "anti_chase_no_climax_vol",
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
    for _vol, code, name, mkt in ranked[:180]:
        if code in seen:
            continue
        seen.add(code)
        out.append({"code": code, "name": name, "market": dir_map.get(code, {}).get("market", mkt)})

    if not out:
        # 離線備援：以 market_directory 前面與本機既有熱門股代碼為標的池
        for code, info in list(dir_map.items())[:150]:
            out.append({"code": code, "name": info.get("name", code), "market": info.get("market", "tse")})

    with _HOT_TW_LOCK:
        _HOT_TW_CACHE = (now_mono, out)
    return out[:limit]


def _extract_yahoo_splits(result: dict[str, Any], tz: dt.timezone) -> list[tuple[str, float]]:
    splits_map = (result.get("events") or {}).get("splits") or {}
    out: list[tuple[str, float]] = []
    for ev in splits_map.values():
        if not isinstance(ev, dict):
            continue
        ts = ev.get("date")
        num = ev.get("numerator")
        den = ev.get("denominator")
        try:
            factor = float(num) / float(den)
        except Exception:
            continue
        if ts is None or factor <= 0 or abs(factor - 1.0) < 1e-6:
            continue
        out.append((dt.datetime.fromtimestamp(int(ts), tz).strftime("%Y/%m/%d"), factor))
    out.sort(key=lambda x: x[0])
    return out


def _cum_split_after(splits: list[tuple[str, float]], bar_date_str: str) -> float:
    mult = 1.0
    for sp_d, factor in splits:
        if sp_d > bar_date_str:
            mult *= factor
    return mult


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
            "?range=1y&interval=1d&events=div,splits"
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
        splits = [] if (is_glob or code.upper() in {"TAIEX", "^TWII", "TPEX", "^TWOII"}) else _extract_yahoo_splits(result, tz_tw)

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
            sp_o, sp_h, sp_l, sp_c = float(o), float(h), float(l), float(c)
            sp_v = float(v or 0)
            if not is_glob and code.upper() not in {"TAIEX", "^TWII"} and sp_v <= 0 and sp_o == sp_h == sp_l == sp_c:
                continue
            d_str = dt.datetime.fromtimestamp(int(ts), tz_tw).strftime("%Y/%m/%d")
            cum_sp = _cum_split_after(splits, d_str) if splits else 1.0
            fo, fh, fl, fc = sp_o * cum_sp, sp_h * cum_sp, sp_l * cum_sp, sp_c * cum_sp
            fv = sp_v / cum_sp if cum_sp > 0 else sp_v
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
            "amount": float(b.get("amount") or 0),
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
        amt_f = float(live_quote.get("amount") or 0)
        if amt_f > 0:
            last["amount"] = amt_f
        elif code.upper() == "TAIEX" and live_quote.get("source") == "xq_dde" and v_f > 0 and float(last.get("amount") or 0) <= 0:
            # XQ DDE TSE.TW volume is turnover in 萬元 (10,000 NTD)
            last["amount"] = v_f * 10000.0
        return out

    if q_date > last["date"]:
        try:
            wd = dt.datetime.strptime(q_date, "%Y/%m/%d").weekday()
        except Exception:
            wd = 0
        if wd >= 5:
            return out

        is_glob = is_global_symbol(code, market)
        is_idx = market == "idx" or code.upper() in {"TAIEX", "TPEX", "^TWII"}
        is_fut = not is_glob and not is_idx and (market == "fut" or "*" in code or code.upper().startswith("FITX"))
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

        same_ohlc = (
            abs(o_f - last["open"]) < 1e-4
            and abs(h_f - last["high"]) < 1e-4
            and abs(l_f - last["low"]) < 1e-4
            and abs(p_f - last["close"]) < 1e-4
        )
        q_pc_f = float(live_quote.get("prevClose") or 0)
        last_pc_f = float(last.get("prevClose") or 0)
        stale_prev_close = (
            q_pc_f > 0
            and last_pc_f > 0
            and abs(q_pc_f - last_pc_f) < 1e-4
            and abs(q_pc_f - last["close"]) > 1e-4
        )
        if session_ready and not same_ohlc and not stale_prev_close and (is_glob or is_idx or v_f > 0):
            amt_new = float(live_quote.get("amount") or 0)
            if amt_new <= 0 and code.upper() == "TAIEX" and live_quote.get("source") == "xq_dde" and v_f > 0:
                amt_new = v_f * 10000.0
            out.append({
                "date": q_date,
                "open": o_f,
                "high": max(h_f, o_f, p_f),
                "low": min(l_f, o_f, p_f),
                "close": p_f,
                "volume": v_f,
                "amount": amt_new,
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
                h_ver = str((obj.get("meta") or {}).get("historyVersion") or "")
                ver_ok = is_glob or is_fut or is_idx or (h_ver in ("max_adj_v2", "max_adj_v3"))
                if kd:
                    norm_kd = _normalize_bars(kd, drop_zero_vol_flat=drop_flat)
                    if ver_ok and (str(kd[-1].get("date", "")) >= expected_date or is_glob or is_fut):
                        bars = norm_kd
                        break
                    if stale_bars is None:
                        stale_bars = norm_kd
            except Exception:  # noqa: BLE001
                continue

        if bars is None and not is_fut:
            fetched = _fetch_yahoo_1y_bars(code, market)
            if fetched:
                norm_fetched = _normalize_bars(fetched, drop_zero_vol_flat=drop_flat)
                if stale_bars and norm_fetched:
                    # 保留本機完整長年歷史（避免休市日或快取落後一天時，1年期 Yahoo 覆蓋掉 3 年以上歷史導致 V44 最佳均線統計樣本縮水）
                    last_stale_date = str(stale_bars[-1].get("date") or "")
                    newer_bars = [b for b in norm_fetched if str(b.get("date") or "") > last_stale_date]
                    if newer_bars:
                        merged_bars = list(stale_bars)
                        for nb in newer_bars:
                            nb_copy = dict(nb)
                            nb_copy["prevClose"] = float(merged_bars[-1]["close"])
                            merged_bars.append(nb_copy)
                        bars = merged_bars
                    else:
                        bars = stale_bars
                elif norm_fetched:
                    bars = norm_fetched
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
    tz_tw = dt.timezone(dt.timedelta(hours=8))
    for y_sym in candidates:
        url = (
            f"https://query1.finance.yahoo.com/v8/finance/chart/{urllib.parse.quote(y_sym)}"
            f"?range={y_range}&interval={y_int}&events=div,splits"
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
        splits = [] if (is_glob or is_idx) else _extract_yahoo_splits(res, tz_tw)
        for i, ts in enumerate(timestamps):
            o = opens[i] if i < len(opens) else None
            h = highs[i] if i < len(highs) else None
            l = lows[i] if i < len(lows) else None
            c = closes[i] if i < len(closes) else None
            v = volumes[i] if i < len(volumes) else 0
            if None in (ts, o, h, l, c) or float(c) <= 0:
                continue
            d_str = dt.datetime.fromtimestamp(int(ts), tz_tw).strftime("%Y/%m/%d")
            cum_sp = _cum_split_after(splits, d_str) if splits else 1.0
            raw_v = float(v or 0) / cum_sp if cum_sp > 0 else float(v or 0)
            fetched_rows.append({
                "ts": int(ts),
                "o": float(o) * cum_sp,
                "h": float(h) * cum_sp,
                "l": float(l) * cum_sp,
                "c": float(c) * cum_sp,
                "v": raw_v / vol_div,
            })
        if fetched_rows:
            used_sym = y_sym
            break

    # 合併既有本機分鐘歷史快取以確保暖身根數充足（不寫檔避免高併發 I/O 鎖競爭）
    merged_map: dict[int, dict[str, Any]] = {}
    safe_sym = re.sub(r"[^A-Za-z0-9._-]", "_", used_sym)
    cache_file = data_dir / "cache_on_demand" / "minute_history" / f"{safe_sym}_{y_int}_v2.json"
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
                tz_tw = dt.timezone(dt.timedelta(hours=8))
                now_tw = dt.datetime.now(tz_tw)
                tw_date = now_tw.strftime("%Y/%m/%d")
                is_future_today = (q_date == tw_date) and ((hh_i * 60 + mm_i) > (now_tw.hour * 60 + now_tw.minute + 2))
                if (not is_future_today) and _is_valid_session_minute(q_date, hh_i, mm_i, code, market):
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
            if cu in {"TAIEX", "^TWII"} and callable(taifex_intraday_fetcher):
                try:
                    spot_bars = taifex_intraday_fetcher(interval_min=m_int, spot_symbol="TXF-S") or []
                    if spot_bars:
                        by_d = {b["date"]: b for b in raw_bars}
                        for sb in spot_bars:
                            by_d[sb["date"]] = sb
                        raw_bars = [by_d[k] for k in sorted(by_d.keys())]
                except Exception:  # noqa: BLE001
                    pass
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
def compute_flagship_flags(
    bars: list[dict[str, Any]],
    cfg: dict[str, Any],
    detail_out: dict[str, Any] | None = None,
) -> dict[str, bool]:
    """Evaluate all Plot1~Plot88 flagship conditions on the latest 2 bars."""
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
                "stLine": st_final_up if st_trend == 1 else st_final_dn,
                "stSigUp": st_sig_up,
                "stSigDn": st_sig_dn,
                "targetPrice": target_price,
                "kVal": k_val,
                "dVal": d_val,
                "jVal": j_val,
                "isDoubleBreak": is_double_break,
                "usShort": us_short[i],
                "usMed": us_med[i],
                "usLong": us_long[i],
                "isUSBull": is_us_bull,
                "isUSBear": is_us_bear,
                "condBull": cond_bull,
                "condBear": cond_bear,
                "distBull": dist_bull,
                "distBear": dist_bear,
                "shortMid": mid1,
                "longMid": mid2,
                "isBullReso": is_bull_reso,
                "isBearReso": is_bear_reso,
                "finalEntry": final_entry,
                "finalExit": final_exit,
                "resoType": reso_type,
                "trendCode": trend_code,
                "atrTrail": atr_trail,
                "atrTrend": atr_trend,
            })

    cur_s = states[-1]
    prev_s = states[-2] if len(states) >= 2 else cur_s
    pc_ref = cur_s["prevClose"] or prev_s["close"]

    if detail_out is not None:
        detail_out.update({
            "stTrend": cur_s["stTrend"],
            "stLine": round(float(cur_s["stLine"]), 2),
            "stSigUp": bool(cur_s["stSigUp"] or prev_s["stSigUp"]),
            "stSigDn": bool(cur_s["stSigDn"] or prev_s["stSigDn"]),
            "kVal": round(float(cur_s["kVal"]), 1),
            "dVal": round(float(cur_s["dVal"]), 1),
            "jVal": round(float(cur_s["jVal"]), 1),
            "targetPrice": round(float(cur_s["targetPrice"]), 2),
            "isDoubleBreak": bool(cur_s["isDoubleBreak"] or prev_s["isDoubleBreak"]),
            "usShort": round(float(cur_s["usShort"]), 2),
            "usMed": round(float(cur_s["usMed"]), 2),
            "usLong": round(float(cur_s["usLong"]), 2),
            "shortMid": round(float(cur_s["shortMid"]), 2),
            "longMid": round(float(cur_s["longMid"]), 2),
            "resoType": cur_s["resoType"],
            "trendCode": cur_s["trendCode"],
            "atrTrail": round(float(cur_s["atrTrail"]), 2),
            "atrTrend": cur_s["atrTrend"],
        })

    return {
        "st_bull": cur_s["stTrend"] == 1,
        "st_flip_buy": (cur_s["stSigUp"] or prev_s["stSigUp"]) and cur_s["stTrend"] == 1,
        "st_bear": cur_s["stTrend"] == -1,
        "st_flip_sell": (cur_s["stSigDn"] or prev_s["stSigDn"]) and cur_s["stTrend"] == -1,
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
        "river_buy_sig": (cur_s["finalEntry"] or prev_s["finalEntry"]) and not cur_s["isBearReso"],
        "river_dw_reso": cur_s["resoType"] in ("dw", "dwm"),
        "river_dwm_reso": cur_s["resoType"] == "dwm",
        "river_bear": cur_s["isBearReso"],
        "river_sell_sig": (cur_s["finalExit"] or prev_s["finalExit"]) and not cur_s["isBullReso"],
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
        "bestma_cross_up": cross_up and above,
        "bestma_cross_dn": cross_dn and below,
        "bestma_plateau_bull": (plateau_status == 1) and above,
    }
    meta = {
        "bestMaPeriod": chart_ma,
        "bestMaVal": round(ma_last, 4),
        "bestMaPlateau": plateau_status == 1,
        "bestMaModeLabel": "高原代表" if (cond_chart_mode == 2 and plateau_status == 1) else "單點最佳",
        "bestMaWinRate": round(cand_win_rate[chart_idx], 1),
        "bestMaRetPct": round(cand_ret[chart_idx], 1),
        "bestMaTrades": int(cand_trades[chart_idx]),
        "bestMaPlateauLow": cand_ma[best_seg_start] if plateau_status == 1 else 0,
        "bestMaPlateauHigh": cand_ma[best_seg_end] if plateau_status == 1 else 0,
        "bestMaAbove": above,
        "bestMaDiffPct": round(((c_last - ma_last) / ma_last * 100.0) if ma_last > 0 else 0.0, 2),
        "bestMaCrossUp": cross_up,
        "bestMaCrossDn": cross_dn,
    }
    return flags, meta


def compute_strike_zone_flags(
    bars: list[dict[str, Any]],
    cfg_raw: dict[str, Any],
    timeframe: str = "1D",
) -> tuple[dict[str, bool], dict[str, Any]]:
    """Exact parity port of Flagship Module 8 (大刻度邊界 × 破底翻打擊區) for smart screener & reports."""
    n = len(bars) if bars else 0
    if n < 10:
        return {}, {}
    cfg = {**DEFAULT_FLAGSHIP_CFG, **(cfg_raw or {})}
    lookback = max(20, min(500, int(cfg.get("szLookback") or 60)))
    htf_mode = str(cfg.get("szHtfMode") or "current")
    dir_mode = str(cfg.get("szDirection") or "both")
    wick_ratio_min = max(0.20, min(0.80, float(cfg.get("szWickRatio") if cfg.get("szWickRatio") is not None else 0.45)))
    reclaim_max = max(1, min(6, int(cfg.get("szReclaimBars") or 3)))
    req_vol = bool(cfg.get("szRequireVol", False))
    vol_mult = max(0.5, min(5.0, float(cfg.get("szVolMult") if cfg.get("szVolMult") is not None else 1.2)))
    min_rr = max(0.5, min(10.0, float(cfg.get("szMinRR") if cfg.get("szMinRR") is not None else 2.0)))
    band_atr_mult = max(0.10, min(1.5, float(cfg.get("szBandAtrMult") if cfg.get("szBandAtrMult") is not None else 0.35)))

    tf = str(timeframe or "1D")
    eff_htf = htf_mode
    if htf_mode == "auto_htf":
        if tf in ("1m", "3m", "5m"):
            eff_htf = "1D"
        elif tf in ("10m", "15m", "30m", "60m"):
            eff_htf = "1D"
        elif tf == "1D":
            eff_htf = "1W"
        elif tf == "1W":
            eff_htf = "1M"
        else:
            eff_htf = "current"

    # 計算 ATR(14) 與 VMA(20)
    atr_arr = [0.0] * n
    vma_arr = [0.0] * n
    atr_sum = 0.0
    v_sum = 0.0
    for i in range(n):
        h = float(bars[i].get("high", bars[i]["close"]))
        l = float(bars[i].get("low", bars[i]["close"]))
        pc = float(bars[i - 1]["close"]) if i > 0 else float(bars[i]["close"])
        tr = max(0.0, h - l) if i == 0 else max(h - l, abs(h - pc), abs(l - pc))
        if i < 14:
            atr_sum += tr
            atr_arr[i] = atr_sum / (i + 1)
        else:
            atr_arr[i] = (atr_arr[i - 1] * 13.0 + tr) / 14.0
        v = float(bars[i].get("volume") or 0.0)
        v_sum += v
        if i >= 20:
            v_sum -= float(bars[i - 20].get("volume") or 0.0)
        vma_arr[i] = v_sum / min(i + 1, 20)

    # 大刻度上下邊界（本週期或跨大一級週期）
    upper_arr = [None] * n
    lower_arr = [None] * n
    htf_label = tf
    if eff_htf in ("1W", "1M") and not tf.endswith("m"):
        htf_bars = _aggregate_weekly(bars) if eff_htf == "1W" else _aggregate_monthly(bars)
        htf_label = eff_htf
        h_n = len(htf_bars)
        htf_bounds: list[tuple[str, float, float]] = []
        for j in range(h_n):
            ws = max(0, j - lookback + 1)
            hi = max(float(htf_bars[k]["high"]) for k in range(ws, j + 1))
            lo = min(float(htf_bars[k]["low"]) for k in range(ws, j + 1))
            key_d = str(htf_bars[j]["date"])[:10] if eff_htf == "1W" else str(htf_bars[j]["date"])[:7]
            htf_bounds.append((key_d, hi, lo))
        ptr = 0
        for i in range(n):
            d_k = str(bars[i]["date"])[:10] if eff_htf == "1W" else str(bars[i]["date"])[:7]
            while ptr + 1 < len(htf_bounds) and htf_bounds[ptr + 1][0] <= d_k:
                ptr += 1
            if htf_bounds:
                upper_arr[i] = htf_bounds[ptr][1]
                lower_arr[i] = htf_bounds[ptr][2]
    else:
        for i in range(n):
            ws = max(0, i - lookback + 1)
            upper_arr[i] = max(float(bars[k].get("high", bars[k]["close"])) for k in range(ws, i + 1))
            lower_arr[i] = min(float(bars[k].get("low", bars[k]["close"])) for k in range(ws, i + 1))

    active_long: dict[str, Any] | None = None
    active_short: dict[str, Any] | None = None
    recent_low_break: dict[str, Any] | None = None
    recent_high_break: dict[str, Any] | None = None
    sig_history: list[str] = [""] * n

    for i in range(n):
        up = upper_arr[i]
        lo = lower_arr[i]
        if up is None or lo is None or up <= lo:
            continue
        b = bars[i]
        o = float(b.get("open", b["close"]))
        h = float(b.get("high", max(o, b["close"])))
        l = float(b.get("low", min(o, b["close"])))
        c = float(b["close"])
        v = float(b.get("volume") or 0.0)
        mid = (up + lo) * 0.5
        cur_atr = max(atr_arr[i], c * 0.002)
        band_w = min((up - lo) * 0.25, cur_atr * band_atr_mult)
        lower_zone_top = lo + band_w
        upper_zone_bot = up - band_w
        rng = max(1e-9, h - l)
        lower_wick_ratio = (min(o, c) - l) / rng
        upper_wick_ratio = (h - max(o, c)) / rng
        vol_ok = (not req_vol) or (vma_arr[i] <= 0) or (v >= vma_arr[i] * vol_mult)

        sig = ""
        if active_long is not None:
            if c < active_long["sl"] or h >= active_long["tp2"] or (i - active_long["b1Idx"]) > 25:
                active_long = None
            elif (not active_long["b2Fired"]) and i > active_long["b1Idx"] and (i - active_long["b1Idx"]) <= 8:
                if l <= active_long["zoneTop"] and l > active_long["springLow"] and c > active_long["zoneBot"] and c > o:
                    active_long["b2Fired"] = True
                    sig = "B2"

        if active_short is not None:
            if c > active_short["sl"] or l <= active_short["tp2"] or (i - active_short["s1Idx"]) > 25:
                active_short = None
            elif (not active_short["s2Fired"]) and i > active_short["s1Idx"] and (i - active_short["s1Idx"]) <= 8 and not sig:
                if h >= active_short["zoneBot"] and h < active_short["upthrustHigh"] and c < active_short["zoneTop"] and c < o:
                    active_short["s2Fired"] = True
                    sig = "S2"

        if dir_mode != "short":
            pierced_low = l < lo
            if pierced_low:
                if recent_low_break is None or (i - recent_low_break["idx"]) > reclaim_max:
                    recent_low_break = {"idx": i, "low": l, "high": h, "refLower": lo, "volOk": vol_ok}
                else:
                    if l < recent_low_break["low"]:
                        recent_low_break["low"] = l
                    recent_low_break["volOk"] = recent_low_break["volOk"] or vol_ok
            single_spring = pierced_low and c > lo and lower_wick_ratio >= wick_ratio_min and vol_ok
            multi_spring = bool(
                recent_low_break
                and i > recent_low_break["idx"]
                and (i - recent_low_break["idx"]) <= reclaim_max
                and c > recent_low_break["refLower"]
                and c > o
                and c >= (recent_low_break["low"] + (recent_low_break["high"] - recent_low_break["low"]) * 0.5)
                and (vol_ok or recent_low_break["volOk"])
            )
            if (single_spring or multi_spring) and (active_long is None or (i - active_long["b1Idx"]) >= 4):
                spring_low = l if single_spring else min(l, recent_low_break["low"])
                sl = spring_low - cur_atr * 0.2
                zone_bot = lo
                zone_top = min(mid, c + cur_atr * 0.5)
                tp1 = mid
                tp2 = upper_zone_bot
                rr = (tp2 - c) / max(1e-6, c - sl)
                if rr >= min_rr:
                    active_long = {
                        "side": "long", "b1Idx": i, "springLow": spring_low, "sl": sl,
                        "zoneBot": zone_bot, "zoneTop": zone_top, "tp1": tp1, "tp2": tp2,
                        "rr": round(rr, 2), "b2Fired": False,
                    }
                    sig = "B1"
                    recent_low_break = None
            if recent_low_break and (i - recent_low_break["idx"]) > reclaim_max:
                recent_low_break = None

        if dir_mode != "long":
            pierced_high = h > up
            if pierced_high:
                if recent_high_break is None or (i - recent_high_break["idx"]) > reclaim_max:
                    recent_high_break = {"idx": i, "high": h, "low": l, "refUpper": up, "volOk": vol_ok}
                else:
                    if h > recent_high_break["high"]:
                        recent_high_break["high"] = h
                    recent_high_break["volOk"] = recent_high_break["volOk"] or vol_ok
            single_up = pierced_high and c < up and upper_wick_ratio >= wick_ratio_min and vol_ok
            multi_up = bool(
                recent_high_break
                and i > recent_high_break["idx"]
                and (i - recent_high_break["idx"]) <= reclaim_max
                and c < recent_high_break["refUpper"]
                and c < o
                and c <= (recent_high_break["high"] - (recent_high_break["high"] - recent_high_break["low"]) * 0.5)
                and (vol_ok or recent_high_break["volOk"])
            )
            if (single_up or multi_up) and (active_short is None or (i - active_short["s1Idx"]) >= 4):
                up_high = h if single_up else max(h, recent_high_break["high"])
                sl = up_high + cur_atr * 0.2
                zone_top = up
                zone_bot = max(mid, c - cur_atr * 0.5)
                tp1 = mid
                tp2 = lower_zone_top
                rr = (c - tp2) / max(1e-6, sl - c)
                if rr >= min_rr:
                    active_short = {
                        "side": "short", "s1Idx": i, "upthrustHigh": up_high, "sl": sl,
                        "zoneBot": zone_bot, "zoneTop": zone_top, "tp1": tp1, "tp2": tp2,
                        "rr": round(rr, 2), "s2Fired": False,
                    }
                    if not sig:
                        sig = "S1"
                    recent_high_break = None
            if recent_high_break and (i - recent_high_break["idx"]) > reclaim_max:
                recent_high_break = None

        sig_history[i] = sig

    last_up = upper_arr[-1]
    last_lo = lower_arr[-1]
    if last_up is None or last_lo is None or last_up <= last_lo:
        return {}, {}
    prev_up = upper_arr[-2] if n >= 2 else None
    prev_lo = lower_arr[-2] if n >= 2 else None
    last_c = float(bars[-1]["close"])
    last_mid = (last_up + last_lo) * 0.5
    pos_pct = round(((last_c - last_lo) / (last_up - last_lo)) * 100.0)
    recent_sigs = set(sig_history[-2:])
    cur_sig = sig_history[-1]
    b1_on = "B1" in recent_sigs
    b2_on = "B2" in recent_sigs
    s1_on = "S1" in recent_sigs
    s2_on = "S2" in recent_sigs
    long_zone_on = active_long is not None
    short_zone_on = active_short is not None

    flags = {
        "sz_b1_spring": b1_on,
        "sz_b2_retest": b2_on,
        "sz_long_zone": long_zone_on,
        "sz_near_lower": pos_pct <= 25,
        "sz_price_ge_upper": last_c >= last_up - 1e-9,
        "sz_upper_gt_prev": bool(prev_up is not None and last_up > prev_up + 1e-9),
        "sz_price_mid_to_upper": bool(last_mid - 1e-9 <= last_c <= last_up + 1e-9),
        "sz_s1_upthrust": s1_on,
        "sz_s2_retest": s2_on,
        "sz_short_zone": short_zone_on,
        "sz_near_upper": pos_pct >= 75,
        "sz_price_le_lower": last_c <= last_lo + 1e-9,
        "sz_lower_lt_prev": bool(prev_lo is not None and last_lo < prev_lo - 1e-9),
        "sz_price_mid_to_lower": bool(last_lo - 1e-9 <= last_c <= last_mid + 1e-9),
        "_sz_bull_score": bool(b1_on or b2_on or (long_zone_on and not short_zone_on)),
        "_sz_bear_score": bool(s1_on or s2_on or (short_zone_on and not long_zone_on)),
    }
    act = active_long if (active_long and (not active_short or active_long["b1Idx"] >= active_short["s1Idx"])) else active_short
    meta = {
        "szHtfLabel": htf_label,
        "szLookback": lookback,
        "szUpper": round(last_up, 2),
        "szMid": round(last_mid, 2),
        "szLower": round(last_lo, 2),
        "szPosPct": pos_pct,
        "szSig": cur_sig,
        "szSide": act["side"] if act else "",
        "szZoneBot": round(act["zoneBot"], 2) if act else None,
        "szZoneTop": round(act["zoneTop"], 2) if act else None,
        "szSL": round(act["sl"], 2) if act else None,
        "szTP2": round(act["tp2"], 2) if act else None,
        "szRR": act["rr"] if act else None,
    }
    return flags, meta


def compute_ma_flags(bars: list[dict[str, Any]], ma_configs: list[dict[str, Any]]) -> dict[str, bool]:
    n = len(bars)
    if n < 3:
        return {}
    closes = [b["close"] for b in bars]
    active = [m for m in (ma_configs or DEFAULT_MA_CONFIGS) if m.get("enabled")]
    calc_list = active if len(active) >= 2 else [m for m in DEFAULT_MA_CONFIGS[:3]]
    specs_map: dict[tuple[int, str], tuple[int, str]] = {}
    for m in calc_list:
        p = max(1, int(m.get("period") or 5))
        t = "EMA" if str(m.get("maType") or "MA").upper() == "EMA" else "MA"
        specs_map[(p, t)] = (p, t)
    specs = sorted(specs_map.values(), key=lambda x: (x[0], x[1]))
    if len(specs) < 2:
        specs = [(5, "MA"), (10, "MA"), (20, "MA")]

    def _ma_series_val(period: int, ma_type: str, idx: int) -> float | None:
        if idx < period - 1:
            return None
        if ma_type == "EMA":
            k = 2.0 / (period + 1.0)
            ema = float(closes[0])
            for j in range(1, idx + 1):
                ema = float(closes[j]) * k + ema * (1.0 - k)
            return ema
        return _calc_sma(closes, idx, period)

    cur_vals = [_ma_series_val(p, t, n - 1) for p, t in specs]
    prev_vals = [_ma_series_val(p, t, n - 2) for p, t in specs]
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
            p2_0 = _ma_series_val(specs[0][0], specs[0][1], n - 3)
            p2_1 = _ma_series_val(specs[1][0], specs[1][1], n - 3)
            if None not in (p2_0, p2_1):
                golden = golden or (p2_0 <= p2_1 and prev_vals[0] > prev_vals[1])
                death = death or (p2_0 >= p2_1 and prev_vals[0] < prev_vals[1])

    return {
        "ma_bull_align": bull_align,
        "ma_golden_cross": golden,
        "ma_bear_align": bear_align,
        "ma_death_cross": death,
    }


def compute_anti_chase_flags(bars: list[dict[str, Any]]) -> dict[str, bool]:
    """Evaluate anti-chasing / overheat risk-control filters on the latest bar."""
    if not bars or len(bars) < 2:
        return {
            "anti_chase_combo": False,
            "anti_chase_prev3_le10": False,
            "anti_chase_ma20_le12": False,
            "anti_chase_no_climax_vol": False,
        }
    prev3_ret, ma20_bias, _upper_sh = _calc_bar_momentum_context(bars)
    vol_r20 = _calc_vol_ratio_20(bars)
    last = bars[-1]
    c_val = float(last.get("close") or 0.0)
    prev_c = float(bars[-2].get("close") or last.get("open") or c_val)
    day_pct = ((c_val - prev_c) / prev_c * 100.0) if prev_c > 0 else 0.0

    ok_prev3 = prev3_ret <= 10.0
    ok_ma20 = ma20_bias <= 12.0
    ok_no_climax = not (day_pct >= 5.0 and vol_r20 >= 1.8)
    return {
        "anti_chase_combo": bool(ok_prev3 and ok_ma20 and ok_no_climax),
        "anti_chase_prev3_le10": bool(ok_prev3),
        "anti_chase_ma20_le12": bool(ok_ma20),
        "anti_chase_no_climax_vol": bool(ok_no_climax),
    }


def _eval_single_sub_type(
    bars: list[dict[str, Any]],
    slot: dict[str, Any],
    sub_type: str,
    detail_out: dict[str, Any] | None = None,
) -> dict[str, bool]:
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
        if detail_out is not None:
            detail_out["vol"] = {
                "p1": p1,
                "p2": p2,
                "volume": round(v_now, 2),
                "vma1": round(vma1, 2),
                "vma2": round(vma2, 2),
                "ratio": round(v_now / vma1, 2) if vma1 > 0 else 0.0,
            }
        return {
            "vol_expand": vma1 > 0 and vma2 > 0 and v_now > vma1 * 1.3 and v_now > vma2,
            "vol_shrink": vma1 > 0 and v_now < vma1 * 0.7,
        }

    if sub_type == "macd":
        p_fast = max(1, int(slot.get("macdFast") or 12))
        p_slow = max(2, int(slot.get("macdSlow") or 26))
        p_sig = max(1, int(slot.get("macdSignal") or 9))
        kf = 2.0 / (p_fast + 1)
        ks = 2.0 / (p_slow + 1)
        kd = 2.0 / (p_sig + 1)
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
        d1, e1, o1 = hist[-2]
        d2, e2, _ = hist[-3]
        if detail_out is not None:
            detail_out["macd"] = {
                "params": f"({p_fast},{p_slow},{p_sig})",
                "dif": round(d0, 2),
                "dea": round(e0, 2),
                "osc": round(o0, 2),
                "oscRising": o0 > o1,
            }
        return {
            "macd_bull": d0 > e0 and o0 > 0,
            "macd_golden": ((d1 <= e1 and d0 > e0) or (d2 <= e2 and d1 > e1)) and d0 > e0,
            "macd_bear": d0 < e0 and o0 < 0,
            "macd_death": ((d1 >= e1 and d0 < e0) or (d2 >= e2 and d1 < e1)) and d0 < e0,
        }

    if sub_type == "rsi":
        rp1 = int(slot.get("rsi1Period") or 6)
        rp2 = int(slot.get("rsi2Period") or 12)
        r1 = _calc_rsi_series(closes, rp1)
        r2 = _calc_rsi_series(closes, rp2)
        v1 = r1[-1]
        v2 = r2[-1]
        if detail_out is not None:
            detail_out["rsi"] = {
                "params": f"({rp1},{rp2})",
                "r1": round(v1, 1),
                "r2": round(v2, 1),
            }
        return {
            "rsi_bull": v1 > 50.0 and v1 > v2,
            "rsi_oversold": v1 < 30.0,
            "rsi_overbought": v1 > 75.0,
            "_rsi1_falling": bool(len(r1) >= 2 and r1[-1] < r1[-2]),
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
        last_st_code = 5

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
                last_st_code = st_code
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
        if detail_out is not None:
            st_lbl = {1: "買盤", 2: "賣盤", 3: "回檔", 4: "反彈", 5: "盤整"}.get(last_st_code, "盤整")
            detail_out["tower"] = {
                "params": f"反轉{tlen} · MA({tma_len}/{ttr_len})",
                "trend": cur_t["trend"],
                "stateLabel": st_lbl,
                "maShort": round(float(tmas[-1] if tmas[-1] is not None else closes[-1]), 2),
                "maTrend": round(float(ttrs[-1] if ttrs[-1] is not None else closes[-1]), 2),
            }
        return {
            "tower_red": cur_t["trend"] == 1,
            "tower_flip_red": (cur_t["flipRed"] or prev_t["flipRed"]) and cur_t["trend"] == 1,
            "tower_best_buy": (cur_t["bestBuy"] or prev_t["bestBuy"]) and cur_t["trend"] == 1 and (not cur_t["takeProfit"]),
            "tower_green": cur_t["trend"] == -1,
            "tower_flip_green": (cur_t["flipGreen"] or prev_t["flipGreen"]) and cur_t["trend"] == -1,
            "tower_take_profit": cur_t["takeProfit"],
        }

    if sub_type == "bbp_rsi":
        b1 = max(1, int(slot.get("bbpLen1") or 5))
        b2 = max(1, int(slot.get("bbpLen2") or 20))
        rl1 = max(1, int(slot.get("bbpRsiLen") or 5))
        rl2 = max(1, int(slot.get("bbpRsiLen2") or 20))
        r_neu = float(slot.get("bbpRsiNeutral") or 50)
        lb = max(1, int(slot.get("bbpLookback") or 20))
        r1_arr = _calc_rsi_series(closes, rl1)
        r2_arr = _calc_rsi_series(closes, rl2)
        ke = 2.0 / (b2 + 1)
        ema_val = closes[0]
        bbp_pcts: list[float] = [0.0] * n
        bulls: list[float] = [0.0] * n
        p11 = p12 = p14 = p14s = p20 = p21 = c1 = c2 = False
        prev_bbp_rsi = 50.0
        prev_r1 = 50.0
        last_bbp_rsi = 50.0
        last_rv = 50.0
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
            rv2 = r2_arr[i]
            if i == n - 1:
                prev_bull = bulls[i - 1]
                p11 = rv > 50.0 and bbp_rsi > 50.0
                p12 = bull_p > prev_bull and rv > 50.0 and bbp_rsi > prev_bbp_rsi
                p14 = rv > rv2 and bbp_rsi > 50.0
                p14s = (c > ema_val) and (rv > rv2) and (rv > 50.0) and (bbp_rsi > 50.0)
                p20 = c > ema_val and bbp_rsi > 50.0 and bbp_rsi > prev_bbp_rsi and rv > r_neu
                p21 = c < ema_val and bbp_rsi < 50.0 and bbp_rsi < prev_bbp_rsi and rv < r_neu
                c1 = ((rv > prev_r1) and (bbp_rsi > prev_bbp_rsi)) or (((rv > 50.0) or (bbp_rsi > 50.0)) and (rv > prev_r1))
                c2 = (not c1) and (((rv > prev_r1) and (bbp_rsi > prev_bbp_rsi)) or (((rv < 50.0) or (bbp_rsi < 50.0)) and (rv < prev_r1)))
                last_bbp_rsi = bbp_rsi
                last_rv = rv
            prev_bbp_rsi = bbp_rsi
            prev_r1 = rv
        if detail_out is not None:
            detail_out["bbp_rsi"] = {
                "params": f"E({b1},{b2}) R{rl1}",
                "rsi1": round(last_rv, 1),
                "scaledBbp": round(last_bbp_rsi, 1),
            }
        return {
            "bbp_sync_bull": p11,
            "bbp_common_buy": p12,
            "bbp_bull_trend": p14,
            "bbp_bull_trend_strong": p14s,
            "bbp_entry_buy": p20,
            "bbp_cond1_bull": c1,
            "bbp_exit_sell": p21,
            "bbp_cond2_bear": c2,
            "_bbp_rsi_falling": bool(n >= 2 and r1_arr[-1] < r1_arr[-2]),
        }

    if sub_type == "rs_macd":
        p_f = max(1, int(slot.get("rsFastLen") or 6))
        p_s = max(2, int(slot.get("rsSlowLen") or 38))
        p_m = max(1, int(slot.get("rsMacdLen") or 64))
        p_rs = max(2, int(slot.get("rsRsiShortLen") or 5))
        p_rl = max(2, int(slot.get("rsRsiLongLen") or 60))
        p_rl_ma = max(2, int(slot.get("rsRsiLongMaLen") or 10))
        kf = 2.0 / (p_f + 1)
        ks = 2.0 / (p_s + 1)
        km = 2.0 / (p_m + 1)
        rs_arr = _calc_rsi_series(closes, p_rs)
        rl_arr = _calc_rsi_series(closes, p_rl)
        rl_ma_val = _calc_sma(rl_arr, n - 1, p_rl_ma)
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
            r_s, p_s_v, p2_s = rs_arr[idx], rs_arr[idx - 1], rs_arr[idx - 2]
            r_l, p_l_v, p2_l = rl_arr[idx], rl_arr[idx - 1], rl_arr[idx - 2]
            ov, po, p2o = oscs[idx], oscs[idx - 1], oscs[idx - 2]
            eq = lambda a, b: abs(a - b) <= 1e-6

            sp_high = p_s_v
            if peak_len > 0:
                sp_high = max(rs_arr[max(0, idx - 1 - j)] for j in range(peak_len))
            is_s_gt_pk = r_s > sp_high
            s_gt_l, s_lt_l = r_s > r_l, r_s < r_l
            s_up, s_dn, s_eq = r_s > p_s_v, r_s < p_s_v, eq(r_s, p_s_v)
            l_up, l_dn, l_eq = r_l > p_l_v, r_l < p_l_v, eq(r_l, p_l_v)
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
            fl[14] = s_lt_l and s_dn and p_s_v > 50 and s_lt50 and l_dn and l_lt50 and o_neg and o_up
            fl[15] = s_lt_l and s_dn and p_s_v > 50 and s_lt50 and l_dn and l_gt50 and o_neg and o_up
            fl[16] = s_gt_l and s_up and p_s_v < 50 and s_gt50 and is_s_gt_pk and l_up and l_lt50 and o_neg and o_up
            fl[17] = s_lt_l and s_up and s_lt50 and l_up and l_lt50 and o_neg and not o_up
            fl[18] = s_lt_l and s_dn and s_gt50 and l_dn and l_gt50 and o_pos and not o_up
            fl[20] = s_lt_l and s_up and s_lt50 and l_up and l_gt50 and o_neg and o_up
            fl[21] = s_lt_l and s_dn and s_gt50 and l_dn and l_gt50 and o_neg and o_up
            fl[23] = s_lt_l and s_dn and s_gt50 and l_dn and l_gt50 and o_neg and not o_up
            fl[24] = s_gt_l and s_up and s_gt50 and l_up and l_gt50 and o_pos and not o_up
            fl[25] = s_lt_l and s_up and s_gt50 and l_up and l_gt50 and o_pos and o_up
            fl[27] = s_gt_l and s_dn and p_s_v > 50 and s_lt50 and l_dn and l_lt50 and o_neg and o_up
            fl[29] = s_lt_l and s_dn and s_lt50 and l_dn and l_lt50 and o_pos and not o_up
            fl[30] = s_lt_l and s_dn and s_lt50 and l_dn and l_gt50 and o_neg and o_up
            fl[32] = s_gt_l and s_up and s_gt50 and is_s_gt_pk and l_up and l_lt50 and o_neg and o_up
            fl[34] = s_gt_l and s_up and s_gt50 and l_up and l_lt50 and o_pos and o_up
            fl[37] = s_gt_l and s_up and s_lt50 and l_up and l_lt50 and o_neg and o_up
            fl[38] = (p_s_v > r_l and s_lt_l) and s_dn and s_lt50 and l_dn and l_gt50 and o_pos and o_up
            fl[39] = s_lt_l and (s_up or s_eq) and s_gt50 and (l_up or l_eq) and l_gt50 and o_pos and o_up
            fl[40] = s_gt_l and s_eq and p_s_v > p2_s and s_gt50 and l_eq and l_gt50 and o_pos and o_up
            fl[44] = s_gt_l and s_up and s_lt50 and l_up and l_lt50 and o_pos and o_up
            fl[45] = s_gt_l and s_dn and s_lt50 and l_dn and l_lt50 and o_pos and o_up
            fl[46] = s_lt_l and s_dn and s_lt50 and l_dn and l_lt50 and o_pos and o_up
            fl[47] = s_gt_l and s_dn and s_lt50 and l_dn and l_lt50 and o_pos and not o_up
            fl[49] = s_gt_l and s_dn and s_gt50 and l_dn and l_lt50 and o_pos and not o_up
            fl[51] = s_gt_l and s_up and p_s_v < r_l and l_up and l_lt50 and o_pos and not o_up
            fl[53] = s_gt_l and s_dn and s_lt50 and l_dn and l_lt50 and o_neg and o_up
            fl[54] = (s_dn or s_eq) and p_s_v < p2_s and s_gt50 and l_lt50 and l_dn and o_pos and o_up
            fl[55] = s_eq and s_lt50 and l_lt50 and l_eq and o_pos and o_up
            fl[57] = s_lt_l and s_eq and s_lt50 and l_lt50 and l_eq and o_neg and not o_up
            fl[58] = s_eq and s_gt50 and l_lt50 and l_eq and o_pos and o_up
            fl[59] = s_gt_l and s_dn and s_gt50 and l_dn and l_gt50 and o_neg and not o_up
            fl[63] = s_lt50 and l_gt50 and s_lt_l and s_eq and l_eq and o_neg and o_up
            fl[65] = p_s_v < 50 and p_s_v < r_l and s_gt50 and s_gt_l and l_gt50 and l_up and s_up and o_pos and not o_up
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
        r_s0, r_s1 = rs_arr[-1], rs_arr[-2]
        r_l0, r_l1 = rl_arr[-1], rl_arr[-2]
        o_0, o_1 = oscs[-1], oscs[-2]
        s_gt_l0 = r_s0 > r_l0
        s_gt50_0 = r_s0 > 50.0
        s_up0 = r_s0 > r_s1
        l_up0 = r_l0 > r_l1
        o_neg_shrink0 = (o_0 < 0.0) and (o_0 > o_1)
        o_pos_shrink0 = (o_0 > 0.0) and (o_0 <= o_1)
        o_pos_inc0 = (o_0 > 0.0) and (o_0 > o_1)
        is_rebound = s_gt_l0 and o_neg_shrink0
        is_launch = s_gt_l0 and s_gt50_0 and o_neg_shrink0
        is_rally = s_gt_l0 and s_gt50_0 and l_up0 and o_neg_shrink0
        is_pullback_rally = s_gt_l0 and s_gt50_0 and l_up0 and o_pos_shrink0
        is_strong_bull = s_gt_l0 and s_gt50_0 and s_up0 and l_up0 and o_pos_inc0
        is_rl_above_ma = (rl_ma_val is not None) and (r_l0 > rl_ma_val)
        if detail_out is not None:
            detail_out["rs_macd"] = {
                "params": f"({p_f},{p_s},{p_m}) R({p_rs},{p_rl}/MA{p_rl_ma})",
                "osc": round(oscs[-1], 2),
                "rsiShort": round(r_s0, 1),
                "rsiLong": round(r_l0, 1),
                "rsiLongMa": round(rl_ma_val, 1) if rl_ma_val is not None else None,
                "rebound": is_rebound,
                "launch": is_launch,
                "rally": is_rally,
                "pullbackRally": is_pullback_rally,
                "strongBull": is_strong_bull,
                "activeConds": sorted(cur_c),
            }
        return {
            "rsmacd_rsi_long_above_ma": is_rl_above_ma,
            "rsmacd_rebound": is_rebound,
            "rsmacd_launch": is_launch,
            "rsmacd_rally": is_rally,
            "rsmacd_pullback_rally": is_pullback_rally,
            "rsmacd_strong_bull": is_strong_bull,
            "rsmacd_bull": bool(cur_c & RS_MACD_BULL_SET),
            "rsmacd_super_buy": bool(both_c & RS_MACD_SUPER_BULL),
            "rsmacd_bear": bool(cur_c & RS_MACD_BEAR_SET),
            "_rsmacd_rsi_falling": bool(r_s0 < r_s1),
        }

    if sub_type == "exceed_charge":
        length = max(2, int(slot.get("ecLength", 20)))
        ma_len = max(2, int(slot.get("ecMaLength", 20)))
        kc_low = float(slot.get("ecKcMultLow", 2.0))
        kc_mid = float(slot.get("ecKcMultMid", 1.5))
        kc_high = float(slot.get("ecKcMultHigh", 1.0))
        min_sqz_lv = max(1, min(3, int(slot.get("ecMinSqzLevel", 1))))
        min_sqz_bars = max(1, int(slot.get("ecMinSqzBars", 1)))
        rel_win = max(1, int(slot.get("ecReleaseWindow", 8)))
        hw_exit_bars = max(1, int(slot.get("ecHighWinExitBars", 2)))
        bb_mult = 2.0
        n_b = len(bars)
        if n_b < max(length, 5):
            return {}
        closes_f = [float(b["close"]) for b in bars]
        highs_f = [float(b.get("high", b["close"])) for b in bars]
        lows_f = [float(b.get("low", b["close"])) for b in bars]
        trs_f = [max(0.0, highs_f[0] - lows_f[0])]
        for i in range(1, n_b):
            pc = closes_f[i - 1]
            trs_f.append(max(highs_f[i] - lows_f[i], abs(highs_f[i] - pc), abs(lows_f[i] - pc)))

        mean_x = (length - 1) / 2.0
        sum_xx = sum((k - mean_x) ** 2 for k in range(length))
        basis_arr = [0.0] * n_b
        diff_arr = [0.0] * n_b
        sqz_lv_arr = [0] * n_b
        mom_arr = [0.0] * n_b
        c_sum = 0.0
        t_sum = 0.0
        for i in range(n_b):
            c_sum += closes_f[i]
            t_sum += trs_f[i]
            if i >= length:
                c_sum -= closes_f[i - length]
                t_sum -= trs_f[i - length]
            w_len = min(i + 1, length)
            basis = c_sum / w_len
            basis_arr[i] = basis
            s_idx = i - w_len + 1
            var_sum = 0.0
            hh = highs_f[s_idx]
            ll = lows_f[s_idx]
            for j in range(s_idx, i + 1):
                dc = closes_f[j] - basis
                var_sum += dc * dc
                if highs_f[j] > hh:
                    hh = highs_f[j]
                if lows_f[j] < ll:
                    ll = lows_f[j]
            dev = bb_mult * math.sqrt(var_sum / w_len)
            bb_u = basis + dev
            bb_l = basis - dev
            rma = t_sum / w_len
            if bb_l > (basis - kc_high * rma) and bb_u < (basis + kc_high * rma):
                sqz_lv_arr[i] = 3
            elif bb_l > (basis - kc_mid * rma) and bb_u < (basis + kc_mid * rma):
                sqz_lv_arr[i] = 2
            elif bb_l > (basis - kc_low * rma) and bb_u < (basis + kc_low * rma):
                sqz_lv_arr[i] = 1
            else:
                sqz_lv_arr[i] = 0
            donchian = (hh + ll) / 2.0
            midline = (donchian + basis) / 2.0
            diff_arr[i] = closes_f[i] - midline
            if i + 1 < length:
                mom_arr[i] = diff_arr[i]
            else:
                seg = diff_arr[i - length + 1 : i + 1]
                mean_y = sum(seg) / length
                sum_xy = sum((k - mean_x) * (seg[k] - mean_y) for k in range(length))
                slope = (sum_xy / sum_xx) if sum_xx > 0 else 0.0
                mom_arr[i] = mean_y + slope * (length - 1 - mean_x)

        mom_ma_arr = [0.0] * n_b
        m_sum = 0.0
        for i in range(n_b):
            m_sum += mom_arr[i]
            if i >= ma_len:
                m_sum -= mom_arr[i - ma_len]
            mom_ma_arr[i] = m_sum / min(i + 1, ma_len)

        sqz_cnt = 0
        sqz_max_lv = 0
        bars_since_rel = 0
        weak_bull_cnt = 0
        buy_fired = False
        hr_fired = False
        last_hw_buy = False
        last_hw_sell = False
        last_hr_entry = False
        last_hr_exit = False
        last_sqz_rel = False
        for i in range(n_b):
            sqz_lv = sqz_lv_arr[i]
            prev_sqz = sqz_lv_arr[i - 1] if i > 0 else 0
            sqz_rel = (prev_sqz > 0) and (sqz_lv == 0)
            prev_sqz_cnt = sqz_cnt
            prev_sqz_max = sqz_max_lv
            if sqz_lv > 0:
                sqz_cnt = prev_sqz_cnt + 1
                sqz_max_lv = max(prev_sqz_max, sqz_lv)
            else:
                sqz_cnt = 0
                sqz_max_lv = 0

            prev_bsr = bars_since_rel
            prev_bf = buy_fired
            prev_hrf = hr_fired
            if sqz_rel and prev_sqz_cnt >= min_sqz_bars and prev_sqz_max >= min_sqz_lv:
                bars_since_rel = 1
                buy_fired = False
                hr_fired = False
            elif 0 < prev_bsr < rel_win:
                bars_since_rel = prev_bsr + 1
                buy_fired = prev_bf
                hr_fired = prev_hrf
            else:
                bars_since_rel = 0
                buy_fired = False
                hr_fired = False

            mom = mom_arr[i]
            prev_mom = mom_arr[i - 1] if i > 0 else mom
            mom_ma = mom_ma_arr[i]
            prev_mom_ma = mom_ma_arr[i - 1] if i > 0 else mom_ma

            if mom > 0 and mom < prev_mom:
                weak_bull_cnt += 1
            else:
                weak_bull_cnt = 0

            hw_buy = False
            if bars_since_rel > 0 and (not buy_fired) and mom > 0 and mom > prev_mom and closes_f[i] > basis_arr[i]:
                hw_buy = True
                buy_fired = True
            elif mom > 0 and mom > prev_mom and prev_mom <= prev_mom_ma and mom > mom_ma and closes_f[i] > basis_arr[i]:
                hw_buy = True
                buy_fired = True

            hw_sell = (weak_bull_cnt == hw_exit_bars) and (i >= hw_exit_bars) and (mom_arr[i - hw_exit_bars] > mom_ma_arr[i - hw_exit_bars])

            hr_entry = False
            if bars_since_rel > 0 and (not hr_fired) and mom > prev_mom:
                hr_entry = True
                hr_fired = True
            elif prev_mom <= 0 and mom > 0:
                hr_entry = True
                hr_fired = True
            elif mom < 0 and mom > prev_mom and prev_mom <= prev_mom_ma and mom > mom_ma:
                hr_entry = True
                hr_fired = True

            hr_exit = (prev_mom > 0) and (prev_mom >= prev_mom_ma) and (mom < mom_ma) and (mom < prev_mom)
            if i == n_b - 1:
                last_hw_buy = hw_buy
                last_hw_sell = hw_sell
                last_hr_entry = hr_entry
                last_hr_exit = hr_exit
                last_sqz_rel = sqz_rel

        cur_mom = mom_arr[-1]
        prev_mom_last = mom_arr[-2] if n_b >= 2 else cur_mom
        cur_mom_ma = mom_ma_arr[-1]
        prev_mom_ma_last = mom_ma_arr[-2] if n_b >= 2 else cur_mom_ma
        cur_sqz_lv = sqz_lv_arr[-1]
        is_strong_bull_mom = (cur_mom >= 0) and (cur_mom >= prev_mom_last)
        if detail_out is not None:
            detail_out["exceed_charge"] = {
                "params": f"期{length}/均{ma_len}",
                "mom": round(cur_mom, 2),
                "momDiff": round(cur_mom - prev_mom_last, 2),
                "momMa": round(cur_mom_ma, 2),
                "sqzLevel": cur_sqz_lv,
                "sqzRelease": last_sqz_rel,
                "highWinBuy": last_hw_buy,
                "highWinSell": last_hw_sell,
                "highRetEntry": last_hr_entry,
                "highRetExit": last_hr_exit,
            }
        return {
            "ec_high_win_buy": last_hw_buy,
            "ec_high_ret_entry": last_hr_entry,
            "ec_sqz_release": last_sqz_rel,
            "ec_sqz_high": cur_sqz_lv == 3,
            "ec_sqz_any": cur_sqz_lv > 0,
            "ec_strong_bull_mom": is_strong_bull_mom,
            "ec_mom_up": cur_mom > prev_mom_last,
            "ec_mom_gt0": cur_mom > 0.0,
            "ec_mom_ma_up": cur_mom_ma > prev_mom_ma_last,
            "ec_mom_ma_gt0": cur_mom_ma > 0.0,
            "ec_high_win_sell": last_hw_sell,
            "ec_high_ret_exit": last_hr_exit,
        }

    if sub_type == "kd_st_filter":
        n_b = len(bars)
        if n_b < 5:
            return {}
        ema_len = max(2, min(500, int(slot.get("kdStEmaLen") or 200)))
        atr_len = max(2, min(200, int(slot.get("kdStAtrLen") or 10)))
        atr_mult = max(0.2, min(10.0, float(slot.get("kdStAtrMult") or 3.0)))
        kd_len = max(2, min(120, int(slot.get("kdStKdLen") or 5)))
        k_len = max(1, min(60, int(slot.get("kdStKLen") or 3)))
        d_len = max(1, min(60, int(slot.get("kdStDLen") or 3)))
        body_ratio = max(0.0, min(1.0, float(slot.get("kdStBodyRatio") if slot.get("kdStBodyRatio") is not None else 0.30)))
        max_dist_atr = max(0.1, min(20.0, float(slot.get("kdStMaxDistATR") if slot.get("kdStMaxDistATR") is not None else 2.5)))
        flat_check = max(1, min(100, int(slot.get("kdStFlatCheckBars") or 10)))
        flat_max_raw = slot.get("kdStFlatCrossMax")
        flat_max = max(0, min(50, int(flat_max_raw))) if flat_max_raw is not None else 2
        strict_obos = 1 if int(slot.get("kdStStrictOBOS") or 0) == 1 else 0

        alpha_ema = 2.0 / (ema_len + 1.0)
        ema_arr: list[float] = [0.0] * n_b
        closes_arr: list[float] = [float(b["close"]) for b in bars]
        tr_pref: list[float] = [0.0] * (n_b + 1)

        prev_f_up = 0.0
        prev_f_dn = 0.0
        prev_st_dir = 1
        prev_k = 50.0
        prev_d = 50.0
        last_prev_k = 50.0
        last_prev_d = 50.0
        last_k = 50.0
        last_d = 50.0
        last_trend = 0
        last_state_tag = 0
        prev_state4 = False
        cur_state4 = False
        prev_state5 = False
        cur_state5 = False
        last_dist_atr = 999.0
        last_buy_sig = False
        last_sell_sig = False

        for i in range(n_b):
            b = bars[i]
            c = closes_arr[i]
            o = float(b.get("open", c))
            h = float(b.get("high", max(o, c)))
            l = float(b.get("low", min(o, c)))
            ema_v = c if i == 0 else (ema_arr[i - 1] + alpha_ema * (c - ema_arr[i - 1]))
            ema_arr[i] = ema_v
            prev_c = closes_arr[i - 1] if i > 0 else c
            tr = max(0.0, h - l) if i == 0 else max(h - l, abs(h - prev_c), abs(l - prev_c))
            tr_pref[i + 1] = tr_pref[i] + tr
            atr_win = min(i + 1, atr_len)
            atr_v = (tr_pref[i + 1] - tr_pref[i + 1 - atr_win]) / atr_win

            hl2 = (h + l) * 0.5
            b_up = hl2 + atr_mult * atr_v
            b_dn = hl2 - atr_mult * atr_v
            if i == 0:
                f_up, f_dn, st_dir, st_v = b_up, b_dn, 1, b_dn
            else:
                f_up = b_up if (b_up < prev_f_up or prev_c > prev_f_up) else prev_f_up
                f_dn = b_dn if (b_dn > prev_f_dn or prev_c < prev_f_dn) else prev_f_dn
                if prev_st_dir == 1 and c < f_dn:
                    st_dir = -1
                elif prev_st_dir == -1 and c > f_up:
                    st_dir = 1
                else:
                    st_dir = prev_st_dir
                st_v = f_dn if st_dir == 1 else f_up
            prev_f_up, prev_f_dn, prev_st_dir = f_up, f_dn, st_dir

            w_s = max(0, i - kd_len + 1)
            lo_m = min(float(bars[j].get("low", closes_arr[j])) for j in range(w_s, i + 1))
            hi_m = max(float(bars[j].get("high", closes_arr[j])) for j in range(w_s, i + 1))
            rsv = ((c - lo_m) / (hi_m - lo_m)) * 100.0 if hi_m > lo_m else 50.0
            k_v = ((k_len - 1) * prev_k + rsv) / k_len
            d_v = ((d_len - 1) * prev_d + k_v) / d_len
            gold_x = i > 0 and prev_k <= prev_d and k_v > d_v
            dead_x = i > 0 and prev_k >= prev_d and k_v < d_v

            cross_cnt = 0
            if i + 1 > ema_len + flat_check:
                for j in range(flat_check):
                    idx_j = i - j
                    p_idx_j = idx_j - 1
                    if p_idx_j < 0:
                        break
                    if (
                        (closes_arr[idx_j] > ema_arr[idx_j] and closes_arr[p_idx_j] <= ema_arr[p_idx_j])
                        or (closes_arr[idx_j] < ema_arr[idx_j] and closes_arr[p_idx_j] >= ema_arr[p_idx_j])
                    ):
                        cross_cnt += 1
            is_sideways = cross_cnt > flat_max

            body_top = max(o, c)
            body_bot = min(o, c)
            rng = h - l
            body = abs(c - o)
            is_red_k = c > o and rng > 0 and (body / rng) >= body_ratio
            is_green_k = c < o and rng > 0 and (body / rng) >= body_ratio

            if (not is_sideways) and body_bot > ema_v and st_dir == 1:
                t_state = 1
            elif (not is_sideways) and body_top < ema_v and st_dir == -1:
                t_state = -1
            else:
                t_state = 0

            dist_atr = (abs(c - st_v) / atr_v) if atr_v > 0 else 999.0
            obos_buy = (k_v <= 80.0 and d_v <= 80.0) if strict_obos == 1 else True
            obos_sell = (k_v >= 20.0 and d_v >= 20.0) if strict_obos == 1 else True

            buy_sig = (i + 1 >= ema_len) and t_state == 1 and gold_x and is_red_k and obos_buy and dist_atr <= max_dist_atr
            sell_sig = (i + 1 >= ema_len) and t_state == -1 and dead_x and is_green_k and obos_sell and dist_atr <= max_dist_atr

            if t_state == 1:
                s_tag = 1 if (k_v > d_v or (i > 0 and k_v > prev_k and d_v > 50.0)) else 2
            elif t_state == 0:
                s_tag = 3 if (k_v > d_v and i > 0 and k_v > prev_k and d_v > prev_d) else 4
            else:
                s_tag = 5 if (k_v > d_v) else 6

            prev_state4 = cur_state4
            cur_state4 = bool((t_state == 1 and s_tag == 1) or (t_state == 0 and s_tag == 3))
            prev_state5 = cur_state5
            cur_state5 = bool(cur_state4 or (t_state == -1 and s_tag == 5))
            last_prev_k, last_prev_d = prev_k, prev_d
            last_k, last_d = k_v, d_v
            last_trend = t_state
            last_state_tag = s_tag
            last_dist_atr = dist_atr
            last_buy_sig = buy_sig
            last_sell_sig = sell_sig
            prev_k, prev_d = k_v, d_v

        kd_bear_down = bool(n_b >= 2 and ((last_k < last_d and last_k < last_prev_k and last_d < last_prev_d) or (last_k < 50.0)))
        cur_kd_diff = last_k - last_d
        cur_kd_avg = (last_k + last_d) * 0.5
        prev_kd_avg = (last_prev_k + last_prev_d) * 0.5
        kdavg_gt48_up_diff_pos = bool(n_b >= 2 and cur_kd_avg > 48.0 and cur_kd_avg > prev_kd_avg and cur_kd_diff > 0.0)
        kdavg_bear_down = bool(n_b >= 2 and cur_kd_avg < 50.0 and cur_kd_avg < prev_kd_avg and cur_kd_diff < 0.0)
        kdst_bull_score = bool(last_buy_sig or (last_trend == 1 and last_state_tag == 1) or (last_trend == 0 and last_state_tag == 3) or kdavg_gt48_up_diff_pos)
        kdst_bear_score = bool((not kdst_bull_score) and (last_sell_sig or last_trend == -1 or last_state_tag == 6 or kdavg_bear_down))
        if detail_out is not None:
            detail_out["kd_st_filter"] = {
                "params": f"EMA{ema_len}/ST({atr_len},{atr_mult:g})/KD({kd_len},{k_len},{d_len})",
                "k": round(last_k, 1),
                "d": round(last_d, 1),
                "kdDiff": round(cur_kd_diff, 1),
                "kdAvg": round(cur_kd_avg, 1),
                "trendState": last_trend,
                "stateTag": last_state_tag,
                "distATR": round(last_dist_atr, 2) if last_dist_atr < 900 else None,
                "buySignal": last_buy_sig,
                "sellSignal": last_sell_sig,
                "kdBearDown": kd_bear_down,
            }
        return {
            "kdst_buy_signal": last_buy_sig,
            "kdst_state_buy": last_state_tag == 1,
            "kdst_state_pullback_bull": last_state_tag == 2,
            "kdst_state_rebound": last_state_tag == 3,
            "kdst_state_buy_or_rebound": ((last_trend == 1 and last_state_tag == 1) or (last_trend == 0 and last_state_tag == 3)),
            "kdst_state4_first_k_gt_d": bool(n_b >= 2 and (not prev_state4) and cur_state4 and (last_k > last_d)),
            "kdst_state5_buy_rebound_oversold": ((last_trend == 1 and last_state_tag == 1) or (last_trend == 0 and last_state_tag == 3) or (last_trend == -1 and last_state_tag == 5)),
            "kdst_state6_first_k_gt_d": bool(n_b >= 2 and (not prev_state5) and cur_state5 and (last_k > last_d)),
            "kdst_trend_bull": last_trend == 1,
            "kdst_k_gt_d": last_k > last_d,
            "kdst_kdavg_gt48_up_diff_pos": kdavg_gt48_up_diff_pos,
            "kdst_state_oversold_rebound": (last_trend == -1 and last_state_tag == 5),
            "kdst_sell_signal": last_sell_sig,
            "kdst_state_bear": last_state_tag == 6,
            "kdst_trend_bear": last_trend == -1,
            "_kdst_bear_down": kd_bear_down,
            "_kdst_kdavg_bear_down": kdavg_bear_down,
            "_kdst_bull_score": kdst_bull_score,
            "_kdst_bear_score": kdst_bear_score,
        }

    return {}


def compute_subcharts_flags(
    bars: list[dict[str, Any]],
    sub_slots: list[dict[str, Any]],
    detail_out: dict[str, Any] | None = None,
) -> dict[str, bool]:
    """Compute flags for all 6 subchart types using matching slot configs or defaults."""
    slots = sub_slots or DEFAULT_SUB_SLOTS
    by_type: dict[str, dict[str, Any]] = {}
    for s in slots:
        st = str(s.get("type") or "")
        if st and st not in by_type:
            by_type[st] = s
    flags: dict[str, bool] = {}
    for st in ("vol", "macd", "rsi", "tower", "bbp_rsi", "rs_macd", "exceed_charge", "kd_st_filter"):
        cfg_slot = by_type.get(st, DEFAULT_SUB_SLOT)
        flags.update(_eval_single_sub_type(bars, cfg_slot, st, detail_out=detail_out))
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
    sz_enabled = bool(flagship_cfg.get("enableSystem", True) and flagship_cfg.get("enableStrikeZone", False))
    if not only_active:
        all_mods = {"st", "kdj", "step", "us", "wma", "river", "trend", "atr", "bestma", "ma", "vol", "macd", "rsi", "tower", "bbp_rsi", "rs_macd", "exceed_charge", "kd_st_filter"}
        if sz_enabled:
            all_mods.add("strike_zone")
        return all_mods, ["全主圖旗艦 + 均線 + 全副圖" + (" + 大刻度打擊區" if sz_enabled else "")]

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
        if flagship_cfg.get("enableStrikeZone", False):
            mods.add("strike_zone")
            labels.append("大刻度打擊區")
    if sum(1 for m in (ma_configs or []) if m.get("enabled")) >= 2:
        mods.add("ma")
        labels.append("主圖均線")

    sub_names = {"vol": "VOL", "macd": "MACD", "rsi": "RSI", "tower": "寶塔線", "bbp_rsi": "BBP+RSI", "rs_macd": "RS-MACD", "exceed_charge": "充能爆發", "kd_st_filter": "KD/超級趨勢過濾"}
    for sl in (sub_slots or []):
        if sl.get("enabled", True):
            st = str(sl.get("type") or "")
            if st in sub_names and st not in mods:
                mods.add(st)
                labels.append(sub_names[st])

    if not mods:
        return {"st", "river", "atr", "tower", "bbp_rsi"}, ["SuperTrend", "雙河流", "ATR軌道", "寶塔線", "BBP+RSI"]
    return mods, labels


def _calc_bar_momentum_context(bars: list[dict[str, Any]]) -> tuple[float | None, float | None, float | None]:
    """Compute look-ahead-free (prev3_ret_pct, ma20_bias_pct, upper_shadow_ratio) at bars[-1]."""
    if not bars:
        return None, None, None
    last = bars[-1]
    c = float(last["close"])
    o = float(last["open"])
    h = float(last["high"])
    l = float(last["low"])
    prev3_ret: float | None = None
    if len(bars) >= 4:
        c3 = float(bars[-4]["close"])
        if c3 > 0:
            prev3_ret = round((c - c3) / c3 * 100.0, 2)
    ma20_bias: float | None = None
    if len(bars) >= 20:
        ma20 = sum(float(b["close"]) for b in bars[-20:]) / 20.0
        if ma20 > 0:
            ma20_bias = round((c - ma20) / ma20 * 100.0, 2)
    rng = h - l
    upper_shadow = round((h - max(o, c)) / rng, 3) if rng > 1e-6 else 0.0
    return prev3_ret, ma20_bias, upper_shadow


def _calc_vol_ratio_20(bars: list[dict[str, Any]]) -> float | None:
    """Compute current bar volume / 20-bar average volume ratio (look-ahead-free)."""
    if not bars or len(bars) < 5:
        return None
    v_now = float(bars[-1].get("volume") or 0.0)
    win = bars[-20:] if len(bars) >= 20 else bars
    v_avg = sum(float(b.get("volume") or 0.0) for b in win) / len(win)
    if v_avg <= 0:
        return None
    return round(v_now / v_avg, 3)


def evaluate_ai_recommendation(
    flags: dict[str, bool],
    active_mods: set[str],
    sensitivity: str = "normal",
    change_pct: float | None = None,
    candle_bearish: bool = False,
    candle_bullish: bool = False,
    prev3_ret_pct: float | None = None,
    ma20_bias_pct: float | None = None,
    upper_shadow_ratio: float | None = None,
    vol_ratio_20: float | None = None,
    taiex_above_ma20: bool | None = None,
    balanced_both: bool = False,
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
        "bestma", 18.0,
        flags.get("bestma_above", False) or flags.get("bestma_cross_up", False),
        flags.get("bestma_below", False) or flags.get("bestma_cross_dn", False),
        "剛上穿最佳MA" if flags.get("bestma_cross_up") else ("高原最佳MA↑" if flags.get("bestma_plateau_bull") else "站上最佳MA↑"),
        "剛跌破最佳MA" if flags.get("bestma_cross_dn") else "低於最佳MA",
        flags.get("bestma_cross_up", False) or flags.get("bestma_plateau_bull", False),
        flags.get("bestma_cross_dn", False),
    )
    sz_bull_tag = (
        "大刻度B1破底翻" if flags.get("sz_b1_spring")
        else ("大刻度B2回測買" if flags.get("sz_b2_retest") else "多方打擊區")
    )
    sz_bear_tag = (
        "大刻度S1假突破" if flags.get("sz_s1_upthrust")
        else ("大刻度S2反彈空" if flags.get("sz_s2_retest") else "空方打擊區")
    )
    _add(
        "strike_zone", 14.0,
        bool(flags.get("_sz_bull_score", False)),
        bool(flags.get("_sz_bear_score", False)),
        sz_bull_tag,
        sz_bear_tag,
        bool(flags.get("sz_b1_spring") or flags.get("sz_b2_retest")),
        bool(flags.get("sz_s1_upthrust") or flags.get("sz_s2_retest")),
    )
    _add("ma", 10.0, flags.get("ma_bull_align", False) or flags.get("ma_golden_cross", False), flags.get("ma_bear_align", False) or flags.get("ma_death_cross", False), "均線金叉" if flags.get("ma_golden_cross") else "均線多排", "均線死叉" if flags.get("ma_death_cross") else "均線空排", flags.get("ma_golden_cross", False), flags.get("ma_death_cross", False))
    _add("vol", 6.0, flags.get("vol_expand", False) and (flags.get("st_bull") or flags.get("river_bull")), flags.get("vol_expand", False) and (flags.get("st_bear") or flags.get("river_bear")), "放量攻擊", "放量下殺")
    _add("macd", 12.0, flags.get("macd_bull", False) or flags.get("macd_golden", False), flags.get("macd_bear", False) or flags.get("macd_death", False), "MACD金叉" if flags.get("macd_golden") else "MACD多方", "MACD死叉" if flags.get("macd_death") else "MACD空方", flags.get("macd_golden", False), flags.get("macd_death", False))
    if "rsi" in active_mods:
        max_weight += 8.0
        if flags.get("rsi_overbought"):
            raw_score -= 4.0
            bear_tags.append("RSI>75過熱")
        elif flags.get("rsi_oversold"):
            raw_score += 3.0
            bull_tags.append("RSI<30超賣")
        elif flags.get("rsi_bull"):
            raw_score += 8.0
            bull_tags.append("RSI偏多")
        else:
            raw_score -= 6.0
    _add("tower", 16.0, flags.get("tower_red", False) and not flags.get("tower_take_profit", False), flags.get("tower_take_profit", False) or flags.get("tower_green", False), "寶塔★最佳買點" if flags.get("tower_best_buy") else ("寶塔翻紅" if flags.get("tower_flip_red") else "寶塔紅磚"), "寶塔停利清倉" if flags.get("tower_take_profit") else ("寶塔翻綠" if flags.get("tower_flip_green") else "寶塔綠磚"), flags.get("tower_best_buy", False) or flags.get("tower_flip_red", False), flags.get("tower_take_profit", False) or flags.get("tower_flip_green", False))
    _add("bbp_rsi", 14.0, flags.get("bbp_entry_buy", False) or flags.get("bbp_common_buy", False) or flags.get("bbp_sync_bull", False), flags.get("bbp_exit_sell", False), "BBP多頭進場" if flags.get("bbp_entry_buy") else "BBP多頭共振", "BBP空頭進場", flags.get("bbp_entry_buy", False), flags.get("bbp_exit_sell", False))
    rs_bull_tag = (
        "RS-MACD強多頭" if flags.get("rsmacd_strong_bull")
        else ("RS-MACD回檔起漲" if flags.get("rsmacd_pullback_rally")
        else ("RS-MACD起漲" if flags.get("rsmacd_rally")
        else ("RS-MACD發動點" if flags.get("rsmacd_launch")
        else ("RS-MACD強突破" if flags.get("rsmacd_super_buy")
        else ("RS-MACD反彈" if flags.get("rsmacd_rebound") else "RS-MACD多方")))))
    )
    rs_bull_on = any(flags.get(k, False) for k in ("rsmacd_strong_bull", "rsmacd_pullback_rally", "rsmacd_rally", "rsmacd_launch", "rsmacd_super_buy", "rsmacd_rebound", "rsmacd_bull"))
    rs_bull_fresh = any(flags.get(k, False) for k in ("rsmacd_strong_bull", "rsmacd_pullback_rally", "rsmacd_rally", "rsmacd_launch", "rsmacd_super_buy"))
    _add("rs_macd", 14.0, rs_bull_on, flags.get("rsmacd_bear", False), rs_bull_tag, "RS-MACD空方", rs_bull_fresh, False)
    ec_bull_tag = (
        "充能爆發·高勝率買點" if flags.get("ec_high_win_buy")
        else ("充能爆發·高報酬進場" if flags.get("ec_high_ret_entry")
        else ("充能爆發·擠壓釋放" if flags.get("ec_sqz_release") else "充能爆發·強多動能"))
    )
    ec_bear_tag = "充能爆發·高勝率賣點" if flags.get("ec_high_win_sell") else "充能爆發·高報酬出場"
    ec_bull_on = any(flags.get(k, False) for k in ("ec_high_win_buy", "ec_high_ret_entry", "ec_strong_bull_mom"))
    ec_bear_on = any(flags.get(k, False) for k in ("ec_high_win_sell", "ec_high_ret_exit"))
    ec_bull_fresh = any(flags.get(k, False) for k in ("ec_high_win_buy", "ec_high_ret_entry", "ec_sqz_release"))
    _add("exceed_charge", 14.0, ec_bull_on, ec_bear_on, ec_bull_tag, ec_bear_tag, ec_bull_fresh, ec_bear_on)
    kdst_bull_tag = (
        "KD超趨·建議買" if flags.get("kdst_buy_signal")
        else ("KD超趨·KD均>48上揚正動能" if flags.get("kdst_kdavg_gt48_up_diff_pos")
        else ("KD超趨·買進" if flags.get("kdst_state_buy")
        else ("KD超趨·多回檔" if flags.get("kdst_state_pullback_bull") else "KD超趨·趨勢多")))
    )
    kdst_bear_tag = (
        "KD超趨·建議賣" if flags.get("kdst_sell_signal")
        else ("KD超趨·KD均下彎負動能" if flags.get("_kdst_kdavg_bear_down") else "KD超趨·趨勢空")
    )
    kdst_bull_on = any(flags.get(k, False) for k in ("kdst_buy_signal", "kdst_state_buy", "kdst_trend_bull", "kdst_kdavg_gt48_up_diff_pos"))
    kdst_bear_on = (not kdst_bull_on) and any(flags.get(k, False) for k in ("kdst_sell_signal", "kdst_state_bear", "kdst_trend_bear", "_kdst_kdavg_bear_down"))
    kdst_bull_bonus = bool(flags.get("kdst_buy_signal") or (flags.get("kdst_kdavg_gt48_up_diff_pos") and (flags.get("kdst_state_buy") or flags.get("kdst_trend_bull"))))
    _add("kd_st_filter", 14.0, kdst_bull_on, kdst_bear_on, kdst_bull_tag, kdst_bear_tag, kdst_bull_bonus, flags.get("kdst_sell_signal", False))

    tech_bull_cnt = len(bull_tags)
    tech_bear_cnt = len(bear_tags)

    thresholds = {
        "strict": (50, 70),
        "normal": (38, 60),
        "loose": (24, 46),
    }.get(sensitivity, (38, 60))
    buy_th, strong_th = thresholds

    # 價量動能與追高/重挫雙向風控：
    # - 重挫／跌停：嚴格禁止買進
    # - 起漲甜區（健康紅K + 乖離適中 + 剛翻多共振）：給予溫和加分
    # - 漲停／連漲高乖離過熱：禁止判空，但「不再無腦灌分」，改為降溫並標記追高警戒
    risk_cap_max: int | None = None
    risk_floor_min: int | None = None
    is_extended = (
        (prev3_ret_pct is not None and prev3_ret_pct >= 12.0)
        or (ma20_bias_pct is not None and ma20_bias_pct >= 12.0)
    )
    is_parabolic = (
        (prev3_ret_pct is not None and prev3_ret_pct >= 18.0)
        or (ma20_bias_pct is not None and ma20_bias_pct >= 16.0)
    )
    fresh_bull_trigger = any(
        flags.get(k, False)
        for k in ("st_flip_buy", "bestma_cross_up", "tower_best_buy", "tower_flip_red", "river_buy_sig", "kdj_double_break", "macd_golden", "rsmacd_strong_bull", "rsmacd_pullback_rally", "rsmacd_rally", "rsmacd_launch", "ec_high_win_buy", "ec_high_ret_entry")
    )

    if change_pct is not None:
        if change_pct <= -8.5:
            raw_score -= max_weight * 0.65
            bear_tags.insert(0, f"跌停重挫({change_pct:.1f}%)")
            risk_cap_max = -35
        elif change_pct <= -4.5:
            raw_score -= max_weight * 0.40
            bear_tags.insert(0, f"單日重挫({change_pct:.1f}%)")
            risk_cap_max = -12
        elif change_pct <= -2.5 and candle_bearish:
            raw_score -= max_weight * 0.18
            bear_tags.insert(0, f"黑K下殺({change_pct:.1f}%)")
            risk_cap_max = 10
        elif change_pct >= 8.5:
            # 漲停股不應判空，但若已連漲過熱則避免收盤追高
            risk_floor_min = -(buy_th - 4)
            if is_extended:
                raw_score -= max_weight * 0.24
                bear_tags.insert(0, f"漲停追高警戒(+{change_pct:.1f}%)")
                risk_cap_max = min(risk_cap_max, buy_th - 2) if risk_cap_max is not None else (buy_th - 2)
            else:
                raw_score -= max_weight * 0.06
                bear_tags.append(f"漲停留意追價(+{change_pct:.1f}%)")
                risk_cap_max = min(risk_cap_max, strong_th - 2) if risk_cap_max is not None else (strong_th - 2)
        elif change_pct >= 6.0:
            risk_floor_min = -(buy_th - 4)
            if is_extended:
                raw_score -= max_weight * 0.16
                bear_tags.insert(0, f"急漲過熱(+{change_pct:.1f}%)")
                risk_cap_max = min(risk_cap_max, buy_th - 2) if risk_cap_max is not None else (buy_th - 2)
        elif 0.5 <= change_pct <= 5.0 and candle_bullish and not is_extended:
            raw_score += max_weight * 0.10
            bull_tags.insert(0, f"健康起漲(+{change_pct:.1f}%)")

        if (
            fresh_bull_trigger
            and 0.0 <= change_pct <= 5.8
            and (ma20_bias_pct is None or ma20_bias_pct <= 9.5)
            and (prev3_ret_pct is None or prev3_ret_pct <= 11.0)
            and tech_bull_cnt >= 3
        ):
            raw_score += max_weight * 0.10
            bull_tags.insert(0, "剛起漲共振")

    if is_parabolic:
        raw_score -= max_weight * 0.18
        bias_txt = f"20MA+{ma20_bias_pct:.1f}%" if (ma20_bias_pct is not None and ma20_bias_pct >= 12.0) else f"3K+{prev3_ret_pct:.1f}%"
        bear_tags.insert(0, f"乖離過大({bias_txt})")
        risk_cap_max = min(risk_cap_max, buy_th - 2) if risk_cap_max is not None else (buy_th - 2)

    if upper_shadow_ratio is not None and upper_shadow_ratio >= 0.45 and change_pct is not None and change_pct > 1.5:
        raw_score -= max_weight * 0.10
        bear_tags.append("長上影遇壓")

    # 5日／10日高勝率實證濾網（經 20 個開盤日樣本內＋樣本外交叉驗證）：
    # 1) 多週期趨勢護城河：雙河流日週以上共振 (river_dw_reso)
    # 2) 排除短線過熱追高：RSI>75 過熱、近3日急漲>10%、爆量(>1.35倍20日均量)防隔日獲利回吐
    # 3) 大盤月線紀律：大盤低於 20MA 時自動提高買進門檻，避開系統性回檔踩雷
    if sensitivity != "loose":
        if "river" in active_mods:
            if flags.get("river_dw_reso", False):
                raw_score += max_weight * 0.10
            elif balanced_both:
                # 多空全選模式下：不硬封頂，改以溫和扣分讓強勢多方股在大盤修正日仍可入選
                raw_score -= max_weight * 0.06
            else:
                risk_cap_max = min(risk_cap_max, buy_th - 2) if risk_cap_max is not None else (buy_th - 2)
        if flags.get("rsi_overbought", False):
            raw_score -= max_weight * 0.14
            bear_tags.append("RSI過熱防回吐")
            risk_cap_max = min(risk_cap_max, buy_th - 2) if risk_cap_max is not None else (buy_th - 2)
        if prev3_ret_pct is not None and prev3_ret_pct > 10.0:
            raw_score -= max_weight * 0.14
            bear_tags.append(f"3日急漲防追高(+{prev3_ret_pct:.1f}%)")
            risk_cap_max = min(risk_cap_max, buy_th - 2) if risk_cap_max is not None else (buy_th - 2)
        if vol_ratio_20 is not None and vol_ratio_20 > 1.35:
            raw_score -= max_weight * 0.12
            bear_tags.append(f"爆量防拉回({vol_ratio_20:.1f}x)")
            if not balanced_both:
                risk_cap_max = min(risk_cap_max, buy_th - 2) if risk_cap_max is not None else (buy_th - 2)
        if taiex_above_ma20 is False:
            if balanced_both:
                buy_th = min(68, buy_th + 6)
                strong_th = min(82, strong_th + 6)
            else:
                buy_th = min(78, buy_th + 15)
                strong_th = min(88, strong_th + 12)

    score = int(round(max(-100.0, min(100.0, (raw_score / max(1.0, max_weight)) * 100.0))))

    # 強制風控閘門：
    # 1) 跌停/重挫與過熱追高封頂；漲停/急漲禁止判賣
    if risk_cap_max is not None:
        score = min(score, risk_cap_max)
    if risk_floor_min is not None:
        score = max(score, risk_floor_min)

    # 2) 自動最佳均線已啟用時：股價低於最佳均線絕不給「建議買進/強力買進」；收跌且低於最佳均線不可給正分
    if "bestma" in active_mods:
        if flags.get("bestma_below", False):
            if change_pct is not None and change_pct < 0:
                score = min(score, 0)
            else:
                score = min(score, buy_th - 4)
            if "低於最佳MA" not in bear_tags and "剛跌破最佳MA" not in bear_tags:
                bear_tags.insert(0, "低於最佳MA")
        elif flags.get("bestma_above", False) and (change_pct is not None and change_pct > 0):
            score = max(score, -(buy_th - 4))

    # 3) 多模組共振門檻（啟用 >= 4 模組時，買進需至少 3 項技術多方共振且多空差 >= 2，濾除雜訊股）
    if len(active_mods) >= 4:
        if score >= buy_th and (tech_bull_cnt < 3 or tech_bull_cnt < tech_bear_cnt + 2):
            score = buy_th - 2
        elif score <= -buy_th and (change_pct is None or change_pct > -4.5) and (tech_bear_cnt < 3 or tech_bear_cnt < tech_bull_cnt + 2):
            score = -(buy_th - 2)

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


def is_tw_etf(code: str, name: str = "") -> bool:
    """Identify Taiwan listed/OTC ETFs (00xxxx) and ETNs (02xxxx)."""
    c = str(code or "").strip().upper()
    if not c:
        return False
    if c.startswith("00"):
        return True
    if len(c) >= 6 and c.startswith("02"):
        return True
    if "ETF" in str(name or "").upper():
        return True
    return False


def _resolve_all_tw_market_targets(
    live_quotes: dict[str, dict[str, Any]],
    custom_symbols: list[dict[str, Any]],
    exclude_etf: bool = False,
    limit: int = 180,
    is_backtest: bool = False,
    backtest_date: str = "",
    cache_dir: Path | None = None,
) -> tuple[list[dict[str, str]], int]:
    """Build a balanced full-market (TWSE + TPEx + ETF) candidate pool from all ~2,418 stocks.

    When `is_backtest=True`, omits today's `top_gainers`/`top_losers` so historical backtests
    never suffer from future-return selection bias (mixing today's crashers/surgers into past dates).
    """
    dir_map = _load_directory_map()
    universe: list[dict[str, Any]] = []
    seen_u: set[str] = set()

    for code, info in dir_map.items():
        cu = code.upper()
        mkt = str(info.get("market") or "tse").lower()
        name = str(info.get("name") or code)
        if mkt not in ("tse", "otc") or cu in {"TAIEX", "TPEX", "^TWII"} or "*" in code:
            continue
        etf_flag = is_tw_etf(code, name)
        if exclude_etf and etf_flag:
            continue
        seen_u.add(code)
        q = (live_quotes or {}).get(code) or {}
        vol = float(q.get("volume") or 0.0)
        px = float(q.get("price") or 0.0)
        prev_c = float(q.get("prevClose") or 0.0)
        pct = ((px - prev_c) / prev_c * 100.0) if (px > 0 and prev_c > 0) else 0.0
        universe.append({
            "code": code,
            "name": name,
            "market": mkt,
            "isEtf": etf_flag,
            "volume": vol,
            "price": px,
            "changePct": pct,
        })

    # 若離線或 directory 較小，補入 live_quotes 內既有的台股代碼
    for code, q in (live_quotes or {}).items():
        if code in seen_u:
            continue
        cu = str(code or "").upper()
        mkt = str(q.get("market") or "").lower()
        if mkt not in ("tse", "otc") or cu in {"TAIEX", "TPEX", "^TWII"} or "*" in code or is_global_symbol(code, mkt):
            continue
        name = str(q.get("name") or code)
        etf_flag = is_tw_etf(code, name)
        if exclude_etf and etf_flag:
            continue
        seen_u.add(code)
        vol = float(q.get("volume") or 0.0)
        px = float(q.get("price") or 0.0)
        prev_c = float(q.get("prevClose") or 0.0)
        pct = ((px - prev_c) / prev_c * 100.0) if (px > 0 and prev_c > 0) else 0.0
        universe.append({
            "code": code,
            "name": name,
            "market": mkt,
            "isEtf": etf_flag,
            "volume": vol,
            "price": px,
            "changePct": pct,
        })

    universe_count = len(universe)
    if not universe:
        fallback = [
            s for s in _fetch_hot_tw_symbols(limit=limit)
            if not (exclude_etf and is_tw_etf(s["code"], s.get("name", "")))
        ]
        return fallback[:limit], len(fallback)

    out: list[dict[str, str]] = []
    picked: set[str] = set()

    def _pick(items: list[dict[str, Any]], cap: int) -> None:
        added = 0
        for it in items:
            if len(out) >= limit or added >= cap:
                break
            c = it["code"]
            if c in picked:
                continue
            picked.add(c)
            out.append({"code": c, "name": it["name"], "market": it["market"]})
            added += 1

    tse_common = sorted((x for x in universe if x["market"] == "tse" and not x["isEtf"]), key=lambda x: x["volume"], reverse=True)
    otc_common = sorted((x for x in universe if x["market"] == "otc" and not x["isEtf"]), key=lambda x: x["volume"], reverse=True)
    etf_list = sorted((x for x in universe if x["isEtf"]), key=lambda x: x["volume"], reverse=True)
    liquid_all = [x for x in universe if x["volume"] >= 300 and x["price"] > 0]
    if len(liquid_all) < 60:
        liquid_all = [x for x in universe if x["volume"] > 0 and x["price"] > 0]
    top_gainers = sorted(liquid_all, key=lambda x: (x["changePct"], x["volume"]), reverse=True)
    top_losers = sorted(liquid_all, key=lambda x: (x["changePct"], -x["volume"]))

    # 1. 上市熱門 + 上櫃熱門 + ETF熱門（若未排除ETF），依 limit (180/300/500) 等比例放大配額
    # 維持主流流動性股的完整配額，絕不被自選清單或歷史當日極端漲跌股擠出
    scale = max(1.0, float(limit) / 180.0)
    if is_backtest:
        # 歷史回測模式：嚴格依結構性流動性均衡抽樣，絕不混入「今日漲跌排行」造成事後偏誤
        if exclude_etf:
            _pick(tse_common, int(round(95 * scale)))
            _pick(otc_common, int(round(70 * scale)))
        else:
            _pick(tse_common, int(round(75 * scale)))
            _pick(otc_common, int(round(55 * scale)))
            _pick(etf_list, int(round(26 * scale)))
    else:
        if exclude_etf:
            _pick(tse_common, int(round(65 * scale)))
            _pick(otc_common, int(round(50 * scale)))
        else:
            _pick(tse_common, int(round(52 * scale)))
            _pick(otc_common, int(round(42 * scale)))
            _pick(etf_list, int(round(24 * scale)))

        # 2. 即時模式才納入全市場動能領漲與重挫股（確保中小型強勢突破與弱勢破線股不遺漏）
        _pick(top_gainers, int(round(26 * scale)))
        _pick(top_losers, int(round(26 * scale)))

    # 3. 納入使用者自訂 XQ/關注/目前查看台股（先補滿 limit，若目前查看個股或前幾檔關注股仍未入列則額外附加不擠壓主流池）
    for s in (custom_symbols or []):
        if len(out) >= limit:
            break
        if not isinstance(s, dict):
            continue
        c = str(s.get("code") or "").strip()
        if not c or c in picked:
            continue
        d_info = dir_map.get(c, {})
        q_info = (live_quotes or {}).get(c) or {}
        mkt = str(s.get("market") or d_info.get("market") or q_info.get("market") or "tse").lower()
        raw_nm = str(s.get("name") or "").strip()
        name = (raw_nm if (raw_nm and raw_nm != c) else "") or str(d_info.get("name") or q_info.get("name") or c)
        if mkt not in ("tse", "otc") or c.upper() in {"TAIEX", "TPEX", "^TWII"} or "*" in c:
            continue
        if exclude_etf and is_tw_etf(c, name):
            continue
        picked.add(c)
        out.append({"code": c, "name": name, "market": mkt})

    # 4. 剩餘額度依全市場成交量補足（涵蓋上市/上櫃/ETF）
    if len(out) < limit:
        all_by_vol = sorted(universe, key=lambda x: x["volume"], reverse=True)
        _pick(all_by_vol, limit - len(out))

    # 5. 確保目前正在查看的個股（custom_symbols 第 1 檔）不會被漏掃，額外附加而不擠壓既有主流池
    result_targets = out[:limit]
    if custom_symbols and isinstance(custom_symbols[0], dict):
        c0 = str(custom_symbols[0].get("code") or "").strip()
        if c0 and c0 not in picked:
            d0 = dir_map.get(c0, {})
            q0 = (live_quotes or {}).get(c0) or {}
            m0 = str(custom_symbols[0].get("market") or d0.get("market") or q0.get("market") or "tse").lower()
            rnm0 = str(custom_symbols[0].get("name") or "").strip()
            nm0 = (rnm0 if (rnm0 and rnm0 != c0) else "") or str(d0.get("name") or q0.get("name") or c0)
            if m0 in ("tse", "otc") and c0.upper() not in {"TAIEX", "TPEX", "^TWII"} and "*" not in c0:
                if not (exclude_etf and is_tw_etf(c0, nm0)):
                    result_targets.append({"code": c0, "name": nm0, "market": m0})

    return result_targets, universe_count


def _resolve_pool_symbols(
    pool: str,
    custom_symbols: list[dict[str, Any]],
    cache_dir: Path,
    data_dir: Path,
    live_quotes: dict[str, dict[str, Any]] | None = None,
    exclude_etf: bool = False,
    all_tw_limit: int = 180,
    is_backtest: bool = False,
    backtest_date: str = "",
) -> tuple[list[dict[str, str]], int]:
    dir_map = _load_directory_map()
    if pool == "all_tw":
        return _resolve_all_tw_market_targets(
            live_quotes=live_quotes or {},
            custom_symbols=custom_symbols,
            exclude_etf=exclude_etf,
            limit=all_tw_limit,
            is_backtest=is_backtest,
            backtest_date=backtest_date,
            cache_dir=cache_dir,
        )

    def _filter_etf(rows: list[dict[str, str]]) -> list[dict[str, str]]:
        if not exclude_etf:
            return rows
        return [r for r in rows if not is_tw_etf(r.get("code", ""), r.get("name", ""))]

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
        filtered = _filter_etf(out)[:80]
        return filtered, len(filtered)

    if pool == "global_all":
        out = []
        for cat_id, cat_obj in GLOBAL_MARKET_CATEGORIES.items():
            for it in cat_obj.get("items", []):
                out.append({"code": it["code"], "name": it["name"], "market": "global"})
        return out, len(out)

    if pool == "hot_tw":
        raw_hot = _fetch_hot_tw_symbols(limit=120 if exclude_etf else 60)
        filtered = _filter_etf(raw_hot)[:60]
        return filtered, len(filtered)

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
            if exclude_etf and is_tw_etf(code, name):
                continue
            seen.add(code)
            out.append({"code": code, "name": name, "market": mkt})
            if len(out) >= 80:
                return out, len(out)
    return out, len(out)


_INVEST_REPORT_LOCK = threading.Lock()
_INVEST_REPORT_CACHE: dict[str, tuple[float, dict[str, Any]]] = {}
_INVEST_REPORT_TTL_SEC = 12.0

MAX_BACKTEST_HISTORY = 100
_BACKTEST_HIST_LOCK = threading.Lock()
_BACKTEST_HIST_FILENAME = "screener_backtest_history.json"


def _normalize_backtest_date(raw: Any) -> str:
    """Normalize 'YYYY-MM-DD' or 'YYYY/MM/DD' into canonical 'YYYY/MM/DD', else ''."""
    s = str(raw or "").strip()
    if not s:
        return ""
    s = s.replace("-", "/")[:10]
    try:
        dt.datetime.strptime(s, "%Y/%m/%d")
        return s
    except Exception:
        return ""


def _date_gap_days(d1_str: str, d2_str: str) -> int:
    try:
        d1 = dt.datetime.strptime(d1_str[:10], "%Y/%m/%d").date()
        d2 = dt.datetime.strptime(d2_str[:10], "%Y/%m/%d").date()
        return abs((d2 - d1).days)
    except Exception:
        return 9999


def load_backtest_history(cache_dir: Path) -> list[dict[str, Any]]:
    fp = cache_dir / _BACKTEST_HIST_FILENAME
    with _BACKTEST_HIST_LOCK:
        if not fp.exists():
            return []
        try:
            data = json.loads(fp.read_text(encoding="utf-8"))
            if isinstance(data, dict) and isinstance(data.get("records"), list):
                return list(data["records"])[:MAX_BACKTEST_HISTORY]
            if isinstance(data, list):
                return list(data)[:MAX_BACKTEST_HISTORY]
        except Exception:  # noqa: BLE001
            return []
    return []


def _write_backtest_history_locked(cache_dir: Path, records: list[dict[str, Any]]) -> None:
    cache_dir.mkdir(parents=True, exist_ok=True)
    fp = cache_dir / _BACKTEST_HIST_FILENAME
    tmp = cache_dir / f"{_BACKTEST_HIST_FILENAME}.tmp"
    payload = {
        "maxRecords": MAX_BACKTEST_HISTORY,
        "updatedAt": dt.datetime.now(dt.timezone(dt.timedelta(hours=8))).strftime("%Y/%m/%d %H:%M:%S"),
        "records": records[:MAX_BACKTEST_HISTORY],
    }
    tmp.write_text(json.dumps(payload, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    tmp.replace(fp)


def save_backtest_record(
    cache_dir: Path,
    record: dict[str, Any],
    max_records: int = MAX_BACKTEST_HISTORY,
) -> dict[str, Any]:
    """Append newest backtest record; automatically evict oldest when exceeding max_records (100)."""
    cap = max(1, int(max_records or MAX_BACKTEST_HISTORY))
    fp = cache_dir / _BACKTEST_HIST_FILENAME
    with _BACKTEST_HIST_LOCK:
        existing: list[dict[str, Any]] = []
        if fp.exists():
            try:
                data = json.loads(fp.read_text(encoding="utf-8"))
                if isinstance(data, dict) and isinstance(data.get("records"), list):
                    existing = list(data["records"])
                elif isinstance(data, list):
                    existing = list(data)
            except Exception:  # noqa: BLE001
                existing = []
        # 新紀錄置於最前，超過 100 則時自動覆蓋（淘汰）最舊的紀錄
        updated = [record] + [r for r in existing if r.get("id") != record.get("id")]
        evicted = max(0, len(updated) - cap)
        updated = updated[:cap]
        _write_backtest_history_locked(cache_dir, updated)
        return {
            "savedId": record.get("id"),
            "totalCount": len(updated),
            "maxRecords": cap,
            "evictedOldest": evicted,
        }


def delete_backtest_record(
    cache_dir: Path,
    record_id: str | None = None,
    clear_all: bool = False,
) -> list[dict[str, Any]]:
    fp = cache_dir / _BACKTEST_HIST_FILENAME
    with _BACKTEST_HIST_LOCK:
        if clear_all:
            _write_backtest_history_locked(cache_dir, [])
            return []
        existing: list[dict[str, Any]] = []
        if fp.exists():
            try:
                data = json.loads(fp.read_text(encoding="utf-8"))
                if isinstance(data, dict) and isinstance(data.get("records"), list):
                    existing = list(data["records"])
            except Exception:  # noqa: BLE001
                existing = []
        updated = [r for r in existing if str(r.get("id") or "") != str(record_id or "")]
        _write_backtest_history_locked(cache_dir, updated)
        return updated


def _compute_backtest_summary(
    matched_items: list[dict[str, Any]],
    backtest_date: str,
    effective_tf: str,
    benchmark: dict[str, Any] | None = None,
) -> dict[str, Any]:
    horizon_unit = "日" if effective_tf == "1D" else ("週" if effective_tf == "1W" else ("月" if effective_tf == "1M" else "K"))
    long_items = [x for x in matched_items if (x.get("backtest") or {}).get("direction") == "long"]
    short_items = [x for x in matched_items if (x.get("backtest") or {}).get("direction") == "short"]

    def _agg(rows: list[dict[str, Any]], key: str) -> tuple[int, int, float | None, float | None]:
        vals = [
            float(x["backtest"][key])
            for x in rows
            if isinstance(x.get("backtest"), dict) and x["backtest"].get(key) is not None
        ]
        cnt = len(vals)
        if cnt == 0:
            return 0, 0, None, None
        wins = sum(1 for v in vals if v > 0)
        return cnt, wins, round(wins / cnt * 100.0, 1), round(sum(vals) / cnt, 2)

    ev_cnt, lat_wins, lat_wr, lat_avg = _agg(matched_items, "dirRetLatest")
    _, _, _, raw_avg = _agg(matched_items, "rawRetLatest")
    d1_cnt, _, d1_wr, d1_avg = _agg(matched_items, "dirRet1")
    d3_cnt, _, d3_wr, d3_avg = _agg(matched_items, "dirRet3")
    d5_cnt, _, d5_wr, d5_avg = _agg(matched_items, "dirRet5")
    l_ev, _, l_wr, l_avg = _agg(long_items, "dirRetLatest")
    s_ev, _, s_wr, s_avg = _agg(short_items, "dirRetLatest")

    eval_rows = [
        x for x in matched_items
        if isinstance(x.get("backtest"), dict) and x["backtest"].get("dirRetLatest") is not None
    ]
    bm = benchmark or {}
    bm_ret_lat = bm.get("retLatest")
    alpha_lat: float | None = None
    beat_bm_rate: float | None = None
    if eval_rows and bm_ret_lat is not None:
        alphas: list[float] = []
        beat_cnt = 0
        for x in eval_rows:
            bt = x["backtest"]
            s_dir = 1.0 if bt.get("direction") == "long" else -1.0
            a_val = float(bt["dirRetLatest"]) - float(bm_ret_lat) * s_dir
            alphas.append(a_val)
            if a_val > 0:
                beat_cnt += 1
        alpha_lat = round(sum(alphas) / len(alphas), 2)
        beat_bm_rate = round(beat_cnt / len(alphas) * 100.0, 1)

    max_fav_vals = [
        float(x["backtest"]["maxFavorablePct"])
        for x in eval_rows
        if x["backtest"].get("maxFavorablePct") is not None
    ]
    avg_max_fav = round(sum(max_fav_vals) / len(max_fav_vals), 2) if max_fav_vals else None
    touched_profit2_rate = (
        round(sum(1 for v in max_fav_vals if v >= 2.0) / len(max_fav_vals) * 100.0, 1)
        if max_fav_vals else None
    )

    best_pick = None
    worst_pick = None
    latest_ref_date = ""
    if eval_rows:
        best_r = max(eval_rows, key=lambda x: float(x["backtest"]["dirRetLatest"]))
        worst_r = min(eval_rows, key=lambda x: float(x["backtest"]["dirRetLatest"]))
        best_pick = {
            "code": best_r["code"],
            "name": best_r["name"],
            "direction": best_r["backtest"]["direction"],
            "dirRetPct": best_r["backtest"]["dirRetLatest"],
        }
        worst_pick = {
            "code": worst_r["code"],
            "name": worst_r["name"],
            "direction": worst_r["backtest"]["direction"],
            "dirRetPct": worst_r["backtest"]["dirRetLatest"],
        }
        latest_ref_date = max(str(x["backtest"].get("latestDate") or "") for x in eval_rows)

    return {
        "backtestDate": backtest_date,
        "latestRefDate": latest_ref_date,
        "horizonUnit": horizon_unit,
        "totalMatched": len(matched_items),
        "evaluatedCount": ev_cnt,
        "longCount": len(long_items),
        "shortCount": len(short_items),
        "latestWinCount": lat_wins,
        "latestLossCount": max(0, ev_cnt - lat_wins),
        "latestWinRate": lat_wr,
        "avgDirRetLatest": lat_avg,
        "avgRawRetLatest": raw_avg,
        "d1Count": d1_cnt,
        "d1WinRate": d1_wr,
        "d1AvgRet": d1_avg,
        "d3Count": d3_cnt,
        "d3WinRate": d3_wr,
        "d3AvgRet": d3_avg,
        "d5Count": d5_cnt,
        "d5WinRate": d5_wr,
        "d5AvgRet": d5_avg,
        "longEvalCount": l_ev,
        "longWinRate": l_wr,
        "longAvgRet": l_avg,
        "shortEvalCount": s_ev,
        "shortWinRate": s_wr,
        "shortAvgRet": s_avg,
        "benchmarkName": bm.get("name", "加權指數") if bm else None,
        "benchmarkRetLatest": bm_ret_lat,
        "benchmarkRet1": bm.get("ret1"),
        "benchmarkRet3": bm.get("ret3"),
        "benchmarkRet5": bm.get("ret5"),
        "alphaLatest": alpha_lat,
        "beatBenchmarkRate": beat_bm_rate,
        "avgMaxFavPct": avg_max_fav,
        "touchedProfit2Rate": touched_profit2_rate,
        "bestPick": best_pick,
        "worstPick": worst_pick,
    }


def _classify_candle_pattern(o: float, h: float, l: float, c: float, prev_c: float) -> tuple[str, str]:
    rng = max(h - l, 1e-6)
    body = abs(c - o)
    upper = h - max(o, c)
    lower = min(o, c) - l
    body_ratio = body / rng
    up_ratio = upper / rng
    dn_ratio = lower / rng
    is_red = c > o
    is_green = c < o
    chg_pct = ((c - prev_c) / prev_c * 100.0) if prev_c > 0 else 0.0

    if body_ratio < 0.14:
        if dn_ratio >= 0.55:
            return "長下影十字（下檔承接）", "bull"
        if up_ratio >= 0.55:
            return "長上影十字（上檔遇壓）", "bear"
        return "十字星（多空觀望）", "neutral"
    if is_red:
        if body_ratio >= 0.72 and chg_pct >= 0.6:
            return "實體長紅K（多頭強攻）", "bull"
        if dn_ratio >= 0.42:
            return "帶長下影紅K（低接買盤）", "bull"
        if up_ratio >= 0.42:
            return "帶上影紅K（逢高獲利了結）", "neutral"
        return "紅K收漲（買盤佔優）", "bull"
    if is_green:
        if body_ratio >= 0.72 and chg_pct <= -0.6:
            return "實體長黑K（空方主導）", "bear"
        if up_ratio >= 0.42:
            return "帶長上影黑K（反彈受阻）", "bear"
        if dn_ratio >= 0.42:
            return "帶下影黑K（尾盤有撐）", "neutral"
        return "黑K收跌（賣壓偏重）", "bear"
    return "平盤整理K", "neutral"


_TAIEX_FMTQIK_CACHE: dict[str, dict[str, float]] = {}


def _lookup_taiex_turnover_ntd(date_str: str) -> float:
    """Lookup official TWSE daily turnover (NT$) for TAIEX on YYYY/MM/DD via FMTQIK."""
    d_norm = str(date_str or "").strip()[:10].replace("-", "/")
    if len(d_norm) != 10:
        return 0.0
    ym_key = d_norm[:7].replace("/", "")
    month_map = _TAIEX_FMTQIK_CACHE.get(ym_key)
    if month_map is None:
        month_map = {}
        try:
            import ssl as _ssl
            import urllib.request as _ureq
            url = f"https://www.twse.com.tw/rwd/zh/afterTrading/FMTQIK?response=json&date={ym_key}01"
            req = _ureq.Request(
                url,
                headers={"User-Agent": "Mozilla/5.0", "Accept": "application/json"},
            )
            ctx = _ssl.create_default_context()
            ctx.check_hostname = False
            ctx.verify_mode = _ssl.CERT_NONE
            with _ureq.urlopen(req, context=ctx, timeout=8) as resp:
                payload = json.loads(resp.read().decode("utf-8", errors="replace"))
            for row in (payload.get("data") or []):
                if not isinstance(row, list) or len(row) < 3:
                    continue
                roc_d = str(row[0]).strip().split("/")
                if len(roc_d) != 3:
                    continue
                y_ad = int(roc_d[0]) + 1911
                ad_key = f"{y_ad:04d}/{int(roc_d[1]):02d}/{int(roc_d[2]):02d}"
                amt_s = str(row[2]).replace(",", "").strip()
                amt_f = float(amt_s) if amt_s else 0.0
                if amt_f > 0:
                    month_map[ad_key] = amt_f
        except Exception:
            pass
        if month_map:
            _TAIEX_FMTQIK_CACHE[ym_key] = month_map
    return float(month_map.get(d_norm) or 0.0)


def analyze_market_index_detail(
    bars: list[dict[str, Any]],
    flagship_cfg: dict[str, Any],
    ma_configs: list[dict[str, Any]],
    sub_slots: list[dict[str, Any]],
    live_quote: dict[str, Any] | None,
    code: str,
    name: str,
    effective_tf: str,
    sensitivity: str = "normal",
) -> dict[str, Any]:
    """Build full real-data market diagnosis for TAIEX following main chart K timeframe."""
    if not bars or len(bars) < 3:
        return {
            "ok": False,
            "code": code,
            "name": name,
            "timeframe": effective_tf,
            "timeframeLabel": _TF_LABELS.get(effective_tf, effective_tf),
            "error": "大盤 K 線資料不足，暫無法產出分析",
        }

    is_minute_tf = effective_tf.endswith("m")
    short_bars = bars[-280:] if len(bars) > 280 else bars
    fs_detail: dict[str, Any] = {}
    sub_detail: dict[str, Any] = {}

    flags: dict[str, bool] = {}
    flags.update(compute_flagship_flags(short_bars, flagship_cfg, detail_out=fs_detail))
    bma_flags, bma_meta = compute_best_auto_ma_flags(bars, flagship_cfg)
    flags.update(bma_flags)
    sz_meta: dict[str, Any] = {}
    if bool(flagship_cfg.get("enableSystem", True) and flagship_cfg.get("enableStrikeZone", False)):
        sz_flags, sz_meta = compute_strike_zone_flags(short_bars, flagship_cfg, timeframe=effective_tf)
        flags.update(sz_flags)
    flags.update(compute_ma_flags(short_bars, ma_configs))
    flags.update(compute_subcharts_flags(short_bars, sub_slots, detail_out=sub_detail))

    all_mods, _ = _get_active_modules(flagship_cfg, ma_configs, sub_slots, only_active=False)

    last = bars[-1]
    lq = live_quote or {}
    c_val = float(last["close"])
    o_val = float(last["open"])
    h_val = float(last["high"])
    l_val = float(last["low"])
    v_val = float(last.get("volume") or 0.0)

    prev_c = 0.0
    if is_minute_tf:
        if lq.get("prevClose") and float(lq["prevClose"]) > 0:
            prev_c = float(lq["prevClose"])
        else:
            last_day = str(last["date"])[:10]
            for bp in reversed(bars[:-1]):
                if str(bp["date"])[:10] != last_day:
                    prev_c = float(bp["close"])
                    break
    if prev_c <= 0:
        prev_c = float(last.get("prevClose") or (bars[-2]["close"] if len(bars) >= 2 else c_val))
    chg = c_val - prev_c
    chg_pct = (chg / prev_c * 100.0) if prev_c > 0 else 0.0

    prev3_ret, ma20_bias, upper_sh = _calc_bar_momentum_context(short_bars)
    ai = evaluate_ai_recommendation(
        flags,
        all_mods,
        sensitivity=sensitivity,
        change_pct=chg_pct,
        candle_bearish=(c_val < o_val),
        candle_bullish=(c_val > o_val),
        prev3_ret_pct=prev3_ret,
        ma20_bias_pct=ma20_bias,
        upper_shadow_ratio=upper_sh,
    )

    closes = [float(b["close"]) for b in short_bars]
    n_s = len(closes)
    ma5 = _calc_sma(closes, n_s - 1, 5)
    ma10 = _calc_sma(closes, n_s - 1, 10)
    ma20 = _calc_sma(closes, n_s - 1, 20)
    ma60 = _calc_sma(closes, n_s - 1, 60)
    bias20 = round(((c_val - ma20) / ma20 * 100.0), 2) if (ma20 and ma20 > 0) else 0.0

    if ma5 and ma10 and ma20:
        if c_val > ma5 > ma10 > ma20:
            ma_align, ma_tone = "均線多頭排列（站上5/10/20MA）", "bull"
        elif c_val < ma5 < ma10 < ma20:
            ma_align, ma_tone = "均線空頭排列（跌破5/10/20MA）", "bear"
        elif c_val >= ma20:
            ma_align, ma_tone = "20MA之上震盪整理", "bull" if c_val >= ma5 else "neutral"
        else:
            ma_align, ma_tone = "20MA之下弱勢反覆", "bear" if c_val < ma5 else "neutral"
    else:
        ma_align, ma_tone = "短中均線暖身中", "neutral"

    candle_pat, candle_tone = _classify_candle_pattern(o_val, h_val, l_val, c_val, prev_c)
    vol_d = sub_detail.get("vol") or {}
    v_ratio = float(vol_d.get("ratio") or 0.0)
    vma1_v = float(vol_d.get("vma1") or 0.0)
    has_vol = v_val > 0 and vma1_v > 0

    if not has_vol:
        vol_state = "指數分K未揭示成交量" if is_minute_tf else "量能資料尚未更新"
        pv_verdict = "以大盤點位結構與旗艦動能為主"
        pv_tone = "bull" if chg > 0 else ("bear" if chg < 0 else "neutral")
    else:
        if v_ratio >= 1.3:
            vol_state = f"顯著放量（{v_ratio:.2f}x VMA）"
            if chg > 0:
                pv_verdict, pv_tone = "價漲量增 · 買盤積極追價", "bull"
            elif chg < 0:
                pv_verdict, pv_tone = "價跌量增 · 賣壓集中釋放", "bear"
            else:
                pv_verdict, pv_tone = "爆量收平 · 高檔/關鍵位換手", "neutral"
        elif v_ratio <= 0.72:
            vol_state = f"量能萎縮（{v_ratio:.2f}x VMA）"
            if chg > 0:
                pv_verdict, pv_tone = "價漲量縮 · 追價意願保守", "neutral"
            elif chg < 0:
                pv_verdict, pv_tone = "價跌量縮 · 殺盤力道趨緩", "neutral"
            else:
                pv_verdict, pv_tone = "量縮整理 · 等待方向表態", "neutral"
        else:
            vol_state = f"溫和量能（{v_ratio:.2f}x VMA）"
            if chg > 0:
                pv_verdict, pv_tone = "價漲量穩 · 多頭結構平穩", "bull"
            elif chg < 0:
                pv_verdict, pv_tone = "價跌量穩 · 偏弱震盪消化", "bear"
            else:
                pv_verdict, pv_tone = "價平量穩 · 區間均衡", "neutral"

    # --- Flagship Diagnostic Items ---
    trend_names = {
        1: ("1.強多區", "bull"),
        2: ("2.多回檔", "bull"),
        3: ("3.多反轉", "bear"),
        4: ("4.強空區", "bear"),
        5: ("5.空反彈", "bear"),
        6: ("6.空轉多", "bull"),
        7: ("7.糾結整理", "neutral"),
    }
    reso_labels = {
        "dwm": ("日週月大共振", "bull"),
        "dw": ("日週多方共振", "bull"),
        "d": ("單日河流多方", "bull"),
        "w": ("週級距支撐", "neutral"),
        "m": ("月級距支撐", "neutral"),
        "none": ("無多週期共振", "bear" if flags.get("river_bear") else "neutral"),
    }

    st_line = fs_detail.get("stLine", 0.0)
    st_dist = ((c_val - st_line) / st_line * 100.0) if st_line > 0 else 0.0
    st_status = (
        "剛翻多訊號" if fs_detail.get("stSigUp")
        else ("剛翻空訊號" if fs_detail.get("stSigDn")
              else ("多頭軌道支撐" if fs_detail.get("stTrend") == 1 else "空頭軌道壓制"))
    )
    st_tone = "bull" if fs_detail.get("stTrend") == 1 else "bear"

    bma_p = bma_meta.get("bestMaPeriod")
    bma_v = bma_meta.get("bestMaVal")
    if bma_p and bma_v:
        bma_above = bool(bma_meta.get("bestMaAbove"))
        bma_diff = float(bma_meta.get("bestMaDiffPct") or 0.0)
        bma_status = (
            f"剛上穿 MA={bma_p} ↑" if bma_meta.get("bestMaCrossUp")
            else (f"剛跌破 MA={bma_p}" if bma_meta.get("bestMaCrossDn")
                  else (f"站上 MA={bma_p} ↑" if bma_above else f"低於 MA={bma_p}"))
        )
        bma_tone = "bull" if bma_above else "bear"
        plat_txt = (
            f"高原({bma_meta.get('bestMaPlateauLow')}~{bma_meta.get('bestMaPlateauHigh')})"
            if bma_meta.get("bestMaPlateau")
            else "單點最佳"
        )
        bma_detail = (
            f"線值 {bma_v:,.1f} ({bma_diff:+.2f}%) · {plat_txt} · "
            f"勝率 {bma_meta.get('bestMaWinRate', 0):.1f}% · 報酬 {bma_meta.get('bestMaRetPct', 0):+.1f}%"
        )
    else:
        bma_status, bma_tone, bma_detail = "K棒不足無法計算", "neutral", "需更多歷史K棒完成回測優化"

    rv_bull = flags.get("river_bull", False)
    rv_bear = flags.get("river_bear", False)
    reso_lbl, reso_tone = reso_labels.get(fs_detail.get("resoType", "none"), ("盤整", "neutral"))
    rv_status = "雙河流多頭" if rv_bull else ("雙河流空頭" if rv_bear else "河道震盪")
    rv_tone = "bull" if rv_bull else ("bear" if rv_bear else "neutral")
    rv_detail = f"短河 {fs_detail.get('shortMid', 0):,.1f} / 長河 {fs_detail.get('longMid', 0):,.1f} · {reso_lbl}"

    tr_code = int(fs_detail.get("trendCode") or 7)
    tr_lbl, tr_tone = trend_names.get(tr_code, ("7.糾結整理", "neutral"))

    tgt_px = float(fs_detail.get("targetPrice") or 0.0)
    if flags.get("kdj_double_break"):
        kdj_status, kdj_tone = "雙重突破（對標+波段高）", "bull"
    elif tgt_px > 0 and c_val > tgt_px:
        kdj_status, kdj_tone = "站上對標壓力線（=買）", "bull"
    elif tgt_px > 0 and c_val <= tgt_px:
        kdj_status, kdj_tone = "處於對標壓力下方", "bear"
    else:
        kdj_status, kdj_tone = "波段轉折觀察中", "neutral"
    kdj_detail = f"K:{fs_detail.get('kVal', 0):.1f} D:{fs_detail.get('dVal', 0):.1f} J:{fs_detail.get('jVal', 0):.1f}" + (
        f" · 對標 {tgt_px:,.1f}" if tgt_px > 0 else ""
    )

    us_status = "US均線多頭排列" if flags.get("us_bull") else ("US均線空頭排列" if flags.get("us_bear") else "US均線交錯整理")
    us_tone = "bull" if flags.get("us_bull") else ("bear" if flags.get("us_bear") else "neutral")
    us_detail = f"短 {fs_detail.get('usShort', 0):,.1f} / 中 {fs_detail.get('usMed', 0):,.1f} / 長 {fs_detail.get('usLong', 0):,.1f}"

    if flags.get("wma_dist_bull"):
        wma_status, wma_tone = "極強多頭共振", "bull"
    elif flags.get("wma_cond_bull"):
        wma_status, wma_tone = "WMA/EMA多方共振", "bull"
    elif flags.get("wma_dist_bear"):
        wma_status, wma_tone = "極強空頭共振", "bear"
    elif flags.get("wma_cond_bear"):
        wma_status, wma_tone = "WMA/EMA空方共振", "bear"
    else:
        wma_status, wma_tone = "動能共振中性", "neutral"

    atr_tr = fs_detail.get("atrTrend", 1)
    atr_px = float(fs_detail.get("atrTrail") or 0.0)
    atr_dist = ((c_val - atr_px) / atr_px * 100.0) if atr_px > 0 else 0.0
    atr_status = "ATR動態軌道偏多" if atr_tr == 1 else "ATR動態軌道偏空"
    atr_tone = "bull" if atr_tr == 1 else "bear"
    atr_detail = f"防守軌道 {atr_px:,.1f} ({atr_dist:+.2f}%)"

    flagship_items = [
        {
            "key": "bestma",
            "name": "自動 最佳均線 (V44)",
            "status": bma_status,
            "detail": bma_detail,
            "tone": bma_tone,
            "highlight": True,
        },
        {
            "key": "st",
            "name": "SuperTrend 超級趨勢",
            "status": st_status,
            "detail": f"軌道 {st_line:,.1f} ({st_dist:+.2f}%)",
            "tone": st_tone,
        },
        {
            "key": "river",
            "name": "雙河流與多週期共振",
            "status": rv_status,
            "detail": rv_detail,
            "tone": rv_tone,
        },
        {
            "key": "trend",
            "name": "雙河流 7 大趨勢區塊",
            "status": tr_lbl,
            "detail": f"多週期：{reso_lbl}",
            "tone": tr_tone,
        },
        {
            "key": "kdj",
            "name": "KDJ 波段轉折",
            "status": kdj_status,
            "detail": kdj_detail,
            "tone": kdj_tone,
        },
        {
            "key": "us",
            "name": "US 濾波均線",
            "status": us_status,
            "detail": us_detail,
            "tone": us_tone,
        },
        {
            "key": "wma",
            "name": "WMA/EMA 動態共振",
            "status": wma_status,
            "detail": "濾波＋WMA/EMA 多重動能檢核",
            "tone": wma_tone,
        },
        {
            "key": "atr",
            "name": "ATR 動態追蹤軌道",
            "status": atr_status,
            "detail": atr_detail,
            "tone": atr_tone,
        },
    ]
    if sz_meta:
        sz_sig = sz_meta.get("szSig") or ""
        sz_side = sz_meta.get("szSide") or ""
        if sz_sig in ("B1", "B2"):
            sz_st, sz_tn = (f"▲{sz_sig}破底翻買訊" if sz_sig == "B1" else "▲B2回測買點"), "bull"
        elif sz_sig in ("S1", "S2"):
            sz_st, sz_tn = (f"▼{sz_sig}假突破賣訊" if sz_sig == "S1" else "▼S2反彈空點"), "bear"
        elif sz_side == "long":
            sz_st, sz_tn = f"多方打擊區 (1:{sz_meta.get('szRR')})", "bull"
        elif sz_side == "short":
            sz_st, sz_tn = f"空方打擊區 (1:{sz_meta.get('szRR')})", "bear"
        else:
            sz_st, sz_tn = f"邊界觀察 (位子 {sz_meta.get('szPosPct', 50)}%)", "neutral"
        sz_dtl = f"上 {sz_meta.get('szUpper'):,.1f} · 中 {sz_meta.get('szMid'):,.1f} · 下 {sz_meta.get('szLower'):,.1f}"
        if sz_side and sz_meta.get("szSL") is not None:
            sz_dtl += f" · SL {sz_meta.get('szSL'):,.1f}"
        flagship_items.append({
            "key": "strike_zone",
            "name": "大刻度邊界×打擊區",
            "status": sz_st,
            "detail": sz_dtl,
            "tone": sz_tn,
        })

    # --- Subchart Diagnostic Items (all 6) ---
    enabled_sub_types = {
        str(sl.get("type") or "")
        for sl in (sub_slots or DEFAULT_SUB_SLOTS)
        if sl.get("enabled", True)
    }

    macd_d = sub_detail.get("macd") or {}
    if flags.get("macd_golden"):
        macd_st, macd_tone = "黃金交叉轉多", "bull"
    elif flags.get("macd_death"):
        macd_st, macd_tone = "死亡交叉轉空", "bear"
    elif flags.get("macd_bull"):
        macd_st, macd_tone = "多方紅柱（DIF>DEA）", "bull"
    elif flags.get("macd_bear"):
        macd_st, macd_tone = "空方綠柱（DIF<DEA）", "bear"
    else:
        macd_st, macd_tone = "零軸附近整理", "neutral"
    macd_dtl = (
        f"DIF {macd_d.get('dif', 0):+.2f} · DEA {macd_d.get('dea', 0):+.2f} · "
        f"OSC {macd_d.get('osc', 0):+.2f} ({'擴大' if macd_d.get('oscRising') else '收斂'})"
    )

    rsi_d = sub_detail.get("rsi") or {}
    r1_v = float(rsi_d.get("r1", 50.0))
    r2_v = float(rsi_d.get("r2", 50.0))
    if flags.get("rsi_overbought"):
        rsi_st, rsi_tone = "超買警戒（>75）", "bear"
    elif flags.get("rsi_oversold"):
        rsi_st, rsi_tone = "超賣反彈區（<30）", "bull"
    elif flags.get("rsi_bull"):
        rsi_st, rsi_tone = "多方強勢（R1>50且>R2）", "bull"
    elif r1_v < 50.0 and r1_v < r2_v:
        rsi_st, rsi_tone = "空方弱勢（R1<50且<R2）", "bear"
    else:
        rsi_st, rsi_tone = "中軸震盪整理", "neutral"
    rsi_dtl = f"RSI短 {r1_v:.1f} · RSI長 {r2_v:.1f} {rsi_d.get('params', '')}"

    tw_d = sub_detail.get("tower") or {}
    if flags.get("tower_best_buy"):
        tw_st, tw_tone = "★最佳買點共振", "bull"
    elif flags.get("tower_flip_red"):
        tw_st, tw_tone = "由綠翻紅（轉多）", "bull"
    elif flags.get("tower_take_profit"):
        tw_st, tw_tone = "停利／清倉警戒", "bear"
    elif flags.get("tower_flip_green"):
        tw_st, tw_tone = "由紅翻綠（轉空）", "bear"
    elif flags.get("tower_red"):
        tw_st, tw_tone = f"多頭紅磚 · {tw_d.get('stateLabel', '')}", "bull"
    else:
        tw_st, tw_tone = f"空頭綠磚 · {tw_d.get('stateLabel', '')}", "bear"
    tw_dtl = f"MA短 {tw_d.get('maShort', 0):,.1f} / 趨勢MA {tw_d.get('maTrend', 0):,.1f} · {tw_d.get('params', '')}"

    bbp_d = sub_detail.get("bbp_rsi") or {}
    if flags.get("bbp_entry_buy"):
        bbp_st, bbp_tone = "多頭進場訊號", "bull"
    elif flags.get("bbp_common_buy"):
        bbp_st, bbp_tone = "共同買點增強", "bull"
    elif flags.get("bbp_sync_bull"):
        bbp_st, bbp_tone = "多頭共振（R1&BBP>50）", "bull"
    elif flags.get("bbp_exit_sell"):
        bbp_st, bbp_tone = "空頭進場訊號", "bear"
    else:
        bbp_st, bbp_tone = "多空力道拉鋸", "neutral"
    bbp_dtl = f"RSI-1 {bbp_d.get('rsi1', 50.0):.1f} · 縮放BBP {bbp_d.get('scaledBbp', 50.0):.1f} · {bbp_d.get('params', '')}"

    rs_d = sub_detail.get("rs_macd") or {}
    rs_conds = rs_d.get("activeConds") or []
    if flags.get("rsmacd_super_buy"):
        rs_st, rs_tone = "強力動能突破", "bull"
    elif flags.get("rsmacd_bull"):
        rs_st, rs_tone = "多頭動能觸發", "bull"
    elif flags.get("rsmacd_bear"):
        rs_st, rs_tone = "空頭動能觸發", "bear"
    else:
        rs_st, rs_tone = "動能中性整理", "neutral"
    rs_cond_str = f" · 觸發#{','.join(str(x) for x in rs_conds[:4])}" if rs_conds else ""
    rs_dtl = f"OSC {rs_d.get('osc', 0):+.2f} · 短R {rs_d.get('rsiShort', 50.0):.1f} / 長R {rs_d.get('rsiLong', 50.0):.1f}{rs_cond_str}"

    subchart_items = [
        {
            "key": "vol",
            "name": "成交量 (VOL)",
            "status": vol_state,
            "detail": pv_verdict,
            "tone": pv_tone,
            "enabledInChart": "vol" in enabled_sub_types,
        },
        {
            "key": "tower",
            "name": "寶塔線 (TOWER)",
            "status": tw_st,
            "detail": tw_dtl,
            "tone": tw_tone,
            "enabledInChart": "tower" in enabled_sub_types,
        },
        {
            "key": "bbp_rsi",
            "name": "牛熊力道 (BBP+RSI)",
            "status": bbp_st,
            "detail": bbp_dtl,
            "tone": bbp_tone,
            "enabledInChart": "bbp_rsi" in enabled_sub_types,
        },
        {
            "key": "macd",
            "name": "MACD 趨勢動能",
            "status": macd_st,
            "detail": macd_dtl,
            "tone": macd_tone,
            "enabledInChart": "macd" in enabled_sub_types,
        },
        {
            "key": "rsi",
            "name": "相對強弱 (RSI)",
            "status": rsi_st,
            "detail": rsi_dtl,
            "tone": rsi_tone,
            "enabledInChart": "rsi" in enabled_sub_types,
        },
        {
            "key": "rs_macd",
            "name": "RS-MACD 多空動能",
            "status": rs_st,
            "detail": rs_dtl,
            "tone": rs_tone,
            "enabledInChart": "rs_macd" in enabled_sub_types,
        },
        {
            "key": "exceed_charge",
            "name": "充能爆發 (EXCEED)",
            "status": (
                "▲高勝率買點" if flags.get("ec_high_win_buy")
                else ("◆高報酬進場" if flags.get("ec_high_ret_entry")
                else ("▼高勝率賣點" if flags.get("ec_high_win_sell")
                else ("●高報酬出場" if flags.get("ec_high_ret_exit")
                else ("強多動能" if flags.get("ec_strong_bull_mom") else "動能整理"))))
            ),
            "detail": f"動能 {(sub_detail.get('exceed_charge') or {}).get('mom', 0):+.2f} · 壓縮等級 {(sub_detail.get('exceed_charge') or {}).get('sqzLevel', 0)} · {(sub_detail.get('exceed_charge') or {}).get('params', '')}",
            "tone": (
                "bull" if any(flags.get(k, False) for k in ("ec_high_win_buy", "ec_high_ret_entry", "ec_strong_bull_mom"))
                else ("bear" if any(flags.get(k, False) for k in ("ec_high_win_sell", "ec_high_ret_exit")) else "neutral")
            ),
            "enabledInChart": "exceed_charge" in enabled_sub_types,
        },
        {
            "key": "kd_st_filter",
            "name": "KD/超級趨勢過濾",
            "status": (
                "▲建議買" if flags.get("kdst_buy_signal")
                else ("▼建議賣" if flags.get("kdst_sell_signal")
                else ("買進(1)" if flags.get("kdst_state_buy")
                else ("多回檔(2)" if flags.get("kdst_state_pullback_bull")
                else ("反彈(3)" if flags.get("kdst_state_rebound")
                else ("空(6)" if flags.get("kdst_state_bear") else "震盪整理")))))
            ),
            "detail": f"K {(sub_detail.get('kd_st_filter') or {}).get('k', 50):.1f} · D {(sub_detail.get('kd_st_filter') or {}).get('d', 50):.1f} · {(sub_detail.get('kd_st_filter') or {}).get('params', '')}",
            "tone": (
                "bull" if any(flags.get(k, False) for k in ("kdst_buy_signal", "kdst_state_buy", "kdst_trend_bull"))
                else ("bear" if any(flags.get(k, False) for k in ("kdst_sell_signal", "kdst_state_bear", "kdst_trend_bear")) else "neutral")
            ),
            "enabledInChart": "kd_st_filter" in enabled_sub_types,
        },
    ]

    all_items = flagship_items + subchart_items
    bull_cnt = sum(1 for x in all_items if x["tone"] == "bull")
    bear_cnt = sum(1 for x in all_items if x["tone"] == "bear")
    neu_cnt = len(all_items) - bull_cnt - bear_cnt

    score = ai["aiScore"]
    if score >= 50:
        stance_label, stance_tone = "強勢多頭格局", "bull"
        strategy_note = "多數旗艦與副圖指標共振偏多，順勢聚焦「多方 30 檔」強勢領漲族群，防守點參考自動最佳均線與 SuperTrend 支撐。"
    elif score >= 18:
        stance_label, stance_tone = "溫和偏多震盪", "bull"
        strategy_note = "大盤維持偏多結構但仍有部分指標待補量跟進，宜採拉回不破關鍵均線分批承接，優先篩選多方高分股。"
    elif score <= -50:
        stance_label, stance_tone = "弱勢空頭主導", "bear"
        strategy_note = "旗艦與副圖動能同步轉弱，大盤處於空方壓制區，宜嚴控持股水位並避開「空方 30 檔」破線弱勢股。"
    elif score <= -18:
        stance_label, stance_tone = "偏空承壓整理", "bear"
        strategy_note = "大盤短線承壓於關鍵壓力與空方軌道下方，操作以反彈檢視減碼或避險為主，待量能與寶塔/ST翻多再轉積極。"
    else:
        stance_label, stance_tone = "多空拉鋸盤整", "neutral"
        strategy_note = "旗艦與副圖指標訊號分歧，盤面偏向個股輪動表現，建議採強弱分明策略：做多看多方前段班、避開空方破線股。"

    bullets = [
        f"價量型態：{candle_pat}，{pv_verdict}；{ma_align}（20MA乖離 {bias20:+.2f}%）。",
        f"最佳均線與主圖：{bma_status}（{bma_detail}）；SuperTrend {st_status}（{st_line:,.1f}）、雙河流 {rv_status}。",
        f"副圖動能共識：寶塔線「{tw_st}」、牛熊力道「{bbp_st}」、MACD「{macd_st}」、RSI「{rsi_st}」。",
        f"綜合研判：共 {bull_cnt} 項偏多 / {bear_cnt} 項偏空 / {neu_cnt} 項中性（AI 評分 {score:+d}）。",
    ]

    amt_val = float(last.get("amount") or 0.0)
    if amt_val <= 0 and str(code).upper() == "TAIEX":
        amt_val = _lookup_taiex_turnover_ntd(str(last.get("date") or ""))
    xq_amt_billion: float | None = None
    if str(code).upper() == "TAIEX" and live_quote and live_quote.get("source") == "xq_dde":
        xq_v = float(live_quote.get("volume") or 0.0)
        if xq_v > 0:
            xq_amt_billion = round(xq_v / 10000.0, 2)
    return {
        "ok": True,
        "code": code,
        "name": name,
        "timeframe": effective_tf,
        "timeframeLabel": _TF_LABELS.get(effective_tf, effective_tf),
        "lastDate": last["date"],
        "price": round(c_val, 2),
        "prevClose": round(prev_c, 2),
        "change": round(chg, 2),
        "changePct": round(chg_pct, 2),
        "open": round(o_val, 2),
        "high": round(h_val, 2),
        "low": round(l_val, 2),
        "volume": int(round(v_val)),
        "amount": amt_val,
        "amountBillion": round(amt_val / 1e8, 2) if amt_val > 0 else None,
        "xqAmountBillion": xq_amt_billion,
        "priceVolume": {
            "candlePattern": candle_pat,
            "candleTone": candle_tone,
            "volState": vol_state,
            "volRatio": v_ratio,
            "hasVolume": has_vol,
            "priceVolVerdict": pv_verdict,
            "priceVolTone": pv_tone,
            "maAlignment": ma_align,
            "maTone": ma_tone,
            "bias20Pct": bias20,
            "ma5": round(ma5, 2) if ma5 is not None else None,
            "ma10": round(ma10, 2) if ma10 is not None else None,
            "ma20": round(ma20, 2) if ma20 is not None else None,
            "ma60": round(ma60, 2) if ma60 is not None else None,
        },
        "bestAutoMA": bma_meta,
        "flagshipItems": flagship_items,
        "subchartItems": subchart_items,
        "summary": {
            "aiScore": score,
            "aiAction": ai["aiAction"],
            "aiLabel": ai["aiLabel"],
            "stanceLabel": stance_label,
            "stanceTone": stance_tone,
            "bullCount": bull_cnt,
            "bearCount": bear_cnt,
            "neutralCount": neu_cnt,
            "bullets": bullets,
            "strategyNote": strategy_note,
        },
    }


def _resolve_screener_quotes_via_gateway(
    pairs: list[tuple[str, str]],
    base_quotes: dict[str, dict[str, Any]] | None,
    mis_batch_fetcher: Any,
    dde_quotes: dict[str, dict[str, Any]] | None,
    allow_live_fetch: bool = True,
) -> dict[str, dict[str, Any]]:
    """Resolve and validate screener quotes through the unified Data Gateway (P1 XQ -> P2 MIS -> P3 Yahoo -> P4 EOD)."""
    bridge_dir = str(Path(__file__).resolve().parent.parent / "bridge")
    if bridge_dir not in sys.path:
        sys.path.insert(0, bridge_dir)
    from data_gateway import fetch_cnyes_live_batch, fetch_yahoo_live_batch, resolve_quotes_batch

    mis_map: dict[str, dict[str, Any]] = {}
    cnyes_map: dict[str, dict[str, Any]] = {}
    yf_map: dict[str, dict[str, Any]] = {}
    if allow_live_fetch and pairs:
        tw_pairs = [
            (c, m) for c, m in pairs
            if m not in ("global", "fut") and not is_global_symbol(c, m)
        ]
        if callable(mis_batch_fetcher) and tw_pairs:
            try:
                mis_map = mis_batch_fetcher(tw_pairs) or {}
            except Exception:  # noqa: BLE001
                mis_map = {}
        # 盤中與盤後若 P1(XQ)+P2(MIS) 今日收盤覆蓋不足，依序啟用 P2 鉅亨網 → P3 Yahoo v8 補齊今日最新K線收盤價
        now_tw = dt.datetime.now(dt.timezone(dt.timedelta(hours=8)))
        tw_today = now_tw.strftime("%Y/%m/%d")
        hhmm = now_tw.hour * 100 + now_tw.minute
        if now_tw.weekday() < 5 and hhmm >= 900 and tw_pairs:
            dde = dde_quotes or {}
            missing_p2 = [
                (c, m) for c, m in tw_pairs
                if not (c in dde and str(dde[c].get("date") or "") >= tw_today)
                and not (c in mis_map and str(mis_map[c].get("date") or "") >= tw_today)
            ]
            if missing_p2:
                try:
                    cnyes_map = fetch_cnyes_live_batch(missing_p2[:100]) or {}
                except Exception:  # noqa: BLE001
                    cnyes_map = {}
            missing_yf = [
                (c, m) for c, m in missing_p2
                if not (c in cnyes_map and str(cnyes_map[c].get("date") or "") >= tw_today)
            ][:40]
            if missing_yf:
                yf_map = fetch_yahoo_live_batch(missing_yf, require_today_date=tw_today, max_workers=8)

    resolved = resolve_quotes_batch(
        symbols=pairs,
        dde_quotes=dde_quotes,
        cnyes_quotes=cnyes_map,
        mis_quotes=mis_map,
        yahoo_quotes=yf_map,
        snap_quotes=base_quotes,
        require_today=False,
    )
    out = dict(base_quotes or {})
    out.update(resolved)
    return out


def run_investment_report(
    req_body: dict[str, Any],
    live_quotes: dict[str, dict[str, Any]],
    cache_dir: Path,
    data_dir: Path,
    taifex_intraday_fetcher: Any = None,
    intraday_ticks_getter: Any = None,
    mis_batch_fetcher: Any = None,
    dde_quotes: dict[str, dict[str, Any]] | None = None,
) -> dict[str, Any]:
    """Generate real-time TAIEX multi-indicator investment report + AI Top 30 Bull & Top 30 Bear picks."""
    t0 = time.perf_counter()
    main_tf = str(req_body.get("mainTimeframe") or "1D").strip()
    effective_tf = main_tf if main_tf in _SUPPORTED_TFS else "1D"
    is_minute_tf = effective_tf.endswith("m")
    interval_min = int(effective_tf[:-1]) if is_minute_tf and effective_tf[:-1].isdigit() else 0

    # 長線保護短線（多週期同步達標濾網）
    req_mtf_enabled = bool(req_body.get("mtfProtectEnabled", False))
    req_mtf_tf = str(req_body.get("mtfProtectTf") or "auto").strip()
    eligible_htfs = _eligible_mtf_protect_tfs(effective_tf)
    effective_mtf_tf = ""
    if req_mtf_enabled and eligible_htfs:
        effective_mtf_tf = req_mtf_tf if req_mtf_tf in eligible_htfs else eligible_htfs[0]
    force_run = bool(req_body.get("force", False))

    flagship_cfg = req_body.get("flagshipCfg") or DEFAULT_FLAGSHIP_CFG
    ma_configs = req_body.get("maConfigs") or DEFAULT_MA_CONFIGS
    sub_slots = req_body.get("subSlots") or DEFAULT_SUB_SLOTS
    ai_only_active = bool(req_body.get("aiOnlyActiveModules", True))
    sensitivity = str(req_body.get("aiSensitivity") or "normal")
    exclude_etf = bool(req_body.get("excludeEtf", False))
    custom_symbols = req_body.get("symbols") or []
    backtest_date = _normalize_backtest_date(req_body.get("backtestDate") or req_body.get("baseDate"))
    conditions = [str(c) for c in (req_body.get("conditions") or []) if c in SCREENER_CONDITION_LABELS]
    match_logic = "OR" if str(req_body.get("matchLogic") or "AND").upper() == "OR" else "AND"
    try:
        req_top_n = int(req_body.get("topN") or 30)
    except (TypeError, ValueError):
        req_top_n = 30
    top_n = req_top_n if req_top_n in (10, 20, 30, 50) else max(10, min(50, req_top_n))

    try:
        req_scan_limit = int(req_body.get("scanLimit") or 0)
    except (TypeError, ValueError):
        req_scan_limit = 0
    default_pool_limit = (220 if top_n >= 50 else 180) if not is_minute_tf else (180 if top_n >= 50 else 140)
    if req_scan_limit in (180, 300, 500):
        pool_limit = req_scan_limit if not is_minute_tf else min(req_scan_limit, 240)
    elif req_scan_limit > 0:
        pool_limit = max(140, min(500, req_scan_limit)) if not is_minute_tf else max(120, min(240, req_scan_limit))
    else:
        pool_limit = default_pool_limit

    cond_sig = ",".join(sorted(conditions))
    cache_key = f"{effective_tf}|{ai_only_active}|{sensitivity}|{exclude_etf}|{backtest_date}|{match_logic}|{cond_sig}|{top_n}|{pool_limit}"
    if not force_run:
        with _INVEST_REPORT_LOCK:
            hit = _INVEST_REPORT_CACHE.get(cache_key)
            if hit and (time.monotonic() - hit[0]) < _INVEST_REPORT_TTL_SEC:
                return hit[1]

    # 以全市場（上市 / 上櫃 / ETF，可排除ETF）均衡抽樣高活躍與動能領漲領跌股；回測時自動結合基準日全市場行情
    stock_targets, universe_count = _resolve_all_tw_market_targets(
        live_quotes=live_quotes or {},
        custom_symbols=custom_symbols,
        exclude_etf=exclude_etf,
        limit=pool_limit,
        is_backtest=bool(backtest_date),
        backtest_date=backtest_date,
        cache_dir=cache_dir,
    )

    # 統一經由 Data Gateway 檢核並依優先序取用報價（P1 XQ -> P2 MIS -> P3 Yahoo -> P4 收盤快照）
    rep_pairs: list[tuple[str, str]] = [("TAIEX", "idx"), ("TPEx", "idx"), ("FITXN*1", "fut")]
    rep_pairs.extend((t["code"], t["market"]) for t in stock_targets)
    effective_quotes: dict[str, Any] = _resolve_screener_quotes_via_gateway(
        pairs=rep_pairs,
        base_quotes=live_quotes,
        mis_batch_fetcher=mis_batch_fetcher,
        dde_quotes=dde_quotes,
        allow_live_fetch=True,
    )

    def _load_bars_for(code: str, market: str) -> list[dict[str, Any]]:
        lq = None if backtest_date else effective_quotes.get(code)
        if is_minute_tf:
            ticks = None if backtest_date else (intraday_ticks_getter(code) if callable(intraday_ticks_getter) else None)
            bars_m = load_symbol_minute_bars(
                code, market, interval_min, data_dir, lq, ticks, taifex_intraday_fetcher
            )
            if backtest_date:
                bars_m = [b for b in bars_m if str(b.get("date") or "")[:10] <= backtest_date]
            return bars_m
        daily = load_symbol_daily_bars(code, market, cache_dir, data_dir, lq)
        if backtest_date:
            daily = [b for b in daily if str(b.get("date") or "")[:10] <= backtest_date]
        if effective_tf == "1W":
            return _aggregate_weekly(daily)
        if effective_tf == "1M":
            return _aggregate_monthly(daily)
        return daily

    # 平行載入 TAIEX + 100 檔台股 K 線
    all_load_jobs: list[tuple[str, str]] = [("TAIEX", "idx")] + [(t["code"], t["market"]) for t in stock_targets]
    bars_by_code: dict[str, list[dict[str, Any]]] = {}

    def _load_job(pair: tuple[str, str]) -> tuple[str, list[dict[str, Any]]]:
        return pair[0], _load_bars_for(pair[0], pair[1])

    with concurrent.futures.ThreadPoolExecutor(max_workers=14) as ex:
        for c, b_list in ex.map(_load_job, all_load_jobs):
            if len(b_list) >= 3:
                bars_by_code[c] = b_list

    # 1. 大盤 TAIEX 深度多空診斷
    taiex_bars = bars_by_code.get("TAIEX") or []
    market_report = analyze_market_index_detail(
        bars=taiex_bars,
        flagship_cfg=flagship_cfg,
        ma_configs=ma_configs,
        sub_slots=sub_slots,
        live_quote=None if backtest_date else effective_quotes.get("TAIEX"),
        code="TAIEX",
        name="加權指數",
        effective_tf=effective_tf,
        sensitivity=sensitivity,
    )

    # 跨市場即時／基準日參考（櫃買指數 TPEx / 台指期近全 FITXN*1，含成交金額與口數）
    def _lookup_peer_bar(p_code_arg: str, target_d: str) -> dict[str, Any] | None:
        safe_p = re.sub(r"[^A-Za-z0-9._-]", "_", p_code_arg)
        best_bar: dict[str, Any] | None = None
        for fp in (data_dir / f"{safe_p}.json", cache_dir / f"{safe_p}.json"):
            if not fp.exists():
                continue
            try:
                kd = json.loads(fp.read_text(encoding="utf-8")).get("klineData") or []
                if not kd:
                    continue
                if target_d:
                    cand = [b for b in kd if str(b.get("date") or "")[:10] <= target_d]
                    bar_hit = cand[-1] if cand else None
                else:
                    bar_hit = kd[-1]
                if bar_hit and (best_bar is None or str(bar_hit.get("date") or "") > str(best_bar.get("date") or "")):
                    best_bar = bar_hit
            except Exception:  # noqa: BLE001
                continue
        return best_bar

    taiex_latest_bar = _lookup_peer_bar("TAIEX", "")
    latest_open_mkt_date = str((taiex_latest_bar or {}).get("date") or "")[:10]
    ref_mkt_date = str(market_report.get("lastDate") or "")[:10] or backtest_date
    is_latest_session = (not backtest_date) or (bool(latest_open_mkt_date) and backtest_date >= latest_open_mkt_date)
    peers: list[dict[str, Any]] = []

    # 1) 櫃買指數 TPEx（與大盤基準日 ref_mkt_date 對齊）
    tpex_q = None if backtest_date else effective_quotes.get("TPEx")
    tpex_bar = _lookup_peer_bar("TPEx", ref_mkt_date)
    tpex_px = tpex_prev = 0.0
    tpex_vol = 0
    tpex_amt_b: float | None = None
    tpex_xq_amt_b: float | None = None
    tpex_date = ref_mkt_date
    if tpex_q and tpex_q.get("price") is not None and float(tpex_q["price"]) > 0:
        tpex_px = float(tpex_q["price"])
        tpex_prev = float(tpex_q.get("prevClose") or 0)
        tpex_vol = int(round(float(tpex_q.get("volume") or 0)))
        if tpex_q.get("source") == "xq_dde" and tpex_vol > 0:
            tpex_xq_amt_b = round(tpex_vol / 10000.0, 2)
        if tpex_bar and str(tpex_bar.get("date") or "")[:10] >= ref_mkt_date and float(tpex_bar.get("amount") or 0) > 0:
            tpex_amt_b = round(float(tpex_bar["amount"]) / 1e8, 2)
            tpex_date = str(tpex_bar.get("date") or "")[:10]
        elif float(tpex_q.get("amount") or 0) > 0:
            tpex_amt_b = round(float(tpex_q["amount"]) / 1e8, 2)
        elif tpex_xq_amt_b is not None:
            tpex_amt_b = tpex_xq_amt_b
    elif tpex_bar and float(tpex_bar.get("close") or 0) > 0:
        tpex_px = float(tpex_bar["close"])
        tpex_prev = float(tpex_bar.get("prevClose") or 0)
        tpex_vol = int(round(float(tpex_bar.get("volume") or 0)))
        tpex_date = str(tpex_bar.get("date") or "")[:10]
        if float(tpex_bar.get("amount") or 0) > 0:
            tpex_amt_b = round(float(tpex_bar["amount"]) / 1e8, 2)
    if tpex_px > 0:
        tpex_chg = (tpex_px - tpex_prev) if tpex_prev > 0 else 0.0
        tpex_pct = (tpex_chg / tpex_prev * 100.0) if tpex_prev > 0 else 0.0
        peers.append({
            "code": "TPEx",
            "name": "櫃買指數",
            "market": "idx",
            "date": tpex_date,
            "price": round(tpex_px, 2),
            "change": round(tpex_chg, 2),
            "changePct": round(tpex_pct, 2),
            "volume": tpex_vol if tpex_vol > 0 else None,
            "amountBillion": tpex_amt_b,
            "xqAmountBillion": tpex_xq_amt_b,
        })

    # 2) 台指期近全 FITXN*1：嚴格對齊大盤開盤基準日 ref_mkt_date（避免夜盤跨休假日結算日順延覆蓋掉同基準日日盤收盤資料）
    fut_q = effective_quotes.get("FITXN*1") if is_latest_session else None
    fut_q_date = str((fut_q or {}).get("date") or "")[:10]
    fut_same_bar = _lookup_peer_bar("FITXN*1", ref_mkt_date)
    fut_latest_bar = _lookup_peer_bar("FITXN*1", "") if is_latest_session else None

    def _build_fut_peer(label: str, f_date: str, f_px: float, f_prev: float, f_vol: int, is_night: bool = False) -> dict[str, Any]:
        f_chg = (f_px - f_prev) if f_prev > 0 else 0.0
        f_pct = (f_chg / f_prev * 100.0) if f_prev > 0 else 0.0
        f_amt_b = round(f_px * 200.0 * f_vol / 1e8, 2) if (f_vol > 0 and f_px > 0) else None
        return {
            "code": "FITXN*1",
            "name": label,
            "market": "fut",
            "isNight": is_night,
            "date": f_date,
            "price": round(f_px, 2),
            "change": round(f_chg, 2),
            "changePct": round(f_pct, 2),
            "volume": f_vol if f_vol > 0 else None,
            "amountBillion": f_amt_b,
            "xqAmountBillion": None,
        }

    # 主「台指期近全」對齊 ref_mkt_date（盤中若 live quote 日期正等於 ref_mkt_date 則用即時；否則取同日收盤 K 棒）
    if fut_q and fut_q_date == ref_mkt_date and float(fut_q.get("price") or 0) > 0:
        peers.append(_build_fut_peer(
            f"台指期近全({ref_mkt_date[5:]})" if len(ref_mkt_date) >= 10 else "台指期近全",
            ref_mkt_date,
            float(fut_q["price"]),
            float(fut_q.get("prevClose") or 0),
            int(round(float(fut_q.get("volume") or 0))),
            is_night=False,
        ))
    elif fut_same_bar and float(fut_same_bar.get("close") or 0) > 0:
        sb_date = str(fut_same_bar.get("date") or "")[:10]
        peers.append(_build_fut_peer(
            f"台指期近全({sb_date[5:]})" if len(sb_date) >= 10 else "台指期近全",
            sb_date,
            float(fut_same_bar["close"]),
            float(fut_same_bar.get("prevClose") or 0),
            int(round(float(fut_same_bar.get("volume") or 0))),
            is_night=False,
        ))

    # 若為最新交易日（含未設基準日或基準日設為最新交易日／休假日），且已有盤後夜盤（結算日順延 > ref_mkt_date），
    # 顯示日期一律標示實際交易日 ref_mkt_date（例如 12/24 夜盤），避免顯示尚未到來的未來日期
    if is_latest_session:
        night_disp_date = ref_mkt_date if len(ref_mkt_date) >= 10 else ""
        night_lbl = f"台指期夜盤({night_disp_date[5:]})" if night_disp_date else "台指期夜盤"
        if fut_q and fut_q_date > ref_mkt_date and float(fut_q.get("price") or 0) > 0:
            peers.append(_build_fut_peer(
                night_lbl,
                night_disp_date or fut_q_date,
                float(fut_q["price"]),
                float(fut_q.get("prevClose") or 0),
                int(round(float(fut_q.get("volume") or 0))),
                is_night=True,
            ))
        elif fut_latest_bar and str(fut_latest_bar.get("date") or "")[:10] > ref_mkt_date and float(fut_latest_bar.get("close") or 0) > 0:
            lb_date = str(fut_latest_bar.get("date") or "")[:10]
            peers.append(_build_fut_peer(
                night_lbl,
                night_disp_date or lb_date,
                float(fut_latest_bar["close"]),
                float(fut_latest_bar.get("prevClose") or 0),
                int(round(float(fut_latest_bar.get("volume") or 0))),
                is_night=True,
            ))
    market_report["peers"] = peers

    # 2. AI 掃描台股池並產生不重複「多方 30 檔」與「空方 30 檔」
    active_mods, active_mod_labels = _get_active_modules(flagship_cfg, ma_configs, sub_slots, ai_only_active)
    need_bestma = "bestma" in active_mods
    need_strike_zone = ("strike_zone" in active_mods) or any(c.startswith("sz_") for c in conditions)
    evaluated: list[dict[str, Any]] = []
    up_cnt = down_cnt = flat_cnt = 0
    bullish_cnt = bearish_cnt = neutral_cnt = 0

    for sym in stock_targets:
        code = sym["code"]
        bars = bars_by_code.get(code)
        if not bars:
            continue
        short_bars = bars[-280:] if len(bars) > 280 else bars
        flags: dict[str, bool] = {}
        flags.update(compute_flagship_flags(short_bars, flagship_cfg))
        bma_meta: dict[str, Any] = {}
        if need_bestma:
            bma_flags, bma_meta = compute_best_auto_ma_flags(bars[-750:] if len(bars) > 750 else bars, flagship_cfg)
            flags.update(bma_flags)
        if need_strike_zone:
            sz_flags_ir, _ = compute_strike_zone_flags(short_bars, flagship_cfg, timeframe=effective_tf)
            flags.update(sz_flags_ir)
        flags.update(compute_ma_flags(short_bars, ma_configs))
        flags.update(compute_anti_chase_flags(short_bars))
        flags.update(compute_subcharts_flags(short_bars, sub_slots))

        last = bars[-1]
        lq = effective_quotes.get(code) or {}
        price = float(last["close"])
        open_p = float(last["open"])
        prev_c = 0.0
        if is_minute_tf:
            if lq.get("prevClose") and float(lq["prevClose"]) > 0:
                prev_c = float(lq["prevClose"])
            else:
                last_day = str(last["date"])[:10]
                for bp in reversed(bars[:-1]):
                    if str(bp["date"])[:10] != last_day:
                        prev_c = float(bp["close"])
                        break
        if prev_c <= 0:
            prev_c = float(last.get("prevClose") or (bars[-2]["close"] if len(bars) >= 2 else price))
        chg = price - prev_c
        pct = (chg / prev_c * 100.0) if prev_c > 0 else 0.0

        prev3_ret, ma20_bias, upper_sh = _calc_bar_momentum_context(short_bars)
        vol_r20 = _calc_vol_ratio_20(short_bars)
        taiex_above_20_inv: bool | None = None
        if len(taiex_bars) >= 20:
            t_ma20_inv = sum(float(x["close"]) for x in taiex_bars[-20:]) / 20.0
            taiex_above_20_inv = float(taiex_bars[-1]["close"]) >= t_ma20_inv
        ai = evaluate_ai_recommendation(
            flags,
            active_mods,
            sensitivity=sensitivity,
            change_pct=pct,
            candle_bearish=(price < open_p),
            candle_bullish=(price > open_p),
            prev3_ret_pct=prev3_ret,
            ma20_bias_pct=ma20_bias,
            upper_shadow_ratio=upper_sh,
            vol_ratio_20=vol_r20,
            taiex_above_ma20=taiex_above_20_inv,
        )
        trade_advice = _evaluate_trade_advice_signal(short_bars, flags, active_mods, ai)
        cond_matched_keys: list[str] = []
        cond_matched_labels: list[str] = []
        cond_ok = False
        if conditions:
            cond_matched_keys = [c for c in conditions if flags.get(c, False)]
            cond_matched_labels = [SCREENER_CONDITION_LABELS[c] for c in cond_matched_keys]
            cond_ok = (len(cond_matched_labels) == len(conditions)) if match_logic == "AND" else (len(cond_matched_labels) > 0)

        if chg > 0:
            up_cnt += 1
        elif chg < 0:
            down_cnt += 1
        else:
            flat_cnt += 1

        if ai["aiScore"] > 0:
            bullish_cnt += 1
        elif ai["aiScore"] < 0:
            bearish_cnt += 1
        else:
            neutral_cnt += 1

        evaluated.append({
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
            "bestMaPeriod": bma_meta.get("bestMaPeriod"),
            "belowBestMa": bool(flags.get("bestma_below", False)),
            "tradeAdvice": trade_advice,
            "condOk": cond_ok,
            "matchedConditionKeys": cond_matched_keys,
            "matchedConditions": cond_matched_labels,
        })

    # 嚴格多空分流：多方清單僅收錄 AI 正分且未重挫、未跌破最佳均線之真多方股（最多 top_n 檔），絕不硬塞跌停或破線股
    bull_candidates = [
        x for x in evaluated
        if x["aiScore"] > 0
        and x["changePct"] > -3.5
        and not (need_bestma and x["belowBestMa"])
    ]
    bull_sorted = sorted(
        bull_candidates,
        key=lambda x: (-x["aiScore"], -x["changePct"], -len(x["bullTags"]), -x["volume"]),
    )
    bull_top30 = bull_sorted[:top_n]
    bull_codes = {x["code"] for x in bull_top30}

    # 空方清單僅收錄 AI 負分且未急漲之真弱勢/空方股（最多 top_n 檔），與多方完全不重複
    bear_candidates = [
        x for x in evaluated
        if x["code"] not in bull_codes
        and x["aiScore"] < 0
        and x["changePct"] < 3.5
    ]
    bear_sorted = sorted(
        bear_candidates,
        key=lambda x: (x["aiScore"], x["changePct"], -len(x["bearTags"]), -x["volume"]),
    )
    bear_top30 = bear_sorted[:top_n]

    # 即時智慧選股（多空全選各前 top_n 檔：與 realtime_ai 同步，含 AI 買/賣訊號與投資建議買進/反彈/賣出/出清）
    rt_bull_candidates = [
        x for x in evaluated
        if (x["aiAction"] in ("strong_buy", "buy") or (x.get("tradeAdvice") or {}).get("key") in ("buy", "rebound"))
    ]
    realtime_bull_top30 = sorted(
        rt_bull_candidates,
        key=lambda x: (
            0 if (x.get("tradeAdvice") or {}).get("key") == "buy" else (1 if x["aiAction"] == "strong_buy" else 2),
            -x["aiScore"],
            -x["changePct"],
            -x["volume"],
        ),
    )[:top_n]

    rt_bear_candidates = [
        x for x in evaluated
        if (x["aiAction"] in ("strong_sell", "sell") or (x.get("tradeAdvice") or {}).get("key") in ("sell", "clear"))
    ]
    realtime_bear_top30 = sorted(
        rt_bear_candidates,
        key=lambda x: (
            0 if (x.get("tradeAdvice") or {}).get("key") == "clear" else (1 if x["aiAction"] == "strong_sell" else 2),
            x["aiScore"],
            x["changePct"],
            -x["volume"],
        ),
    )[:top_n]

    # 條件勾選（僅當使用者有勾選條件時才產出多／空各前 top_n 檔；未勾選則為空且不顯示）
    # 綜合考量：條件命中數 + AI評分(60%) + 主圖綜合建議評分(40%) + 當日動能，避免強勢漲停股因短線乖離扣分而被無量微漲股擠出前 top_n
    custom_bull_top30: list[dict[str, Any]] = []
    custom_bear_top30: list[dict[str, Any]] = []
    if conditions:
        cond_hits = [x for x in evaluated if x.get("condOk")]
        def _custom_bull_rank(x: dict[str, Any]) -> tuple[Any, ...]:
            ta_sc = float((x.get("tradeAdvice") or {}).get("score") or 50.0)
            pct_boost = min(15.0, max(-10.0, float(x.get("changePct") or 0.0) * 1.5))
            comp = float(x["aiScore"]) * 0.6 + ta_sc * 0.4 + pct_boost
            return (-len(x.get("matchedConditions") or []), -round(comp, 2), -x["changePct"], -x["volume"])

        def _custom_bear_rank(x: dict[str, Any]) -> tuple[Any, ...]:
            ta_sc = float((x.get("tradeAdvice") or {}).get("score") or 50.0)
            pct_boost = min(15.0, max(-10.0, -float(x.get("changePct") or 0.0) * 1.5))
            comp = -float(x["aiScore"]) * 0.6 + (100.0 - ta_sc) * 0.4 + pct_boost
            return (-len(x.get("matchedConditions") or []), -round(comp, 2), x["changePct"], -x["volume"])

        def _custom_side(x: dict[str, Any]) -> str:
            mkeys = x.get("matchedConditionKeys") or []
            has_b = any(c not in _BEAR_SCREENER_CONDITIONS and c not in _NEUTRAL_SCREENER_CONDITIONS for c in mkeys)
            has_s = any(c in _BEAR_SCREENER_CONDITIONS for c in mkeys)
            if has_b and not has_s:
                return "bull"
            if has_s and not has_b:
                return "bear"
            return "bull" if (x["aiScore"] > 0 or (x["aiScore"] == 0 and x["changePct"] >= 0)) else "bear"

        custom_bull_top30 = sorted(
            [x for x in cond_hits if _custom_side(x) == "bull"],
            key=_custom_bull_rank,
        )[:top_n]
        custom_bear_top30 = sorted(
            [x for x in cond_hits if _custom_side(x) == "bear"],
            key=_custom_bear_rank,
        )[:top_n]

    elapsed_ms = round((time.perf_counter() - t0) * 1000.0, 1)
    now_tw = dt.datetime.now(dt.timezone(dt.timedelta(hours=8))).strftime("%H:%M:%S")
    result = {
        "ok": True,
        "mode": "invest_report",
        "pool": "all_tw",
        "excludeEtf": exclude_etf,
        "backtestDate": backtest_date,
        "topN": top_n,
        "scanLimit": pool_limit,
        "universeCount": universe_count,
        "requestedTimeframe": "follow",
        "timeframe": effective_tf,
        "timeframeLabel": _TF_LABELS.get(effective_tf, effective_tf),
        "mtfProtectEnabled": bool(effective_mtf_tf),
        "mtfProtectTf": effective_mtf_tf,
        "mtfProtectTfLabel": _TF_LABELS.get(effective_mtf_tf, effective_mtf_tf) if effective_mtf_tf else "",
        "mtfBaseCount": base_matched_count,
        "updatedAt": now_tw,
        "scannedCount": len(evaluated),
        "matchedCount": len(bull_top30) + len(bear_top30),
        "elapsedMs": elapsed_ms,
        "activeModulesSummary": active_mod_labels,
        "marketReport": market_report,
        "marketBreadth": {
            "scanned": len(evaluated),
            "universeCount": universe_count,
            "bullishCount": bullish_cnt,
            "bearishCount": bearish_cnt,
            "neutralCount": neutral_cnt,
            "upCount": up_cnt,
            "downCount": down_cnt,
            "flatCount": flat_cnt,
            "bullPickPositiveCount": sum(1 for x in bull_top30 if x["aiScore"] > 0),
            "bearPickNegativeCount": sum(1 for x in bear_top30 if x["aiScore"] < 0),
        },
        "bullTop30": bull_top30,
        "bearTop30": bear_top30,
        "realtimeBullTop30": realtime_bull_top30,
        "realtimeBearTop30": realtime_bear_top30,
        "customConditions": conditions,
        "customConditionLabels": [SCREENER_CONDITION_LABELS.get(c, c) for c in conditions],
        "customMatchLogic": match_logic,
        "customBullTop30": custom_bull_top30,
        "customBearTop30": custom_bear_top30,
        "items": [],
    }
    with _INVEST_REPORT_LOCK:
        _INVEST_REPORT_CACHE[cache_key] = (time.monotonic(), result)
    return result


def _detect_three_candle_pattern(bars: list[dict[str, Any]]) -> dict[str, str] | None:
    """Exact parity with frontend detectThreeCandlePattern() in 08-chart-events.js."""
    if not bars or len(bars) < 3:
        return None
    b1, b2, b3 = bars[-3], bars[-2], bars[-1]

    def _parse(b: dict[str, Any]) -> dict[str, Any]:
        o = float(b.get("open", b.get("close", 0.0)) or 0.0)
        c = float(b.get("close", o) or o)
        h = float(b.get("high", max(o, c)) or max(o, c))
        l = float(b.get("low", min(o, c)) or min(o, c))
        body = abs(c - o)
        rng = max(1e-9, h - l)
        upper = max(0.0, h - max(o, c))
        lower = max(0.0, min(o, c) - l)
        return {
            "o": o, "h": h, "l": l, "c": c,
            "body": body, "range": rng, "upper": upper, "lower": lower,
            "isRed": c > o, "isBlack": c < o,
            "mid": (o + c) / 2.0, "top": max(o, c), "bot": min(o, c),
            "prevClose": b.get("prevClose"),
        }

    k1, k2, k3 = _parse(b1), _parse(b2), _parse(b3)
    if not (k1["c"] > 0 and k2["c"] > 0 and k3["c"] > 0):
        return None
    avg_rng = (k1["range"] + k2["range"] + k3["range"]) / 3.0

    def _med_long(k: dict[str, Any]) -> bool:
        return k["body"] > 0 and (k["body"] / k["range"]) >= 0.45 and k["body"] >= avg_rng * 0.4

    # --- 漲勢／反彈 3K 型態 ---
    if (
        k1["isRed"] and k2["isRed"] and k3["isRed"]
        and _med_long(k1) and _med_long(k2) and _med_long(k3)
        and k1["upper"] <= k1["body"] * 0.45 and k2["upper"] <= k2["body"] * 0.45 and k3["upper"] <= k3["body"] * 0.45
        and k1["o"] <= k2["o"] <= k1["c"] * 1.003
        and k2["o"] <= k3["o"] <= k2["c"] * 1.003
        and k2["c"] > k1["c"] and k3["c"] > k2["c"]
    ):
        return {"key": "three_white_soldiers", "name": "紅三兵", "side": "bull"}

    if (
        k1["isBlack"] and _med_long(k1)
        and k2["body"] <= k1["body"] * 0.42
        and k2["top"] <= k1["c"] * 1.004
        and k3["isRed"] and k3["body"] >= k1["body"] * 0.4
        and k3["c"] >= k1["mid"]
    ):
        return {"key": "morning_star", "name": "晨星", "side": "bull"}

    if (
        k1["isBlack"] and (k1["body"] / k1["range"]) >= 0.4
        and k2["isRed"] and k2["o"] >= k1["c"] and k2["c"] <= k1["o"] and k2["body"] < k1["body"] * 0.85
        and k3["isRed"] and k3["c"] > k1["o"]
    ):
        return {"key": "three_inside_up", "name": "三內升", "side": "bull"}

    if (
        k1["isBlack"] and k1["body"] > 0
        and k2["isRed"] and k2["o"] <= k1["c"] and k2["c"] >= k1["o"] and k2["body"] > k1["body"]
        and k3["isRed"] and k3["c"] > k2["c"]
    ):
        return {"key": "three_outside_up", "name": "三外升", "side": "bull"}

    if (
        k1["isBlack"] and k1["body"] > 0
        and k2["isRed"] and k2["body"] > 0 and k2["o"] <= k1["c"] * 1.004 and k2["c"] <= k1["o"] * 1.005
        and k3["isRed"] and k3["body"] > 0 and k3["c"] > k2["c"] and k3["c"] >= k1["o"]
    ):
        return {"key": "bottom_rebound_3k", "name": "低檔連紅反彈", "side": "bull"}

    if (
        k1["isBlack"]
        and (k2["isBlack"] or k2["body"] <= k2["range"] * 0.25) and k2["c"] <= k1["o"] * 1.003
        and k3["isRed"] and (k3["body"] / k3["range"]) >= 0.45
        and k3["body"] > k1["body"] and k3["body"] > k2["body"]
        and k3["c"] > max(k1["top"], k2["top"])
    ):
        return {"key": "bull_engulf_2black_3k", "name": "長紅吞雙黑反彈", "side": "bull"}

    k1_prev_c = k1.get("prevClose")
    k1_bull_or_lu = k1["isRed"] or (k1["c"] >= k1["o"] and k1_prev_c is not None and float(k1_prev_c) > 0 and k1["c"] > float(k1_prev_c))
    if (
        k1_bull_or_lu
        and k2["isBlack"] and k2["body"] > 0 and k2["c"] < k1["c"]
        and k3["isRed"] and k3["body"] > 0 and (k3["body"] / k3["range"]) >= 0.4
        and k3["c"] > k2["c"] and k3["c"] >= k2["mid"]
    ):
        return {"key": "red_black_red_rebound_3k", "name": "紅黑紅反彈", "side": "bull"}

    # --- 跌勢 3K 型態 ---
    if (
        k1["isBlack"] and k2["isBlack"] and k3["isBlack"]
        and _med_long(k1) and _med_long(k2) and _med_long(k3)
        and k1["lower"] <= k1["body"] * 0.45 and k2["lower"] <= k2["body"] * 0.45 and k3["lower"] <= k3["body"] * 0.45
        and k1["o"] >= k2["o"] >= k1["c"] * 0.997
        and k2["o"] >= k3["o"] >= k2["c"] * 0.997
        and k2["c"] < k1["c"] and k3["c"] < k2["c"]
    ):
        return {"key": "three_black_crows", "name": "黑三兵", "side": "bear"}

    if (
        k1["isRed"] and _med_long(k1)
        and k2["body"] <= k1["body"] * 0.42
        and k2["bot"] >= k1["c"] * 0.996
        and k3["isBlack"] and k3["body"] >= k1["body"] * 0.4
        and k3["c"] <= k1["mid"]
    ):
        return {"key": "evening_star", "name": "夜星", "side": "bear"}

    if (
        k1["isRed"] and (k1["body"] / k1["range"]) >= 0.4
        and k2["isBlack"] and k2["o"] <= k1["c"] and k2["c"] >= k1["o"] and k2["body"] < k1["body"] * 0.85
        and k3["isBlack"] and k3["c"] < k1["o"]
    ):
        return {"key": "three_inside_down", "name": "三內降", "side": "bear"}

    if (
        k1["isRed"] and k1["body"] > 0
        and k2["isBlack"] and k2["o"] >= k1["c"] and k2["c"] <= k1["o"] and k2["body"] > k1["body"]
        and k3["isBlack"] and k3["c"] < k2["c"]
    ):
        return {"key": "three_outside_down", "name": "三外降", "side": "bear"}

    return None


_TRADE_ADVICE_LABELS: dict[str, str] = {
    "buy": "買進",
    "rebound": "反彈",
    "sell": "賣出",
    "watch": "觀望",
    "flat": "空手",
    "clear": "出清",
}


def _evaluate_trade_advice_signal(
    bars: list[dict[str, Any]],
    flags: dict[str, bool],
    active_mods: set[str],
    ai: dict[str, Any],
    trade_badge_cfg: dict[str, Any] | None = None,
    trade_score_cfg: dict[str, Any] | None = None,
    taiex_above_ma60: bool | None = None,
) -> dict[str, Any]:
    """Compute frontend-aligned「投資建議」trigger (買進/反彈/賣出/觀望/空手/出清) + 減碼/策略濾網標記."""
    sc_cfg = trade_score_cfg if isinstance(trade_score_cfg, dict) else {}
    badge_cfg = trade_badge_cfg if isinstance(trade_badge_cfg, dict) else {}
    cfg_fw = float(sc_cfg.get("flagshipWeight") if sc_cfg.get("flagshipWeight") is not None else 60.0)
    cfg_sw = float(sc_cfg.get("subchartWeight") if sc_cfg.get("subchartWeight") is not None else 40.0)
    t_buy = float(sc_cfg.get("tBuy") if sc_cfg.get("tBuy") is not None else 60.0)

    # 1. 計算 0~100 綜合評分 (對齊前端 60% 旗艦 + 40% 副圖)
    fl_pairs = [
        ("st", "st_bull", "st_bear"),
        ("kdj", "kdj_above_target", "kdj_below_target"),
        ("us", "us_bull", "us_bear"),
        ("wma", "wma_cond_bull", "wma_cond_bear"),
        ("river", "river_bull", "river_bear"),
        ("atr", "atr_bull", "atr_bear"),
        ("bestma", "bestma_above", "bestma_below"),
        ("strike_zone", "_sz_bull_score", "_sz_bear_score"),
    ]
    sub_pairs = [
        ("tower", "tower_red", "tower_green"),
        ("bbp_rsi", "bbp_sync_bull", "bbp_exit_sell"),
        ("rs_macd", "rsmacd_bull", "rsmacd_bear"),
        ("exceed_charge", "ec_strong_bull_mom", "ec_high_ret_exit"),
        ("kd_st_filter", "_kdst_bull_score", "_kdst_bear_score"),
        ("macd", "macd_bull", "macd_bear"),
        ("rsi", "rsi_bull", "rsi_overbought"),
    ]
    fl_bull = fl_bear = fl_tot = 0
    for mod, bk, sk in fl_pairs:
        if mod in active_mods:
            fl_tot += 1
            if flags.get(bk):
                fl_bull += 1
            elif flags.get(sk):
                fl_bear += 1
    sub_bull = sub_bear = sub_tot = 0
    for mod, bk, sk in sub_pairs:
        if mod in active_mods:
            sub_tot += 1
            if flags.get(bk):
                sub_bull += 1
            elif flags.get(sk):
                sub_bear += 1

    if fl_tot > 0 and sub_tot > 0:
        fl_w, sub_w = cfg_fw, cfg_sw
    elif fl_tot > 0:
        fl_w, sub_w = 100.0, 0.0
    elif sub_tot > 0:
        fl_w, sub_w = 0.0, 100.0
    else:
        fl_w, sub_w = 0.0, 0.0

    fl_sc = (fl_w * (0.5 + 0.5 * ((fl_bull - fl_bear) / fl_tot))) if fl_tot > 0 else 0.0
    sub_sc = (sub_w * (0.5 + 0.5 * ((sub_bull - sub_bear) / sub_tot))) if sub_tot > 0 else 0.0
    score = int(max(0, min(100, round(fl_sc + sub_sc)))) if (fl_tot + sub_tot) > 0 else max(0, min(100, int(round(50 + float(ai.get("aiScore", 0)) * 0.5))))

    has_river = "river" in active_mods
    river_bull = (not has_river) or bool(flags.get("river_bull"))
    river_bear = has_river and bool(flags.get("river_bear"))
    has_bestma = "bestma" in active_mods and (flags.get("bestma_above") is not None)
    best_above = (not has_bestma) or bool(flags.get("bestma_above"))
    best_below = has_bestma and (not bool(flags.get("bestma_above")))
    sub_not_bear = (sub_tot == 0) or (sub_bull >= sub_bear)
    sub_bear_dom = (sub_tot > 0) and (sub_bear > sub_bull)

    has_exit_sig = bool(flags.get("ec_high_win_sell") or flags.get("ec_high_ret_exit"))
    has_clear_sig = bool(flags.get("tower_take_profit"))
    has_sub_rebound = bool(
        flags.get("rsmacd_rebound")
        and not flags.get("rsmacd_strong_bull")
        and not flags.get("rsmacd_pullback_rally")
        and not flags.get("rsmacd_rally")
        and not flags.get("rsmacd_launch")
    )

    pat3k = _detect_three_candle_pattern(bars)
    pat_key = pat3k["key"] if pat3k else ""
    pat_name = pat3k["name"] if pat3k else ""
    pat_bull = bool(pat3k and pat3k["side"] == "bull")
    pat_bear = bool(pat3k and pat3k["side"] == "bear")
    pat_rebound = bool(
        pat3k and (
            pat_key in (
                "morning_star", "three_inside_up", "three_outside_up",
                "bottom_rebound_3k", "bull_engulf_2black_3k", "red_black_red_rebound_3k",
            )
            or (pat_key == "three_white_soldiers" and (not river_bull or best_below or score < 60))
        )
    )

    key = "watch"
    reason = f"評分 {score}"

    # 0. 最高優先：「反彈」條件（評分 >= 90 不受反彈限制）
    if score < 90 and (pat_rebound or has_sub_rebound):
        key = "rebound"
        reason = f"3K「{pat_name}」反彈" if pat_rebound else "副圖觸發反彈訊號"
    # 1. 買進區 (score >= 60)
    elif score >= 60:
        if pat_bear:
            key = "sell" if (best_below or sub_bear_dom) else "watch"
            reason = f"高檔看空3K「{pat_name}」"
        elif river_bull and best_above and sub_not_bear and not has_exit_sig and not has_clear_sig:
            key = "buy"
            reason = f"多方共振＋3K「{pat_name}」" if pat_bull else "多方共振（河流＋最佳均線站穩）"
        elif score < 90 and pat_bull:
            key = "rebound"
            reason = f"看多3K「{pat_name}」反彈"
        else:
            key = "watch"
            reason = "未站穩最佳均線／河流，先觀望"
    # 2. 極弱區 (score <= 30)
    elif score <= 30:
        if pat_bull:
            key = "rebound"
            reason = f"低檔看多3K「{pat_name}」反彈"
        elif best_below or river_bear or has_clear_sig or pat_bear:
            key = "clear"
            reason = f"極弱偏空出清（評分 {score}）"
        else:
            key = "sell"
            reason = f"評分極弱減碼（評分 {score}）"
    # 3. 偏空區 (30 < score < 50)
    elif score < 50:
        if (has_clear_sig and best_below) or (pat_bear and best_below and river_bear):
            key = "clear"
            reason = f"偏空出清（評分 {score}）"
        elif pat_bull:
            key = "rebound"
            reason = f"偏空區看多3K「{pat_name}」反彈"
        elif best_below and river_bear:
            key = "flat"
            reason = "空河破均線空手"
        else:
            key = "sell"
            reason = f"偏空轉弱賣出（評分 {score}）"
    # 4. 中性區 (50 <= score < 60)
    else:
        if pat_bull and river_bull and best_above and sub_not_bear and not has_exit_sig and not has_clear_sig:
            key = "buy"
            reason = f"看多3K「{pat_name}」確認轉買"
        elif pat_bull:
            key = "rebound"
            reason = f"看多3K「{pat_name}」展開反彈"
        elif best_below and river_bear:
            key = "clear" if pat_bear else "flat"
            reason = "跌破均線＋空河壓制"
        elif pat_bear or (has_exit_sig and (best_below or sub_bear_dom)):
            key = "sell"
            reason = f"看空3K「{pat_name}」賣出" if pat_bear else "高檔賣訊轉弱"
        else:
            key = "watch"
            reason = f"多空拉鋸觀望（評分 {score}）"

    # 5. 對齊前端「黑K + 短RSI走弱 → 多方觀察減碼／多方減碼」與「S5/S2 動能待正／大盤季線濾網」
    last_bar = bars[-1] if bars else {}
    is_black_k = float(last_bar.get("close", 0.0) or 0.0) < float(last_bar.get("open", 0.0) or 0.0)
    short_rsi_falling = (
        (("rs_macd" in active_mods) and bool(flags.get("_rsmacd_rsi_falling")))
        or (("rsi" in active_mods) and bool(flags.get("_rsi1_falling")))
        or (("bbp_rsi" in active_mods) and bool(flags.get("_bbp_rsi_falling")))
    )
    black_k_sub_warn = bool(is_black_k and short_rsi_falling)
    score_grade_label = ""
    if score >= t_buy:
        if black_k_sub_warn and ("tower" in active_mods and bool(flags.get("tower_green"))) and river_bear:
            score_grade_label = "多方減碼"
        elif black_k_sub_warn:
            score_grade_label = "多方觀察減碼"

    strat_mode = str(badge_cfg.get("strategyMode") or "standard")
    en_ec_filter = badge_cfg.get("enableEcPosFilter", True) is not False
    en_mkt_filter = badge_cfg.get("enableMarketFilter", True) is not False
    strategy_tag = ""
    if strat_mode == "swing_lock":
        if en_ec_filter and not bool(flags.get("ec_mom_gt0", False)):
            if key in ("buy", "rebound") or score >= t_buy:
                strategy_tag = "動能待正"
                if key in ("buy", "rebound"):
                    key = "watch"
                    reason = f"S5動能待正過濾（{reason}）"
        elif en_mkt_filter and (taiex_above_ma60 is False) and score < 85:
            if key in ("buy", "rebound"):
                strategy_tag = "濾網"
                key = "watch"
                reason = f"大盤季線濾網過濾（{reason}）"
    elif strat_mode == "conservative_split":
        if en_mkt_filter and (taiex_above_ma60 is False) and score < 85:
            if key in ("buy", "rebound"):
                strategy_tag = "濾網"
                key = "watch"
                reason = f"大盤季線濾網過濾（{reason}）"

    return {
        "key": key,
        "label": _TRADE_ADVICE_LABELS.get(key, "觀望"),
        "score": score,
        "scoreGradeLabel": score_grade_label,
        "strategyTag": strategy_tag,
        "reason": reason,
        "pat3kName": pat_name,
    }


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
    if mode == "invest_report":
        return run_investment_report(
            req_body=req_body,
            live_quotes=live_quotes,
            cache_dir=cache_dir,
            data_dir=data_dir,
            taifex_intraday_fetcher=taifex_intraday_fetcher,
            intraday_ticks_getter=intraday_ticks_getter,
            mis_batch_fetcher=mis_batch_fetcher,
            dde_quotes=dde_quotes,
        )
    realtime_dir = str(req_body.get("realtimeDir") or "buy")
    pool = str(req_body.get("pool") or "all_tw")
    exclude_etf = bool(req_body.get("excludeEtf", False))
    backtest_date = _normalize_backtest_date(req_body.get("backtestDate"))
    backtest_end_date = _normalize_backtest_date(req_body.get("backtestEndDate"))
    if backtest_end_date and (not backtest_date or backtest_end_date < backtest_date):
        backtest_end_date = ""
    save_history = bool(req_body.get("saveHistory", True))
    req_tf = str(req_body.get("timeframe") or "1D").strip()
    main_tf = str(req_body.get("mainTimeframe") or "1D").strip()
    effective_tf = main_tf if req_tf == "follow" else req_tf
    if effective_tf not in _SUPPORTED_TFS:
        effective_tf = "1D"
    is_minute_tf = effective_tf.endswith("m")
    interval_min = int(effective_tf[:-1]) if is_minute_tf and effective_tf[:-1].isdigit() else 0

    # 長線保護短線（多週期同步達標濾網）
    req_mtf_enabled = bool(req_body.get("mtfProtectEnabled", False))
    req_mtf_tf = str(req_body.get("mtfProtectTf") or "auto").strip()
    eligible_htfs = _eligible_mtf_protect_tfs(effective_tf)
    effective_mtf_tf = ""
    if req_mtf_enabled and eligible_htfs:
        effective_mtf_tf = req_mtf_tf if req_mtf_tf in eligible_htfs else eligible_htfs[0]

    conditions = [str(c) for c in (req_body.get("conditions") or []) if c in SCREENER_CONDITION_LABELS]
    match_logic = "OR" if str(req_body.get("matchLogic") or "AND").upper() == "OR" else "AND"
    ai_only_active = bool(req_body.get("aiOnlyActiveModules", True))
    apply_custom_with_ai = bool(req_body.get("applyCustomWithAi", False))
    sensitivity = str(req_body.get("aiSensitivity") or "normal")

    flagship_cfg = req_body.get("flagshipCfg") or DEFAULT_FLAGSHIP_CFG
    ma_configs = req_body.get("maConfigs") or DEFAULT_MA_CONFIGS
    sub_slots = req_body.get("subSlots") or DEFAULT_SUB_SLOTS
    trade_badge_cfg = req_body.get("tradeSignalBadgeCfg") or {}
    trade_score_cfg = req_body.get("tradeScoreCfg") or {}
    custom_symbols = req_body.get("symbols") or []

    try:
        req_scan_limit = int(req_body.get("scanLimit") or 180)
    except (TypeError, ValueError):
        req_scan_limit = 180
    scan_limit = req_scan_limit if req_scan_limit in (180, 300, 500) else max(60, min(500, req_scan_limit))
    eff_all_tw_limit = scan_limit if not is_minute_tf else min(scan_limit, 240)

    targets, universe_count = _resolve_pool_symbols(
        pool,
        custom_symbols,
        cache_dir,
        data_dir,
        live_quotes=live_quotes,
        exclude_etf=exclude_etf,
        all_tw_limit=eff_all_tw_limit,
        is_backtest=bool(backtest_date),
        backtest_date=backtest_date,
    )
    active_mods, active_mod_labels = _get_active_modules(flagship_cfg, ma_configs, sub_slots, ai_only_active)

    # 無論即時或歷史回測模式，皆經由 Data Gateway 取得最新收盤/即時報價，確保「回測日 → 驗證日」以最新一根 K 線收盤價為基準
    sc_pairs = [(t["code"], t["market"]) for t in targets]
    if backtest_date and not any(c == "TAIEX" for c, _m in sc_pairs):
        sc_pairs.append(("TAIEX", "idx"))
    effective_quotes: dict[str, Any] = _resolve_screener_quotes_via_gateway(
        pairs=sc_pairs,
        base_quotes=live_quotes,
        mis_batch_fetcher=mis_batch_fetcher,
        dde_quotes=dde_quotes,
        allow_live_fetch=True,
    )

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

    load_targets = list(targets)
    if not any(t["code"] == "TAIEX" for t in load_targets):
        load_targets.append({"code": "TAIEX", "name": "加權指數", "market": "idx"})

    with concurrent.futures.ThreadPoolExecutor(max_workers=12) as ex:
        for c, b_list in ex.map(_load_one, load_targets):
            if len(b_list) >= 3:
                bars_by_code[c] = b_list

    need_bestma = ("bestma" in active_mods) or (mode == "realtime_ai") or any(c.startswith("bestma_") for c in conditions)
    need_strike_zone = ("strike_zone" in active_mods) or any(c.startswith("sz_") for c in conditions)
    matched_items: list[dict[str, Any]] = []
    max_gap_days = 35 if effective_tf in ("1W", "1M") else 7
    scanned_valid = 0

    for sym in targets:
        code = sym["code"]
        raw_bars = bars_by_code.get(code)
        if not raw_bars:
            continue

        if backtest_date:
            hist_bars = [b for b in raw_bars if str(b.get("date", ""))[:10] <= backtest_date]
            if backtest_end_date:
                future_bars = [
                    b for b in raw_bars
                    if backtest_date < str(b.get("date", ""))[:10] <= backtest_end_date
                ]
            else:
                future_bars = [b for b in raw_bars if str(b.get("date", ""))[:10] > backtest_date]
            if len(hist_bars) < 3:
                continue
            if _date_gap_days(str(hist_bars[-1].get("date", ""))[:10], backtest_date) > max_gap_days:
                continue
            eval_bars = hist_bars
        else:
            eval_bars = raw_bars
            future_bars = []

        scanned_valid += 1
        short_bars = eval_bars[-280:] if len(eval_bars) > 280 else eval_bars
        flags: dict[str, bool] = {}
        flags.update(compute_flagship_flags(short_bars, flagship_cfg))
        bma_meta: dict[str, Any] = {}
        if need_bestma:
            bma_flags, bma_meta = compute_best_auto_ma_flags(eval_bars[-750:] if len(eval_bars) > 750 else eval_bars, flagship_cfg)
            flags.update(bma_flags)
        if need_strike_zone:
            sz_flags_sc, _ = compute_strike_zone_flags(short_bars, flagship_cfg, timeframe=effective_tf)
            flags.update(sz_flags_sc)
        flags.update(compute_ma_flags(short_bars, ma_configs))
        flags.update(compute_anti_chase_flags(short_bars))
        flags.update(compute_subcharts_flags(short_bars, sub_slots))

        cond_matched = [SCREENER_CONDITION_LABELS[c] for c in conditions if flags.get(c, False)]
        if conditions:
            cond_ok = (len(cond_matched) >= 1) if match_logic == "OR" else (len(cond_matched) == len(conditions))
        else:
            cond_ok = True

        last = eval_bars[-1]
        lq = {} if backtest_date else (effective_quotes.get(code) or {})
        last_day = str(last.get("date") or "")[:10]
        lq_day = str(lq.get("date") or "")[:10]
        lq_px = float(lq["price"]) if (lq.get("price") is not None and float(lq.get("price") or 0) > 0) else 0.0
        lq_prev = float(lq["prevClose"]) if (lq.get("prevClose") is not None and float(lq.get("prevClose") or 0) > 0) else 0.0
        price = float(last["close"])
        open_p = float(last["open"])
        # 非回測模式：若即時報價日期 >= K線最新日且有有效成交價，優先採用最新即時報價
        if not backtest_date and lq_px > 0 and (not last_day or not lq_day or lq_day >= last_day):
            price = lq_px
        prev_c = 0.0
        if is_minute_tf:
            # 僅當即時報價與 K 線同交易日（或即時價已產生今日變動）才採用 lq.prevClose；
            # 避免盤前 (如 08:49) 拿昨日 13:30 收盤價減去今日參考價(同為昨日收盤) 變成 0.00%
            same_day_lq = bool(lq_prev > 0 and lq_day and last_day and lq_day == last_day)
            live_moved_today = bool(lq_prev > 0 and lq_px > 0 and abs(lq_px - lq_prev) > 1e-6)
            if same_day_lq or live_moved_today:
                prev_c = lq_prev
            else:
                for b_prev in reversed(eval_bars[:-1]):
                    if str(b_prev.get("date") or "")[:10] != last_day:
                        prev_c = float(b_prev["close"])
                        break
        elif not backtest_date and lq_prev > 0 and (not last_day or not lq_day or lq_day == last_day):
            prev_c = lq_prev
        if prev_c <= 0:
            prev_c = float(last.get("prevClose") or (eval_bars[-2]["close"] if len(eval_bars) >= 2 else price))
        chg = price - prev_c
        pct = (chg / prev_c * 100.0) if prev_c > 0 else 0.0

        prev3_ret, ma20_bias, upper_sh = _calc_bar_momentum_context(short_bars)
        vol_r20 = _calc_vol_ratio_20(short_bars)
        taiex_above_20_sc: bool | None = None
        taiex_above_60_sc: bool | None = None
        taiex_ref_bars = bars_by_code.get("TAIEX") or []
        if backtest_date and taiex_ref_bars:
            taiex_ref_bars = [b for b in taiex_ref_bars if str(b.get("date") or "")[:10] <= backtest_date]
        if len(taiex_ref_bars) >= 20:
            t_ma20_sc = sum(float(x["close"]) for x in taiex_ref_bars[-20:]) / 20.0
            taiex_above_20_sc = float(taiex_ref_bars[-1]["close"]) >= t_ma20_sc
        if len(taiex_ref_bars) >= 60:
            t_ma60_sc = sum(float(x["close"]) for x in taiex_ref_bars[-60:]) / 60.0
            taiex_above_60_sc = float(taiex_ref_bars[-1]["close"]) >= t_ma60_sc
        ai = evaluate_ai_recommendation(
            flags,
            active_mods,
            sensitivity=sensitivity,
            change_pct=pct,
            candle_bearish=(price < open_p),
            candle_bullish=(price > open_p),
            prev3_ret_pct=prev3_ret,
            ma20_bias_pct=ma20_bias,
            upper_shadow_ratio=upper_sh,
            vol_ratio_20=vol_r20,
            taiex_above_ma20=taiex_above_20_sc,
            balanced_both=(mode == "realtime_ai" and realtime_dir == "both"),
        )
        trade_advice = _evaluate_trade_advice_signal(
            short_bars,
            flags,
            active_mods,
            ai,
            trade_badge_cfg=trade_badge_cfg,
            trade_score_cfg=trade_score_cfg,
            taiex_above_ma60=taiex_above_60_sc,
        )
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
            if realtime_dir == "trade_advice":
                if trade_advice["key"] not in ("buy", "rebound"):
                    continue
            elif realtime_dir == "sell":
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

        bt_info: dict[str, Any] | None = None
        if backtest_date:
            if mode == "ai_buy" or (mode == "realtime_ai" and realtime_dir in ("buy", "trade_advice")):
                bt_dir = "long"
            elif mode == "ai_sell" or (mode == "realtime_ai" and realtime_dir == "sell"):
                bt_dir = "short"
            elif mode == "custom" and conditions:
                matched_keys = [c for c in conditions if flags.get(c, False)]
                has_bull_c = any(c not in _BEAR_SCREENER_CONDITIONS and c not in _NEUTRAL_SCREENER_CONDITIONS for c in matched_keys)
                has_bear_c = any(c in _BEAR_SCREENER_CONDITIONS for c in matched_keys)
                if has_bull_c and not has_bear_c:
                    bt_dir = "long"
                elif has_bear_c and not has_bull_c:
                    bt_dir = "short"
                else:
                    bt_dir = "long" if ai["aiScore"] >= 0 else "short"
            else:
                bt_dir = "long" if ai["aiScore"] >= 0 else "short"
            sign = 1.0 if bt_dir == "long" else -1.0

            def _dir_ret(px_val: float) -> float:
                if price <= 0:
                    return 0.0
                return round(((px_val - price) / price * 100.0) * sign, 2)

            if future_bars:
                lat_bar = future_bars[-1]
                lat_px = float(lat_bar["close"])
                raw_lat = round(((lat_px - price) / price * 100.0), 2) if price > 0 else 0.0
                dir_lat = _dir_ret(lat_px)
                dir_1 = _dir_ret(float(future_bars[0]["close"])) if len(future_bars) >= 1 else None
                dir_3 = _dir_ret(float(future_bars[2]["close"])) if len(future_bars) >= 3 else None
                dir_5 = _dir_ret(float(future_bars[4]["close"])) if len(future_bars) >= 5 else None
                if bt_dir == "long":
                    max_fav = round((max(float(b["high"]) for b in future_bars) - price) / price * 100.0, 2) if price > 0 else 0.0
                    max_adv = round((min(float(b["low"]) for b in future_bars) - price) / price * 100.0, 2) if price > 0 else 0.0
                else:
                    max_fav = round((price - min(float(b["low"]) for b in future_bars)) / price * 100.0, 2) if price > 0 else 0.0
                    max_adv = round((price - max(float(b["high"]) for b in future_bars)) / price * 100.0, 2) if price > 0 else 0.0
                bt_info = {
                    "asOfDate": str(last["date"]),
                    "direction": bt_dir,
                    "entryPrice": price,
                    "latestPrice": lat_px,
                    "latestDate": str(lat_bar["date"]),
                    "barsAfter": len(future_bars),
                    "rawRetLatest": raw_lat,
                    "dirRetLatest": dir_lat,
                    "dirRet1": dir_1,
                    "dirRet3": dir_3,
                    "dirRet5": dir_5,
                    "maxFavorablePct": max_fav,
                    "maxAdversePct": max_adv,
                    "isWin": dir_lat > 0,
                }
            else:
                bt_info = {
                    "asOfDate": str(last["date"]),
                    "direction": bt_dir,
                    "entryPrice": price,
                    "latestPrice": price,
                    "latestDate": str(last["date"]),
                    "barsAfter": 0,
                    "rawRetLatest": None,
                    "dirRetLatest": None,
                    "dirRet1": None,
                    "dirRet3": None,
                    "dirRet5": None,
                    "maxFavorablePct": None,
                    "maxAdversePct": None,
                    "isWin": None,
                }

        raw_last_date = str(last.get("date") or "").strip()
        q_time_str = str(lq.get("time") or "").strip()[:5]
        if len(raw_last_date) >= 16:
            trigger_dt_display = raw_last_date[5:16]
        elif raw_last_date:
            trigger_dt_display = f"{raw_last_date[5:10]} {q_time_str}".strip() if q_time_str else raw_last_date[5:10]
        else:
            trigger_dt_display = ""

        item_obj: dict[str, Any] = {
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
            "selectedCount": len(conditions),
            "matchLogic": match_logic,
            "bestMaPeriod": bma_meta.get("bestMaPeriod"),
            "tradeAdviceKey": trade_advice["key"],
            "tradeAdviceLabel": trade_advice["label"],
            "tradeAdviceScore": trade_advice["score"],
            "tradeAdviceScoreGrade": trade_advice.get("scoreGradeLabel", ""),
            "tradeAdviceStrategyTag": trade_advice.get("strategyTag", ""),
            "tradeAdviceKdBearDown": bool("kd_st_filter" in active_mods and flags.get("_kdst_bear_down", False)),
            "tradeAdviceReason": trade_advice["reason"],
            "tradeAdviceTriggerTime": trigger_dt_display,
            "pat3kName": trade_advice["pat3kName"],
        }
        if bt_info is not None:
            item_obj["backtest"] = bt_info
        matched_items.append(item_obj)

    base_matched_count = len(matched_items)
    if effective_mtf_tf and matched_items:
        htf_is_min = effective_mtf_tf.endswith("m")
        htf_min_step = int(effective_mtf_tf[:-1]) if htf_is_min and effective_mtf_tf[:-1].isdigit() else 0
        htf_max_gap = 35 if effective_mtf_tf in ("1W", "1M") else 7

        def _load_htf_one(item_ref: dict[str, Any]) -> tuple[str, list[dict[str, Any]]]:
            c_h = item_ref["code"]
            m_h = item_ref["market"]
            lq_h = effective_quotes.get(c_h)
            if htf_is_min:
                ticks_h = intraday_ticks_getter(c_h) if callable(intraday_ticks_getter) else None
                return c_h, load_symbol_minute_bars(
                    c_h, m_h, htf_min_step, data_dir, lq_h, ticks_h, taifex_intraday_fetcher
                )
            daily_h = load_symbol_daily_bars(c_h, m_h, cache_dir, data_dir, lq_h)
            if effective_mtf_tf == "1W":
                return c_h, _aggregate_weekly(daily_h)
            if effective_mtf_tf == "1M":
                return c_h, _aggregate_monthly(daily_h)
            return c_h, daily_h

        htf_bars_by_code: dict[str, list[dict[str, Any]]] = {}
        with concurrent.futures.ThreadPoolExecutor(max_workers=10) as ex_h:
            for c_h, b_h in ex_h.map(_load_htf_one, matched_items):
                if len(b_h) >= 3:
                    htf_bars_by_code[c_h] = b_h

        mtf_passed: list[dict[str, Any]] = []
        for it_base in matched_items:
            raw_hb = htf_bars_by_code.get(it_base["code"])
            if not raw_hb:
                continue
            if backtest_date:
                eval_hb = [b for b in raw_hb if str(b.get("date", ""))[:10] <= backtest_date]
                if len(eval_hb) < 3 or _date_gap_days(str(eval_hb[-1].get("date", ""))[:10], backtest_date) > htf_max_gap:
                    continue
            else:
                eval_hb = raw_hb

            short_hb = eval_hb[-280:] if len(eval_hb) > 280 else eval_hb
            h_flags: dict[str, bool] = {}
            h_flags.update(compute_flagship_flags(short_hb, flagship_cfg))
            if need_bestma:
                hb_flags, _hb_meta = compute_best_auto_ma_flags(eval_hb[-750:] if len(eval_hb) > 750 else eval_hb, flagship_cfg)
                h_flags.update(hb_flags)
            if need_strike_zone:
                hsz_flags, _hsz_meta = compute_strike_zone_flags(short_hb, flagship_cfg, timeframe=effective_mtf_tf)
                h_flags.update(hsz_flags)
            h_flags.update(compute_ma_flags(short_hb, ma_configs))
            h_flags.update(compute_anti_chase_flags(short_hb))
            h_flags.update(compute_subcharts_flags(short_hb, sub_slots))

            h_cond_matched = [SCREENER_CONDITION_LABELS[c] for c in conditions if h_flags.get(c, False)]
            if conditions:
                h_cond_ok = (len(h_cond_matched) >= 1) if match_logic == "OR" else (len(h_cond_matched) == len(conditions))
            else:
                h_cond_ok = True

            h_last = eval_hb[-1]
            h_px = float(h_last["close"])
            h_open = float(h_last["open"])
            h_prev = float(h_last.get("prevClose") or (eval_hb[-2]["close"] if len(eval_hb) >= 2 else h_px))
            h_pct = ((h_px - h_prev) / h_prev * 100.0) if h_prev > 0 else 0.0
            h_prev3, h_ma20_b, h_ush = _calc_bar_momentum_context(short_hb)
            h_vr20 = _calc_vol_ratio_20(short_hb)
            h_ai = evaluate_ai_recommendation(
                h_flags,
                active_mods,
                sensitivity=sensitivity,
                change_pct=h_pct,
                candle_bearish=(h_px < h_open),
                candle_bullish=(h_px > h_open),
                prev3_ret_pct=h_prev3,
                ma20_bias_pct=h_ma20_b,
                upper_shadow_ratio=h_ush,
                vol_ratio_20=h_vr20,
                taiex_above_ma20=None,
                balanced_both=(mode == "realtime_ai" and realtime_dir == "both"),
            )
            h_advice = _evaluate_trade_advice_signal(short_hb, h_flags, active_mods, h_ai)

            htf_ok = False
            if mode == "custom":
                htf_ok = h_cond_ok if conditions else True
            elif mode == "ai_buy":
                htf_ok = (h_ai["aiAction"] in ("strong_buy", "buy")) and (not (apply_custom_with_ai and conditions) or h_cond_ok)
            elif mode == "ai_sell":
                htf_ok = (h_ai["aiAction"] in ("strong_sell", "sell")) and (not (apply_custom_with_ai and conditions) or h_cond_ok)
            elif mode == "realtime_ai":
                if realtime_dir == "trade_advice":
                    htf_ok = (h_advice["key"] in ("buy", "rebound")) or (h_ai["aiAction"] in ("strong_buy", "buy"))
                elif realtime_dir == "sell":
                    htf_ok = h_ai["aiAction"] in ("strong_sell", "sell")
                elif realtime_dir == "both":
                    htf_ok = (h_ai["aiAction"] in ("strong_buy", "buy")) if it_base["aiScore"] >= 0 else (h_ai["aiAction"] in ("strong_sell", "sell"))
                else:
                    htf_ok = h_ai["aiAction"] in ("strong_buy", "buy")
                if htf_ok and apply_custom_with_ai and conditions:
                    htf_ok = h_cond_ok
            else:
                htf_ok = h_cond_ok

            if htf_ok:
                it_base["mtfProtect"] = {
                    "tf": effective_mtf_tf,
                    "tfLabel": _TF_LABELS.get(effective_mtf_tf, effective_mtf_tf),
                    "aiScore": h_ai["aiScore"],
                    "aiLabel": h_ai["aiLabel"],
                    "matchedCount": len(h_cond_matched),
                    "matchedConditions": h_cond_matched,
                }
                mtf_passed.append(it_base)
        matched_items = mtf_passed

    if mode == "ai_sell" or (mode == "realtime_ai" and realtime_dir == "sell"):
        matched_items.sort(key=lambda x: (x["aiScore"], -x["matchedCount"], -x["volume"]))
    elif mode == "realtime_ai" and realtime_dir == "trade_advice":
        matched_items.sort(key=lambda x: (0 if x.get("tradeAdviceKey") == "buy" else 1, -int(x.get("tradeAdviceScore") or 0), -x["aiScore"], -x["volume"]))
    elif mode == "realtime_ai" and realtime_dir == "both":
        # 多空全選交錯排序：將最強多方與最強空方交替呈現，避免單邊高分將另一邊完全擠到清單最底端
        bulls_b = sorted([x for x in matched_items if x["aiScore"] >= 0], key=lambda x: (-x["aiScore"], -x["volume"]))
        bears_b = sorted([x for x in matched_items if x["aiScore"] < 0], key=lambda x: (x["aiScore"], -x["volume"]))
        interleaved: list[dict[str, Any]] = []
        max_len_b = max(len(bulls_b), len(bears_b))
        for idx_b in range(max_len_b):
            if idx_b < len(bulls_b):
                interleaved.append(bulls_b[idx_b])
            if idx_b < len(bears_b):
                interleaved.append(bears_b[idx_b])
        matched_items = interleaved
    elif mode == "custom":
        matched_items.sort(key=lambda x: (-x["matchedCount"], -x["aiScore"], -x["volume"]))
    else:
        matched_items.sort(key=lambda x: (-x["aiScore"], -x["matchedCount"], -x["volume"]))

    elapsed_ms = round((time.perf_counter() - t0) * 1000.0, 1)
    now_dt = dt.datetime.now(dt.timezone(dt.timedelta(hours=8)))
    now_tw = now_dt.strftime("%H:%M:%S")
    resp_obj: dict[str, Any] = {
        "ok": True,
        "mode": mode,
        "realtimeDir": realtime_dir,
        "pool": pool,
        "excludeEtf": exclude_etf,
        "universeCount": universe_count,
        "backtestDate": backtest_date,
        "backtestEndDate": backtest_end_date,
        "requestedTimeframe": req_tf,
        "timeframe": effective_tf,
        "timeframeLabel": _TF_LABELS.get(effective_tf, effective_tf),
        "mtfProtectEnabled": bool(effective_mtf_tf),
        "mtfProtectTf": effective_mtf_tf,
        "mtfProtectTfLabel": _TF_LABELS.get(effective_mtf_tf, effective_mtf_tf) if effective_mtf_tf else "",
        "mtfBaseCount": base_matched_count,
        "updatedAt": now_tw,
        "scannedCount": scanned_valid if backtest_date else len(bars_by_code),
        "matchedCount": len(matched_items),
        "selectedCount": len(conditions),
        "matchLogic": match_logic,
        "elapsedMs": elapsed_ms,
        "activeModulesSummary": active_mod_labels,
        "items": matched_items,
    }

    if backtest_date:
        benchmark_info: dict[str, Any] | None = None
        bm_raw = bars_by_code.get("TAIEX") or []
        if bm_raw:
            bm_hist = [b for b in bm_raw if str(b.get("date", ""))[:10] <= backtest_date]
            if backtest_end_date:
                bm_fut = [
                    b for b in bm_raw
                    if backtest_date < str(b.get("date", ""))[:10] <= backtest_end_date
                ]
            else:
                bm_fut = [b for b in bm_raw if str(b.get("date", ""))[:10] > backtest_date]
            if bm_hist and bm_fut and _date_gap_days(str(bm_hist[-1].get("date", ""))[:10], backtest_date) <= max_gap_days:
                bm_entry = float(bm_hist[-1]["close"])
                if bm_entry > 0:
                    def _bm_ret(bar_obj: dict[str, Any]) -> float:
                        return round((float(bar_obj["close"]) - bm_entry) / bm_entry * 100.0, 2)
                    benchmark_info = {
                        "name": "加權指數",
                        "entryPrice": round(bm_entry, 2),
                        "latestPrice": round(float(bm_fut[-1]["close"]), 2),
                        "retLatest": _bm_ret(bm_fut[-1]),
                        "ret1": _bm_ret(bm_fut[0]) if len(bm_fut) >= 1 else None,
                        "ret3": _bm_ret(bm_fut[2]) if len(bm_fut) >= 3 else None,
                        "ret5": _bm_ret(bm_fut[4]) if len(bm_fut) >= 5 else None,
                    }
        bt_summary = _compute_backtest_summary(matched_items, backtest_date, effective_tf, benchmark=benchmark_info)
        resp_obj["backtestSummary"] = bt_summary
        if save_history:
            rt_lbl = "賣出" if realtime_dir == "sell" else ("多空" if realtime_dir == "both" else "買進")
            mode_lbl = (
                "AI買進" if mode == "ai_buy"
                else ("AI賣出" if mode == "ai_sell"
                      else (f"即時選股({rt_lbl})" if mode == "realtime_ai" else f"{match_logic}條件"))
            )
            rec_id = f"bt_{now_dt.strftime('%Y%m%d_%H%M%S')}_{int(time.perf_counter() * 1000) % 1000:03d}"
            hist_record = {
                "id": rec_id,
                "savedAt": now_dt.strftime("%Y/%m/%d %H:%M:%S"),
                "backtestDate": backtest_date,
                "mode": mode,
                "modeLabel": mode_lbl,
                "realtimeDir": realtime_dir,
                "timeframe": effective_tf,
                "timeframeLabel": _TF_LABELS.get(effective_tf, effective_tf),
                "requestedTimeframe": req_tf,
                "pool": pool,
                "excludeEtf": exclude_etf,
                "conditions": conditions,
                "matchLogic": match_logic,
                "universeCount": universe_count,
                "scannedCount": resp_obj["scannedCount"],
                "matchedCount": len(matched_items),
                "activeModulesSummary": active_mod_labels,
                "backtestSummary": bt_summary,
                "items": matched_items[:60],
            }
            resp_obj["backtestHistoryMeta"] = save_backtest_record(cache_dir, hist_record, MAX_BACKTEST_HISTORY)
    return resp_obj
