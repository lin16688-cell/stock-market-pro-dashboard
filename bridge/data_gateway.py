#!/usr/bin/env python3
"""Unified Data Ingress & Validation Gateway (Single Verified Entry Point).

Enforces strict source priority and inbound data integrity checks across all
dashboard endpoints (`/api/quotes`, `/api/xq_groups`, `/api/special_quotes`,
`/api/historical`, `/api/intraday_kline`, `/api/smart_screener`):

  Priority 1 (P1): XQ DDE (`xq_dde`) — whenever XQ is online & quote passes validation
  Priority 2 (P2): Official exchange feeds (`twse_mis`, `taifex`, `twse_day_all`, `tpex_quotes`)
  Priority 3 (P3): Yahoo Finance v8 (`yahoo_live`, `yahoo_global`, `yahoo_kline`)
  Priority 4 (P4): Last verified local cache (`local_cache`)

Every incoming quote and K-line bar is validated BEFORE being accepted into
caches or served to the UI. Invalid/corrupt/regressive data is rejected and
logged in the gateway audit ring buffer, triggering automatic fallback to the
next valid source tier.
"""

from __future__ import annotations

import concurrent.futures
import datetime as dt
import json
import math
import re
import ssl
import threading
import time
import urllib.parse
import urllib.request
from collections import deque
from typing import Any

TZ_TW = dt.timezone(dt.timedelta(hours=8))

SSL_CTX = ssl._create_unverified_context()
HTTP_HEADERS = {
    "User-Agent": (
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
        "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36"
    ),
    "Accept-Language": "zh-TW,zh;q=0.9,en;q=0.8",
}

SOURCE_TIERS: dict[str, tuple[int, str]] = {
    "xq_dde": (1, "P1:XQ"),
    "cnyes_live": (2, "P2:鉅亨即時"),
    "cnyes_global": (2, "P2:鉅亨國際"),
    "taifex": (2, "P2:期交所"),
    "twse_mis": (2, "P2:官方MIS"),
    "yahoo_live": (3, "P3:Yahoo即時"),
    "yahoo_global": (3, "P3:Yahoo國際"),
    "yahoo_kline": (3, "P3:Yahoo"),
    "twse_day_all": (4, "P4:TWSE收盤"),
    "tpex_quotes": (4, "P4:TPEx收盤"),
    "local_cache": (5, "P5:本機快取"),
}

EOD_SOURCES = {"twse_day_all", "tpex_quotes", "local_cache"}
LIVE_SOURCES = {"xq_dde", "cnyes_live", "cnyes_global", "taifex", "twse_mis", "yahoo_live", "yahoo_global"}

_AUDIT_LOCK = threading.Lock()
_ACCEPTED_BY_SOURCE: dict[str, int] = {}
_REJECTED_BY_REASON: dict[str, int] = {}
_REJECTED_TOTAL: int = 0
_RECENT_REJECTIONS: deque[dict[str, Any]] = deque(maxlen=40)
_LAST_VALID_QUOTES: dict[str, tuple[float, dict[str, Any]]] = {}

_YF_LIVE_LOCK = threading.Lock()
_YF_LIVE_CACHE: dict[str, tuple[float, dict[str, Any] | None]] = {}

_CNYES_LIVE_LOCK = threading.Lock()
_CNYES_LIVE_CACHE: dict[str, tuple[float, dict[str, Any] | None]] = {}

_TAIFEX_LIVE_LOCK = threading.Lock()
_TAIFEX_LIVE_CACHE: dict[str, tuple[float, dict[str, Any] | None]] = {}

CNYES_GLOBAL_INDEX_MAP: dict[str, str] = {
    "^DJI": "GI:DJI:INDEX",
    "^IXIC": "GI:IXIC:INDEX",
    "^NDX": "GI:NDX:INDEX",
    "^GSPC": "GI:INX:INDEX",
    "^SOX": "GI:SOX:INDEX",
    "^N225": "GI:NKY:INDEX",
    "^KS11": "GI:KOSPI:INDEX",
    "^HSI": "GI:HSI:INDEX",
}


def _now_tw() -> dt.datetime:
    return dt.datetime.now(TZ_TW)


def _is_market_open_tw_cash() -> bool:
    now = _now_tw()
    if now.weekday() >= 5:
        return False
    hhmm = now.hour * 100 + now.minute
    return 900 <= hhmm <= 1340


def _to_finite_float(val: Any) -> float | None:
    if val is None:
        return None
    if isinstance(val, bool):
        return None
    if isinstance(val, (int, float)):
        f = float(val)
        return f if math.isfinite(f) else None
    s = str(val).replace(",", "").replace("+", "").replace("X", "").strip()
    if s in {"", "-", "--", "---", "N/A", "NaN", "nan", "null", "None"}:
        return None
    try:
        f = float(s)
        return f if math.isfinite(f) else None
    except ValueError:
        return None


def _classify_market(code: str, market_hint: str = "") -> str:
    cu = str(code or "").strip().upper()
    mh = str(market_hint or "").strip().lower()
    if mh == "fut" or "*" in cu or cu.startswith("FITX"):
        return "fut"
    if mh == "idx" or cu in {"TAIEX", "TPEX", "^TWII", "^TWOII"}:
        return "idx"
    if mh == "global" or (
        cu.startswith("^")
        or "=" in cu
        or "-USD" in cu
        or cu.endswith("USDT")
        or bool(re.fullmatch(r"[A-Z]{1,5}(?:\.[A-Z])?", cu))
    ):
        return "global"
    if mh == "otc":
        return "otc"
    return "tse"


def source_tier_info(source: str) -> tuple[int, str]:
    return SOURCE_TIERS.get(str(source or "").strip(), (5, "P5:其他"))


def _record_accepted(source: str) -> None:
    s = str(source or "unknown")
    with _AUDIT_LOCK:
        _ACCEPTED_BY_SOURCE[s] = _ACCEPTED_BY_SOURCE.get(s, 0) + 1


def _record_rejection(kind: str, code: str, source: str, reason: str, detail: str = "") -> None:
    global _REJECTED_TOTAL
    ts_str = _now_tw().strftime("%H:%M:%S")
    with _AUDIT_LOCK:
        _REJECTED_TOTAL += 1
        _REJECTED_BY_REASON[reason] = _REJECTED_BY_REASON.get(reason, 0) + 1
        _RECENT_REJECTIONS.appendleft({
            "time": ts_str,
            "kind": kind,
            "code": str(code or ""),
            "source": str(source or "unknown"),
            "reason": reason,
            "detail": detail[:140],
        })


def _parse_ymd_date(raw: Any) -> tuple[str, dt.date] | None:
    s = str(raw or "").strip().replace("-", "/")[:10]
    if len(s) != 10:
        return None
    try:
        d = dt.datetime.strptime(s, "%Y/%m/%d").date()
        return s, d
    except ValueError:
        return None


def _hms_to_seconds(t_str: str) -> int | None:
    s = str(t_str or "").strip()
    if len(s) != 8 or s[2] != ":" or s[5] != ":":
        return None
    try:
        hh, mm, ss = int(s[0:2]), int(s[3:5]), int(s[6:8])
        if 0 <= hh <= 23 and 0 <= mm <= 59 and 0 <= ss <= 59:
            return hh * 3600 + mm * 60 + ss
    except ValueError:
        return None
    return None


def _is_stale_time_regression(p_time: str, q_time: str, mkt: str, src: str) -> bool:
    """Return True only for genuine backward timestamp jumps, allowing midnight rollover."""
    p_sec = _hms_to_seconds(p_time)
    q_sec = _hms_to_seconds(q_time)
    if p_sec is None or q_sec is None or q_sec >= p_sec:
        return False
    # Futures/Global overnight session (15:00..23:59 -> 00:00..08:59) shares the same trading date across midnight
    if mkt in {"fut", "global"} and p_sec >= 15 * 3600 and q_sec < 9 * 3600:
        return False
    # Local XQ DDE wall-clock heartbeat also rolls 23:59:59 -> 00:00:00 overnight before 09:00 spot open
    if src == "xq_dde" and p_sec >= 22 * 3600 and q_sec < 9 * 3600:
        return False
    # Ignore minor <= 5s clock jitter
    return (p_sec - q_sec) > 5


def validate_quote(
    code: str,
    quote: dict[str, Any] | None,
    market: str = "",
    prev_valid: dict[str, Any] | None = None,
    prev_age_sec: float | None = None,
    require_today: bool = False,
) -> tuple[bool, str, dict[str, Any] | None]:
    """Validate an incoming quote before accepting it into caches or responses.

    Returns `(is_valid, reason, normalized_quote)`.
    """
    if not isinstance(quote, dict):
        return False, "not_a_dict", None

    src = str(quote.get("source") or "unknown").strip()
    mkt = _classify_market(code, market or str(quote.get("market") or ""))

    price = _to_finite_float(quote.get("price"))
    if price is None or price <= 0:
        _record_rejection("quote", code, src, "invalid_price", f"price={quote.get('price')}")
        return False, "invalid_price", None

    # Date sanity
    today_tw = _now_tw().date()
    today_str = today_tw.strftime("%Y/%m/%d")
    q_date_raw = quote.get("date")
    q_date_str = ""
    if q_date_raw:
        parsed_d = _parse_ymd_date(q_date_raw)
        if not parsed_d:
            _record_rejection("quote", code, src, "invalid_date", f"date={q_date_raw}")
            return False, "invalid_date", None
        q_date_str, q_dt = parsed_d
        # Reject impossible future dates (> tomorrow for futures/global, > today for TW spot)
        max_future_days = 3 if mkt in {"fut", "global"} else 1
        if (q_dt - today_tw).days > max_future_days:
            _record_rejection("quote", code, src, "future_date", f"date={q_date_str}")
            return False, "future_date", None
        # Taiwan spot/index never trade on Saturday/Sunday
        if mkt in {"tse", "otc", "idx"} and q_dt.weekday() >= 5:
            _record_rejection("quote", code, src, "weekend_date_tw", f"date={q_date_str}")
            return False, "weekend_date_tw", None
        if require_today and q_date_str < today_str:
            _record_rejection("quote", code, src, "stale_not_today", f"date={q_date_str}<{today_str}")
            return False, "stale_not_today", None

    # OHLC structural sanity
    op = _to_finite_float(quote.get("open"))
    hi = _to_finite_float(quote.get("high"))
    lo = _to_finite_float(quote.get("low"))
    prev_c = _to_finite_float(quote.get("prevClose"))
    vol = _to_finite_float(quote.get("volume"))

    if vol is not None and vol < 0:
        _record_rejection("quote", code, src, "negative_volume", f"vol={vol}")
        return False, "negative_volume", None

    for lbl, val in (("open", op), ("high", hi), ("low", lo)):
        if val is not None and val <= 0:
            # Treat explicit negative as corrupt; zero on optional field can be healed only if not corrupt
            if val < 0:
                _record_rejection("quote", code, src, "negative_ohlc", f"{lbl}={val}")
                return False, "negative_ohlc", None

    if hi is not None and hi > 0 and lo is not None and lo > 0:
        if hi < lo * 0.995:
            _record_rejection("quote", code, src, "ohlc_high_lt_low", f"H={hi}<L={lo}")
            return False, "ohlc_high_lt_low", None
        # Reject absurd 3x intraday spike corruption
        if hi > price * 2.5 or lo < price * 0.35:
            _record_rejection("quote", code, src, "ohlc_corrupt_range", f"P={price},H={hi},L={lo}")
            return False, "ohlc_corrupt_range", None

    # Extreme jump sanity vs prevClose (catches 10x decimal shift or wrong-symbol mapping)
    if prev_c is not None and prev_c > 0:
        ratio = price / prev_c
        if mkt in {"idx", "fut"}:
            # Taiwan index/futures daily limit is ±10%; allow ±18% safety margin
            if ratio > 1.18 or ratio < 0.82:
                _record_rejection("quote", code, src, "abnormal_price_jump", f"P={price},prev={prev_c}")
                return False, "abnormal_price_jump", None
        elif mkt in {"tse", "otc"}:
            # Allow generous ±45% (covers rare IPO honeymoon days) while rejecting 10x corrupt ticks
            if ratio > 1.45 or ratio < 0.55:
                _record_rejection("quote", code, src, "abnormal_price_jump", f"P={price},prev={prev_c}")
                return False, "abnormal_price_jump", None
        else:
            if ratio > 5.0 or ratio < 0.2:
                _record_rejection("quote", code, src, "abnormal_price_jump", f"P={price},prev={prev_c}")
                return False, "abnormal_price_jump", None

    # Cross-check against previously accepted valid quote (anti-regression & P1 XQ protection)
    if isinstance(prev_valid, dict):
        p_src = str(prev_valid.get("source") or "unknown")
        p_tier, _ = source_tier_info(p_src)
        cur_tier, _ = source_tier_info(src)
        p_date = str(prev_valid.get("date") or "")[:10]
        p_time = str(prev_valid.get("time") or "")[:8]
        q_time = str(quote.get("time") or "")[:8]

        # 1) Never regress to an older trading date (but never let a lower-tier P2~P5 quote block live P1 XQ takeover)
        if p_date and q_date_str and q_date_str < p_date:
            if not (cur_tier == 1 and p_tier > 1):
                _record_rejection("quote", code, src, "stale_date_regression", f"{q_date_str}<{p_date}")
                return False, "stale_date_regression", None

        # 2) Same-day protection
        if p_date and q_date_str == p_date:
            # Never let a lower-tier source overwrite a fresh P1 XQ quote (priority routing, not a data error)
            if p_tier == 1 and cur_tier > 1 and (prev_age_sec is None or prev_age_sec < 20.0):
                return False, "priority_kept_xq", None
            # During market hours, never let EOD snapshot overwrite an already-verified live quote
            if p_src in LIVE_SOURCES and src in EOD_SOURCES and _is_market_open_tw_cash():
                _record_rejection("quote", code, src, "eod_downgrade_blocked", f"{src} cannot overwrite {p_src}")
                return False, "eod_downgrade_blocked", None
            # Same-tier timestamp regression (midnight-rollover safe for overnight futures/global & XQ wall-clock)
            if p_src == src and _is_stale_time_regression(p_time, q_time, mkt, src):
                _record_rejection("quote", code, src, "stale_time_regression", f"{q_time}<{p_time}")
                return False, "stale_time_regression", None
            # Catch sudden same-day corrupt spike vs last verified tick from same source
            p_px = _to_finite_float(prev_valid.get("price"))
            if p_px and p_px > 0 and p_src == src and (prev_age_sec is None or prev_age_sec < 30.0):
                tick_jump = abs(price - p_px) / p_px
                max_tick_jump = 0.08 if mkt in {"idx", "fut"} else (0.15 if mkt in {"tse", "otc"} else 0.35)
                if tick_jump > max_tick_jump:
                    _record_rejection("quote", code, src, "sudden_tick_glitch", f"{p_px}->{price} ({tick_jump*100:.1f}%)")
                    return False, "sudden_tick_glitch", None

    # Build clean normalized copy
    tier_rank, tier_lbl = source_tier_info(src)
    norm = dict(quote)
    norm["code"] = code
    norm["price"] = round(price, 4 if price < 20 and mkt == "global" else 2)
    if op is not None and op > 0:
        norm["open"] = round(op, 4 if price < 20 and mkt == "global" else 2)
    else:
        norm["open"] = norm["price"]
    h_eff = max(hi if (hi is not None and hi > 0) else norm["price"], norm["open"], norm["price"])
    l_eff = min(lo if (lo is not None and lo > 0) else norm["price"], norm["open"], norm["price"])
    norm["high"] = round(h_eff, 4 if price < 20 and mkt == "global" else 2)
    norm["low"] = round(l_eff, 4 if price < 20 and mkt == "global" else 2)
    if prev_c is not None and prev_c > 0:
        norm["prevClose"] = round(prev_c, 4 if price < 20 and mkt == "global" else 2)
    if vol is not None:
        norm["volume"] = int(round(vol))
    if q_date_str:
        norm["date"] = q_date_str
    norm["gatewayVerified"] = True
    norm["gatewayTier"] = tier_rank
    norm["gatewayTierLabel"] = tier_lbl
    return True, "ok", norm


def _is_valid_intraday_slot(date_str: str, market: str) -> bool:
    if len(date_str) < 16 or " " not in date_str:
        return True
    try:
        ymd, hm = date_str[:16].split(" ", 1)
        d_obj = dt.datetime.strptime(ymd, "%Y/%m/%d").date()
        hh, mm = int(hm[:2]), int(hm[3:5])
    except Exception:
        return False
    wd = d_obj.weekday()
    mins = hh * 60 + mm
    if market == "global":
        return True
    if market == "fut":
        if wd == 6:
            return False
        if wd == 5:
            return mins <= 305
        return (525 <= mins <= 825) or (mins >= 900) or (wd >= 1 and mins <= 305)
    # Taiwan cash equities / TAIEX / TPEx
    return wd < 5 and (540 <= mins <= 815)


def validate_kline_bars(
    code: str,
    bars: list[dict[str, Any]] | None,
    market: str = "",
    is_intraday: bool = False,
    source: str = "kline",
) -> tuple[list[dict[str, Any]], int]:
    """Sanitize and validate K-line bars before caching or serving to charts/indicators.

    Removes corrupt OHLC, negative volume, holiday zero-volume flat phantom bars,
    and out-of-session intraday timestamps. Returns `(clean_bars, rejected_count)`.
    """
    if not isinstance(bars, list) or not bars:
        return [], 0

    mkt = _classify_market(code, market)
    by_date: dict[str, dict[str, Any]] = {}
    rejected = 0

    for raw in bars:
        if not isinstance(raw, dict):
            rejected += 1
            continue
        d_str = str(raw.get("date") or "").strip()
        if not d_str:
            rejected += 1
            continue

        o = _to_finite_float(raw.get("open"))
        h = _to_finite_float(raw.get("high"))
        l = _to_finite_float(raw.get("low"))
        c = _to_finite_float(raw.get("close"))
        v = _to_finite_float(raw.get("volume"))
        if o is None or h is None or l is None or c is None or min(o, h, l, c) <= 0:
            rejected += 1
            _record_rejection("bar", code, source, "invalid_bar_ohlc", f"date={d_str}")
            continue
        if v is not None and v < 0:
            rejected += 1
            _record_rejection("bar", code, source, "negative_bar_volume", f"date={d_str},vol={v}")
            continue
        if h < l * 0.995:
            rejected += 1
            _record_rejection("bar", code, source, "bar_high_lt_low", f"date={d_str},H={h}<L={l}")
            continue
        # Reject corrupt single-bar spike wicks on TW instruments
        if mkt in {"tse", "otc", "idx", "fut"}:
            body_max = max(o, c)
            body_min = min(o, c)
            if h > body_max * 1.45 or l < body_min * 0.55:
                rejected += 1
                _record_rejection("bar", code, source, "bar_corrupt_spike", f"date={d_str},O={o},H={h},L={l},C={c}")
                continue
        # Reject zero-volume flat holiday phantom bars on Taiwan cash equities daily series
        if (not is_intraday) and mkt in {"tse", "otc"}:
            if (v is None or v <= 0) and (o == h == l == c):
                rejected += 1
                _record_rejection("bar", code, source, "zero_vol_flat_bar", f"date={d_str},P={c}")
                continue
        # Reject invalid session timestamps on intraday bars
        if is_intraday and not _is_valid_intraday_slot(d_str, mkt):
            rejected += 1
            _record_rejection("bar", code, source, "invalid_session_time", f"date={d_str}")
            continue

        bar = dict(raw)
        h_fix = max(h, o, c)
        l_fix = min(l, o, c)
        bar["high"] = h_fix
        bar["low"] = l_fix
        if v is not None:
            bar["volume"] = v
        by_date[d_str] = bar

    clean = [by_date[k] for k in sorted(by_date.keys())]
    if rejected > 0 and clean:
        for i in range(len(clean)):
            if i > 0:
                clean[i]["prevClose"] = clean[i - 1]["close"]
                if "adjClose" in clean[i - 1]:
                    clean[i]["adjPrevClose"] = clean[i - 1]["adjClose"]
            elif "prevClose" not in clean[i] or not clean[i]["prevClose"]:
                clean[i]["prevClose"] = clean[i]["open"]
    if clean:
        _record_accepted(source)
    return clean, rejected


def _fetch_single_yahoo_live(code: str, market: str, require_today_date: str | None = None) -> dict[str, Any] | None:
    mkt = _classify_market(code, market)
    cu = code.upper()
    if mkt == "global":
        y_sym = code
    elif cu in {"TAIEX", "^TWII"}:
        y_sym = "^TWII"
    elif cu in {"TPEX", "^TWOII"}:
        y_sym = "^TWOII"
    elif mkt == "fut":
        return None
    else:
        sfx = "TWO" if mkt == "otc" else "TW"
        y_sym = f"{code}.{sfx}"

    url = f"https://query1.finance.yahoo.com/v8/finance/chart/{urllib.parse.quote(y_sym)}?range=1d&interval=5m"
    try:
        req = urllib.request.Request(url, headers=HTTP_HEADERS)
        with urllib.request.urlopen(req, context=SSL_CTX, timeout=5.0) as resp:
            payload = json.loads(resp.read().decode("utf-8", errors="replace"))
        res = (payload.get("chart", {}).get("result") or [None])[0]
        if not res:
            return None
        meta = res.get("meta") or {}
        price = _to_finite_float(meta.get("regularMarketPrice"))
        reg_ts = meta.get("regularMarketTime")
        if price is None or price <= 0 or not reg_ts:
            return None
        dt_tw = dt.datetime.fromtimestamp(int(reg_ts), TZ_TW)
        q_date = dt_tw.strftime("%Y/%m/%d")
        if require_today_date and q_date < require_today_date:
            return None
        prev_c = _to_finite_float(meta.get("chartPreviousClose")) or _to_finite_float(meta.get("previousClose")) or price
        hi = _to_finite_float(meta.get("regularMarketDayHigh")) or price
        lo = _to_finite_float(meta.get("regularMarketDayLow")) or price
        vol_raw = _to_finite_float(meta.get("regularMarketVolume"))
        vol_val = (
            int(round(vol_raw)) if mkt in {"global", "idx"}
            else (int(round(vol_raw / 1000.0)) if (vol_raw is not None and vol_raw >= 0) else None)
        )
        quote_ind = (res.get("indicators", {}).get("quote") or [{}])[0]
        opens = [float(x) for x in (quote_ind.get("open") or []) if x is not None and float(x) > 0]
        op = opens[0] if opens else prev_c
        return {
            "code": code,
            "market": mkt,
            "price": round(float(price), 2),
            "prevClose": round(float(prev_c), 2),
            "open": round(float(op), 2),
            "high": round(float(max(hi, op, price)), 2),
            "low": round(float(min(lo, op, price)), 2),
            "volume": vol_val,
            "date": q_date,
            "time": dt_tw.strftime("%H:%M:%S"),
            "source": "yahoo_global" if mkt == "global" else "yahoo_live",
        }
    except Exception:  # noqa: BLE001
        return None


def fetch_yahoo_live_batch(
    pairs: list[tuple[str, str]],
    require_today_date: str | None = None,
    max_workers: int = 10,
    ttl_sec: float = 25.0,
) -> dict[str, dict[str, Any]]:
    """Shared P3 Yahoo Finance v8 live intraday fetcher with TTL cache."""
    if not pairs:
        return {}
    now = time.monotonic()
    out: dict[str, dict[str, Any]] = {}
    need: list[tuple[str, str]] = []
    seen: set[str] = set()

    with _YF_LIVE_LOCK:
        for raw_c, mkt in pairs:
            c = str(raw_c or "").strip()
            if not c or c in seen:
                continue
            seen.add(c)
            hit = _YF_LIVE_CACHE.get(c)
            if hit and (now - hit[0]) < ttl_sec:
                if hit[1] is not None:
                    if not require_today_date or str(hit[1].get("date") or "") >= require_today_date:
                        out[c] = dict(hit[1])
                continue
            need.append((c, mkt))

    if not need:
        return out

    fetched: dict[str, dict[str, Any] | None] = {}
    with concurrent.futures.ThreadPoolExecutor(max_workers=min(max_workers, len(need))) as pool:
        futs = {
            pool.submit(_fetch_single_yahoo_live, c, m, require_today_date): c
            for c, m in need
        }
        for fut in concurrent.futures.as_completed(futs):
            c = futs[fut]
            try:
                fetched[c] = fut.result()
            except Exception:  # noqa: BLE001
                fetched[c] = None

    ts = time.monotonic()
    with _YF_LIVE_LOCK:
        if len(_YF_LIVE_CACHE) > 2500:
            _YF_LIVE_CACHE.clear()
        for c, q in fetched.items():
            _YF_LIVE_CACHE[c] = (ts, q)
            if q is not None:
                out[c] = dict(q)
    return out


def _fut_trading_date_tw(include_night: bool = True) -> str:
    now = _now_tw()
    d = now.date()
    hhmm = now.hour * 100 + now.minute
    if include_night:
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
    elif hhmm < 845:
        d -= dt.timedelta(days=1)
        while d.weekday() >= 5:
            d -= dt.timedelta(days=1)
    return d.strftime("%Y/%m/%d")


def _to_cnyes_symbol(code: str, market: str = "") -> str | None:
    c = str(code or "").strip()
    cu = c.upper()
    if not c:
        return None
    if cu in {"TAIEX", "^TWII"}:
        return "TWS:TSE01:INDEX"
    if cu in {"TPEX", "^TWOII"}:
        return "TWS:OTC01:INDEX"
    if cu in CNYES_GLOBAL_INDEX_MAP:
        return CNYES_GLOBAL_INDEX_MAP[cu]
    if "*" in cu or cu.startswith("FITX") or market == "fut":
        # TWF:TXF:FUTURES follows active day/night TAIFEX front-month contract
        if "FITXN" in cu or "TXN" in cu or cu.endswith("N*1"):
            return "TWF:TXF:FUTURES"
        return None
    mkt = _classify_market(c, market)
    if mkt == "global":
        if re.fullmatch(r"[A-Z]{1,5}(?:\.[A-Z])?", cu):
            return f"USS:{cu}:STOCK"
        return None
    if re.fullmatch(r"[0-9A-Za-z]{4,6}", c):
        return f"TWS:{c}:STOCK"
    return None


def fetch_cnyes_live_batch(
    pairs: list[tuple[str, str]],
    ttl_sec: float = 4.0,
) -> dict[str, dict[str, Any]]:
    """P2 cnyes (鉅亨網) real-time batch fetcher covering TW stocks/indices, TXF futures, global indices, and US stocks."""
    if not pairs:
        return {}
    now = time.monotonic()
    out: dict[str, dict[str, Any]] = {}
    sym_to_req: dict[str, tuple[str, str]] = {}
    with _CNYES_LIVE_LOCK:
        for raw_c, mkt in pairs:
            c = str(raw_c or "").strip()
            if not c:
                continue
            hit = _CNYES_LIVE_CACHE.get(c)
            if hit and (now - hit[0]) < ttl_sec:
                if hit[1] is not None:
                    out[c] = dict(hit[1])
                continue
            csym = _to_cnyes_symbol(c, mkt)
            if csym and csym not in sym_to_req:
                sym_to_req[csym] = (c, _classify_market(c, mkt))

    if not sym_to_req:
        return out

    headers = {**HTTP_HEADERS, "Accept": "application/json", "Referer": "https://www.cnyes.com/"}
    csyms = list(sym_to_req.keys())
    fetched: dict[str, dict[str, Any] | None] = {c: None for (c, _m) in sym_to_req.values()}
    chunk_size = 40
    for start in range(0, len(csyms), chunk_size):
        chunk = csyms[start:start + chunk_size]
        url = "https://ws.api.cnyes.com/ws/api/v1/quote/quotes/" + urllib.parse.quote(",".join(chunk), safe=":,")
        try:
            req = urllib.request.Request(url, headers=headers)
            with urllib.request.urlopen(req, context=SSL_CTX, timeout=6) as resp:
                payload = json.loads(resp.read().decode("utf-8", errors="replace"))
            items = payload.get("data") if isinstance(payload, dict) else None
            if not isinstance(items, list):
                continue
            for it in items:
                if not isinstance(it, dict):
                    continue
                csym = str(it.get("0") or "").strip()
                mapped = sym_to_req.get(csym)
                if not mapped:
                    continue
                code, mkt = mapped
                price = _to_finite_float(it.get("6"))
                if price is None or price <= 0:
                    continue
                prev_c = _to_finite_float(it.get("21")) or price
                op = _to_finite_float(it.get("19")) or price
                hi = _to_finite_float(it.get("12")) or max(op, price)
                lo = _to_finite_float(it.get("13")) or min(op, price)
                vol_raw = _to_finite_float(it.get("200013")) or _to_finite_float(it.get("800001")) or 0.0
                ts_raw = _to_finite_float(it.get("200007"))
                now_tw = _now_tw()
                if ts_raw and ts_raw > 1_000_000_000:
                    dt_tw = dt.datetime.fromtimestamp(int(ts_raw), TZ_TW)
                    t_str = dt_tw.strftime("%H:%M:%S")
                    if mkt == "fut":
                        d_str = _fut_trading_date_tw(include_night=True)
                    else:
                        d_str = dt_tw.strftime("%Y/%m/%d")
                else:
                    t_str = now_tw.strftime("%H:%M:%S")
                    d_str = _fut_trading_date_tw(include_night=True) if mkt == "fut" else now_tw.strftime("%Y/%m/%d")
                # 台股現貨／指數在 09:00 開盤前不可誤標為今日日期，避免比 P1 XQ 日期超前 1 天而卡住 P1 接管
                if mkt in {"tse", "otc", "idx"}:
                    d_cash = now_tw.date()
                    if d_cash.weekday() == 5:
                        d_cash -= dt.timedelta(days=1)
                    elif d_cash.weekday() == 6:
                        d_cash -= dt.timedelta(days=2)
                    elif (now_tw.hour * 100 + now_tw.minute) < 900:
                        d_cash -= dt.timedelta(days=1)
                        while d_cash.weekday() >= 5:
                            d_cash -= dt.timedelta(days=1)
                    max_cash_d = d_cash.strftime("%Y/%m/%d")
                    if d_str > max_cash_d:
                        d_str = max_cash_d
                src_name = "cnyes_global" if mkt == "global" else "cnyes_live"
                fetched[code] = {
                    "code": code,
                    "name": str(it.get("200009") or code),
                    "market": mkt,
                    "price": price,
                    "open": op,
                    "high": max(hi, op, price),
                    "low": min(lo, op, price),
                    "prevClose": prev_c,
                    "volume": int(round(vol_raw)),
                    "time": t_str,
                    "date": d_str,
                    "source": src_name,
                }
        except Exception:  # noqa: BLE001
            continue

    ts = time.monotonic()
    with _CNYES_LIVE_LOCK:
        if len(_CNYES_LIVE_CACHE) > 2500:
            _CNYES_LIVE_CACHE.clear()
        for c, q in fetched.items():
            _CNYES_LIVE_CACHE[c] = (ts, q)
            if q is not None:
                out[c] = dict(q)
    return out


def fetch_taifex_live_futures(codes: list[str], ttl_sec: float = 2.0) -> dict[str, dict[str, Any]]:
    """P2 TAIFEX official real-time futures quotes (supports both 08:45-13:45 day & 15:00-05:00 night sessions)."""
    if not codes:
        return {}
    now_mono = time.monotonic()
    now_tw = _now_tw()
    hhmm = now_tw.hour * 100 + now_tw.minute
    want_night_now = hhmm >= 1455 or hhmm <= 510

    out: dict[str, dict[str, Any]] = {}
    need_mt: set[str] = set()
    code_mt_map: dict[str, tuple[str, bool]] = {}
    with _TAIFEX_LIVE_LOCK:
        for raw_c in codes:
            c = str(raw_c or "").strip()
            if not c:
                continue
            cu = c.upper()
            is_full = ("FITXN" in cu) or ("TXN" in cu) or cu.endswith("N*1")
            mt = "1" if (is_full and want_night_now) else "0"
            code_mt_map[c] = (mt, is_full)
            hit = _TAIFEX_LIVE_CACHE.get(f"{c}:{mt}")
            if hit and (now_mono - hit[0]) < ttl_sec:
                if hit[1] is not None:
                    out[c] = dict(hit[1])
                continue
            need_mt.add(mt)

    if not need_mt:
        return out

    mt_quotes: dict[str, dict[str, Any]] = {}
    headers = {**HTTP_HEADERS, "Content-Type": "application/json", "Referer": "https://mis.taifex.com.tw/"}
    for mt in need_mt:
        try:
            body = json.dumps({
                "MarketType": mt,
                "SymbolType": "F",
                "KindID": "1",
                "CID": "TXF",
                "ExpireMonth": "",
                "RowSize": "全部",
            }).encode("utf-8")
            req = urllib.request.Request("https://mis.taifex.com.tw/futures/api/getQuoteList", data=body, headers=headers)
            with urllib.request.urlopen(req, context=SSL_CTX, timeout=5) as resp:
                data = json.loads(resp.read().decode("utf-8", errors="replace"))
            for item in data.get("RtData", {}).get("QuoteList", []):
                sid = str(item.get("SymbolID") or "")
                if not sid or sid.endswith(("-P", "-S")):
                    continue
                px = _to_finite_float(item.get("CLastPrice"))
                if px is None or px <= 0:
                    continue
                op = _to_finite_float(item.get("COpenPrice")) or px
                hi = _to_finite_float(item.get("CHighPrice")) or max(op, px)
                lo = _to_finite_float(item.get("CLowPrice")) or min(op, px)
                ref = _to_finite_float(item.get("CRefPrice")) or op
                vol = _to_finite_float(item.get("CTotalVolume")) or 0.0
                bid = _to_finite_float(item.get("CBestBidPrice"))
                ask = _to_finite_float(item.get("CBestAskPrice"))
                ct = str(item.get("CTime") or "").zfill(6)
                t_str = f"{ct[:2]}:{ct[2:4]}:{ct[4:6]}" if len(ct) >= 6 and ct[:6].isdigit() else now_tw.strftime("%H:%M:%S")
                mt_quotes[mt] = {
                    "price": px,
                    "open": op,
                    "high": max(hi, op, px),
                    "low": min(lo, op, px),
                    "prevClose": ref,
                    "volume": int(round(vol)),
                    "bid": bid,
                    "ask": ask,
                    "time": t_str,
                    "source": "taifex",
                }
                break
        except Exception:  # noqa: BLE001
            continue

    ts = time.monotonic()
    with _TAIFEX_LIVE_LOCK:
        for c, (mt, is_full) in code_mt_map.items():
            if c in out:
                continue
            raw_q = mt_quotes.get(mt)
            if raw_q:
                q_obj = {
                    **raw_q,
                    "code": c,
                    "name": "台指期近全" if is_full else "台指期近(日盤)",
                    "market": "fut",
                    "date": _fut_trading_date_tw(include_night=is_full),
                }
                _TAIFEX_LIVE_CACHE[f"{c}:{mt}"] = (ts, q_obj)
                out[c] = dict(q_obj)
            else:
                _TAIFEX_LIVE_CACHE[f"{c}:{mt}"] = (ts, None)
    return out


def ingest_live_quote(
    code: str,
    quote: dict[str, Any] | None,
    market: str = "",
    prev_valid: dict[str, Any] | None = None,
) -> tuple[bool, str, dict[str, Any] | None]:
    """Validate and record a direct live stream quote (e.g. P1 XQ DDE) into gateway state."""
    ok, reason, norm = validate_quote(
        code=code,
        quote=quote,
        market=market,
        prev_valid=prev_valid,
    )
    if ok and norm is not None:
        _record_accepted(str(norm.get("source") or "xq_dde"))
        with _AUDIT_LOCK:
            if len(_LAST_VALID_QUOTES) > 3500:
                _LAST_VALID_QUOTES.clear()
            _LAST_VALID_QUOTES[code] = (time.monotonic(), norm)
    return ok, reason, norm


def resolve_quote(
    code: str,
    market: str,
    candidates: list[dict[str, Any] | None],
    prev_valid: dict[str, Any] | None = None,
    require_today: bool = False,
    allow_xq_failover: bool = False,
) -> dict[str, Any] | None:
    """Select the highest-priority candidate that passes strict validation.

    Priority is enforced automatically:
      P1 XQ DDE -> P2 Official (cnyes/TAIFEX/MIS) -> P3 Yahoo -> P4 EOD -> P5 Local Cache.
    """
    now = time.monotonic()
    cached_prev = prev_valid
    prev_age: float | None = None
    with _AUDIT_LOCK:
        hit = _LAST_VALID_QUOTES.get(code)
        if hit:
            prev_age = now - hit[0]
            if cached_prev is None:
                cached_prev = hit[1]
    if allow_xq_failover:
        prev_age = max(prev_age or 999.0, 999.0)

    # Sort candidates by freshness (newer date first) then strict source tier (P1 XQ -> P2 MIS -> P3 Yahoo -> P4 EOD -> P5 Cache)
    # During Taiwan cash pre-market (08:30~08:59), prioritize official TWSE/TPEx MIS trial-matching (`pz`) over cnyes.
    now_tw_rq = _now_tw()
    in_tw_premarket = now_tw_rq.weekday() < 5 and (830 <= (now_tw_rq.hour * 100 + now_tw_rq.minute) < 900)
    valid_cands = [c for c in candidates if isinstance(c, dict)]
    def _cand_sort_key(q: dict[str, Any]) -> tuple[int, int, int]:
        d_str = str(q.get("date") or "")[:10].replace("-", "/")
        src_s = str(q.get("source") or "")
        # Invert date freshness bucket: today/newer comes before older dates
        tier = source_tier_info(src_s)[0]
        date_rank = 0
        if len(d_str) == 10:
            try:
                date_rank = -int(d_str.replace("/", ""))
            except ValueError:
                date_rank = 0
        sub_rank = 0
        if in_tw_premarket and tier == 2:
            sub_rank = 0 if (src_s == "twse_mis" or q.get("preMarket")) else 1
        return (date_rank, tier, sub_rank)
    valid_cands.sort(key=_cand_sort_key)

    for cand in valid_cands:
        ok, _reason, norm = validate_quote(
            code=code,
            quote=cand,
            market=market,
            prev_valid=cached_prev,
            prev_age_sec=prev_age,
            require_today=require_today,
        )
        if ok and norm is not None:
            _record_accepted(str(norm.get("source") or "unknown"))
            with _AUDIT_LOCK:
                if len(_LAST_VALID_QUOTES) > 3500:
                    _LAST_VALID_QUOTES.clear()
                _LAST_VALID_QUOTES[code] = (now, norm)
            return norm

    # If all fresh candidates failed validation, fall back to last verified valid quote if acceptable
    if cached_prev is not None:
        if not require_today or str(cached_prev.get("date") or "") >= _now_tw().strftime("%Y/%m/%d"):
            return dict(cached_prev)
    return None


def resolve_quotes_batch(
    symbols: list[tuple[str, str]],
    dde_quotes: dict[str, dict[str, Any]] | None = None,
    cnyes_quotes: dict[str, dict[str, Any]] | None = None,
    taifex_quotes: dict[str, dict[str, Any]] | None = None,
    mis_quotes: dict[str, dict[str, Any]] | None = None,
    yahoo_quotes: dict[str, dict[str, Any]] | None = None,
    snap_quotes: dict[str, dict[str, Any]] | None = None,
    local_quotes: dict[str, dict[str, Any]] | None = None,
    require_today: bool = False,
) -> dict[str, dict[str, Any]]:
    """Resolve and validate quotes for a symbol list in strict P1->P2->P3->P4->P5 order."""
    dde = dde_quotes or {}
    cnyes = cnyes_quotes or {}
    taifex = taifex_quotes or {}
    mis = mis_quotes or {}
    yf = yahoo_quotes or {}
    snap = snap_quotes or {}
    loc = local_quotes or {}

    out: dict[str, dict[str, Any]] = {}
    seen: set[str] = set()
    for raw_c, mkt in symbols:
        c = str(raw_c or "").strip()
        if not c or c in seen:
            continue
        seen.add(c)
        cands: list[dict[str, Any] | None] = []
        if c in dde and isinstance(dde[c], dict):
            q1 = dict(dde[c])
            q1.setdefault("source", "xq_dde")
            cands.append(q1)
        if c in taifex and isinstance(taifex[c], dict):
            qt = dict(taifex[c])
            qt.setdefault("source", "taifex")
            cands.append(qt)
        if c in cnyes and isinstance(cnyes[c], dict):
            qc = dict(cnyes[c])
            qc.setdefault("source", "cnyes_live")
            cands.append(qc)
        if c in mis and isinstance(mis[c], dict):
            q2 = dict(mis[c])
            q2.setdefault("source", "twse_mis")
            cands.append(q2)
        if c in yf and isinstance(yf[c], dict):
            q3 = dict(yf[c])
            q3.setdefault("source", "yahoo_live")
            cands.append(q3)
        if c in snap and isinstance(snap[c], dict):
            cands.append(snap[c])
        if c in loc and isinstance(loc[c], dict):
            q4 = dict(loc[c])
            q4.setdefault("source", "local_cache")
            cands.append(q4)

        resolved = resolve_quote(c, mkt, cands, require_today=require_today)
        if resolved is not None:
            out[c] = resolved
    return out


def get_data_health_report(
    dde_connected: bool = False,
    dde_service: str | None = None,
    active_source: str = "unknown",
) -> dict[str, Any]:
    """Return real-time gateway health, source acceptance counts, and rejected anomalies."""
    with _AUDIT_LOCK:
        accepted = dict(_ACCEPTED_BY_SOURCE)
        rejected_reasons = dict(_REJECTED_BY_REASON)
        rejected_total = _REJECTED_TOTAL
        recent = list(_RECENT_REJECTIONS)[:25]
        cached_valid_count = len(_LAST_VALID_QUOTES)

    accepted_total = sum(accepted.values())
    return {
        "ok": True,
        "updatedAt": _now_tw().strftime("%Y/%m/%d %H:%M:%S"),
        "xqOnline": bool(dde_connected),
        "xqService": dde_service,
        "activePrimarySource": active_source,
        "priorityOrder": [
            "P1: XQ DDE (在線第一優先)",
            "P2: 鉅亨網 cnyes / 期交所 TAIFEX / 證交所官方 MIS 即時",
            "P3: Yahoo Finance v8 即時備援",
            "P4: 證交所/櫃買官方收盤快照",
            "P5: 本機最近有效快取",
        ],
        "acceptedTotal": accepted_total,
        "acceptedBySource": accepted,
        "rejectedTotal": rejected_total,
        "rejectedByReason": rejected_reasons,
        "verifiedQuoteCacheCount": cached_valid_count,
        "recentRejections": recent,
    }
