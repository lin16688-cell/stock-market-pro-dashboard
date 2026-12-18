#!/usr/bin/env python3
"""Fetch real Taiwan stock historical K-line, institutional, margin, valuation, and
quarterly profitability data from TWSE, TPEx, and MOPS public endpoints.

Supports:
1. Full-market directory generation (`data/market_directory.json`) covering all TWSE & TPEx stocks/ETFs.
2. Pre-fetching configured watchlist stocks (`config/stocks.json`) into `data/<code>.json`.
3. On-demand single-stock fetching (`fetch_single_stock`) for any TSE or OTC symbol.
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

ROOT_DIR = Path(__file__).resolve().parent.parent
CONFIG_PATH = ROOT_DIR / "config" / "stocks.json"
DATA_DIR = ROOT_DIR / "data"
MOPS_CACHE_PATH = DATA_DIR / "mops_cache.json"
DIRECTORY_PATH = DATA_DIR / "market_directory.json"

SSL_CTX = ssl._create_unverified_context()
HEADERS = {
    "User-Agent": (
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
        "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36"
    ),
    "Accept-Language": "zh-TW,zh;q=0.9,en;q=0.8",
}


def http_get_text(url: str, timeout: int = 20, retries: int = 3) -> str:
    last_err: Exception | None = None
    for attempt in range(retries):
        try:
            req = urllib.request.Request(url, headers=HEADERS)
            with urllib.request.urlopen(req, context=SSL_CTX, timeout=timeout) as resp:
                return resp.read().decode("utf-8", errors="replace")
        except Exception as err:  # noqa: BLE001
            last_err = err
            time.sleep(0.8 * (attempt + 1))
    raise RuntimeError(f"Failed GET {url}: {last_err}")


def http_get_json(url: str, timeout: int = 20) -> Any:
    return json.loads(http_get_text(url, timeout=timeout))


def parse_num(raw: Any) -> float | None:
    if raw is None:
        return None
    s = str(raw).replace(",", "").replace("+", "").replace("X", "").strip()
    if s in {"", "-", "--", "---", "N/A", "除息", "除權", "除權息"}:
        return None
    try:
        return float(s)
    except ValueError:
        return None


def roc_date_to_west(roc_str: str) -> str:
    parts = roc_str.strip().split("/")
    year = int(parts[0]) + 1911
    return f"{year:04d}/{int(parts[1]):02d}/{int(parts[2]):02d}"


def month_range_back(months: int) -> list[dt.date]:
    today = dt.date.today()
    y, m = today.year, today.month
    result: list[dt.date] = []
    for _ in range(months):
        result.append(dt.date(y, m, 1))
        m -= 1
        if m == 0:
            m = 12
            y -= 1
    result.reverse()
    return result


# ---------------------------------------------------------------------------
# Full-market directory (TWSE + TPEx)
# ---------------------------------------------------------------------------
def build_market_directory() -> list[dict[str, str]]:
    """Fetch all listed (TWSE) and OTC (TPEx) stocks & ETFs in 2 requests."""
    items_by_code: dict[str, dict[str, str]] = {}

    try:
        twse_rows = http_get_json("https://openapi.twse.com.tw/v1/exchangeReport/STOCK_DAY_ALL")
        for row in twse_rows:
            code = str(row.get("Code", "")).strip()
            name = str(row.get("Name", "")).strip()
            if code and name:
                items_by_code[code] = {"code": code, "name": name, "market": "tse"}
    except Exception as err:  # noqa: BLE001
        print(f"[WARN] TWSE STOCK_DAY_ALL: {err}")

    try:
        tpex_rows = http_get_json("https://www.tpex.org.tw/openapi/v1/tpex_mainboard_quotes")
        for row in tpex_rows:
            code = str(row.get("SecuritiesCompanyCode", "")).strip()
            name = str(row.get("CompanyName", "")).strip()
            if code and name and code not in items_by_code:
                items_by_code[code] = {"code": code, "name": name, "market": "otc"}
    except Exception as err:  # noqa: BLE001
        print(f"[WARN] TPEX mainboard_quotes: {err}")

    directory = sorted(items_by_code.values(), key=lambda x: x["code"])
    if directory:
        DATA_DIR.mkdir(parents=True, exist_ok=True)
        now_iso = dt.datetime.now(dt.timezone(dt.timedelta(hours=8))).isoformat(timespec="seconds")
        DIRECTORY_PATH.write_text(
            json.dumps(
                {
                    "updatedAt": now_iso,
                    "source": "TWSE STOCK_DAY_ALL + TPEx mainboard_quotes",
                    "count": len(directory),
                    "stocks": directory,
                },
                ensure_ascii=False,
            ),
            encoding="utf-8",
        )
        print(f"Wrote data/market_directory.json ({len(directory)} stocks/ETFs)")
    return directory


# ---------------------------------------------------------------------------
# Daily K-line bars (TSE & OTC)
# ---------------------------------------------------------------------------
def fetch_stock_day_twse(code: str, months: int = 19) -> list[dict[str, Any]]:
    bars_by_date: dict[str, dict[str, Any]] = {}
    for month_dt in month_range_back(months):
        ymd = month_dt.strftime("%Y%m%d")
        url = (
            "https://www.twse.com.tw/rwd/zh/afterTrading/STOCK_DAY"
            f"?date={ymd}&stockNo={urllib.parse.quote(code)}&response=json"
        )
        try:
            payload = http_get_json(url)
        except Exception as err:  # noqa: BLE001
            print(f"[WARN] STOCK_DAY {code} {ymd}: {err}")
            time.sleep(0.4)
            continue
        if payload.get("stat") != "OK":
            time.sleep(0.25)
            continue

        for row in payload.get("data", []):
            if len(row) < 8:
                continue
            west_date = roc_date_to_west(row[0])
            shares = parse_num(row[1])
            amount = parse_num(row[2])
            open_p = parse_num(row[3])
            high_p = parse_num(row[4])
            low_p = parse_num(row[5])
            close_p = parse_num(row[6])
            if None in (shares, open_p, high_p, low_p, close_p):
                continue
            bars_by_date[west_date] = {
                "date": west_date,
                "shortDate": west_date[5:],
                "open": open_p,
                "high": high_p,
                "low": low_p,
                "close": close_p,
                "volume": int(round(shares / 1000.0)),
                "amount": int(round(amount or 0)),
            }
        time.sleep(0.3)

    sorted_dates = sorted(bars_by_date.keys())
    bars = [bars_by_date[d] for d in sorted_dates]
    for i, bar in enumerate(bars):
        bar["prevClose"] = bars[i - 1]["close"] if i > 0 else bar["open"]
    return bars


def fetch_stock_day_tpex(code: str, months: int = 19) -> list[dict[str, Any]]:
    bars_by_date: dict[str, dict[str, Any]] = {}
    for month_dt in month_range_back(months):
        d_str = month_dt.strftime("%Y/%m/01")
        url = (
            "https://www.tpex.org.tw/www/zh-tw/afterTrading/tradingStock"
            f"?code={urllib.parse.quote(code)}&date={urllib.parse.quote(d_str)}&response=json"
        )
        try:
            payload = http_get_json(url)
        except Exception as err:  # noqa: BLE001
            print(f"[WARN] TPEX tradingStock {code} {d_str}: {err}")
            time.sleep(0.4)
            continue
        if str(payload.get("stat", "")).lower() != "ok":
            time.sleep(0.25)
            continue
        tables = payload.get("tables", [])
        if not tables:
            continue
        for row in tables[0].get("data", []):
            if len(row) < 7:
                continue
            west_date = roc_date_to_west(row[0])
            lots = parse_num(row[1])
            amt_k = parse_num(row[2])
            open_p = parse_num(row[3])
            high_p = parse_num(row[4])
            low_p = parse_num(row[5])
            close_p = parse_num(row[6])
            if None in (lots, open_p, high_p, low_p, close_p):
                continue
            bars_by_date[west_date] = {
                "date": west_date,
                "shortDate": west_date[5:],
                "open": open_p,
                "high": high_p,
                "low": low_p,
                "close": close_p,
                "volume": int(round(lots)),
                "amount": int(round((amt_k or 0) * 1000)),
            }
        time.sleep(0.3)

    sorted_dates = sorted(bars_by_date.keys())
    bars = [bars_by_date[d] for d in sorted_dates]
    for i, bar in enumerate(bars):
        bar["prevClose"] = bars[i - 1]["close"] if i > 0 else bar["open"]
    return bars


# ---------------------------------------------------------------------------
# Institutional & Margin (TSE & OTC)
# ---------------------------------------------------------------------------
def fetch_t86_by_date(ymd: str, target_codes: set[str] | None) -> dict[str, dict[str, Any]]:
    url = f"https://www.twse.com.tw/rwd/zh/fund/T86?date={ymd}&selectType=ALL&response=json"
    payload = http_get_json(url)
    if payload.get("stat") != "OK":
        return {}
    fields = payload.get("fields", [])
    idx_map = {name: idx for idx, name in enumerate(fields)}

    def col_val(row: list[Any], name: str) -> float:
        idx = idx_map.get(name)
        if idx is None or idx >= len(row):
            return 0.0
        return parse_num(row[idx]) or 0.0

    out: dict[str, dict[str, Any]] = {}
    for row in payload.get("data", []):
        code = str(row[0]).strip()
        if target_codes is not None and code not in target_codes:
            continue
        foreign_shares = col_val(row, "外陸資買賣超股數(不含外資自營商)") + col_val(
            row, "外資自營商買賣超股數"
        )
        trust_shares = col_val(row, "投信買賣超股數")
        dealer_shares = col_val(row, "自營商買賣超股數")
        foreign_lots = int(round(foreign_shares / 1000.0))
        trust_lots = int(round(trust_shares / 1000.0))
        dealer_lots = int(round(dealer_shares / 1000.0))
        out[code] = {
            "foreign": foreign_lots,
            "trust": trust_lots,
            "dealer": dealer_lots,
            "total": foreign_lots + trust_lots + dealer_lots,
        }
    return out


def fetch_tpex_inst_by_date(date_slash: str, target_codes: set[str] | None) -> dict[str, dict[str, Any]]:
    url = (
        "https://www.tpex.org.tw/www/zh-tw/insti/dailyTrade"
        f"?type=Daily&sect=EW&date={urllib.parse.quote(date_slash)}&response=json"
    )
    payload = http_get_json(url)
    if str(payload.get("stat", "")).lower() != "ok":
        return {}
    tables = payload.get("tables", [])
    if not tables:
        return {}
    out: dict[str, dict[str, Any]] = {}
    for row in tables[0].get("data", []):
        if len(row) < 24:
            continue
        code = str(row[0]).strip()
        if target_codes is not None and code not in target_codes:
            continue
        foreign_lots = int(round((parse_num(row[10]) or 0.0) / 1000.0))
        trust_lots = int(round((parse_num(row[13]) or 0.0) / 1000.0))
        dealer_lots = int(round((parse_num(row[22]) or 0.0) / 1000.0))
        out[code] = {
            "foreign": foreign_lots,
            "trust": trust_lots,
            "dealer": dealer_lots,
            "total": foreign_lots + trust_lots + dealer_lots,
        }
    return out


def fetch_mi_margn_by_date(ymd: str, target_codes: set[str] | None) -> dict[str, dict[str, Any]]:
    url = f"https://www.twse.com.tw/rwd/zh/marginTrading/MI_MARGN?date={ymd}&selectType=ALL&response=json"
    payload = http_get_json(url)
    if payload.get("stat") != "OK":
        return {}
    tables = payload.get("tables", [])
    if len(tables) < 2:
        return {}
    out: dict[str, dict[str, Any]] = {}
    for row in tables[1].get("data", []):
        if len(row) < 14:
            continue
        code = str(row[0]).strip()
        if target_codes is not None and code not in target_codes:
            continue
        m_prev = int(round(parse_num(row[5]) or 0))
        m_bal = int(round(parse_num(row[6]) or 0))
        m_limit = int(round(parse_num(row[7]) or 0))
        s_prev = int(round(parse_num(row[11]) or 0))
        s_bal = int(round(parse_num(row[12]) or 0))
        out[code] = {
            "marginBal": m_bal,
            "marginChange": m_bal - m_prev,
            "marginLimit": m_limit,
            "shortBal": s_bal,
            "shortChange": s_bal - s_prev,
        }
    return out


def fetch_tpex_margin_by_date(date_slash: str, target_codes: set[str] | None) -> dict[str, dict[str, Any]]:
    url = (
        "https://www.tpex.org.tw/www/zh-tw/margin/balance"
        f"?date={urllib.parse.quote(date_slash)}&response=json"
    )
    payload = http_get_json(url)
    if str(payload.get("stat", "")).lower() != "ok":
        return {}
    tables = payload.get("tables", [])
    if not tables:
        return {}
    out: dict[str, dict[str, Any]] = {}
    for row in tables[0].get("data", []):
        if len(row) < 15:
            continue
        code = str(row[0]).strip()
        if target_codes is not None and code not in target_codes:
            continue
        m_prev = int(round(parse_num(row[2]) or 0))
        m_bal = int(round(parse_num(row[6]) or 0))
        m_limit = int(round(parse_num(row[9]) or 0))
        s_prev = int(round(parse_num(row[10]) or 0))
        s_bal = int(round(parse_num(row[14]) or 0))
        out[code] = {
            "marginBal": m_bal,
            "marginChange": m_bal - m_prev,
            "marginLimit": m_limit,
            "shortBal": s_bal,
            "shortChange": s_bal - s_prev,
        }
    return out


def fetch_bwibbu_latest(dates_desc: list[str], target_codes: set[str]) -> dict[str, dict[str, Any]]:
    for date_str in dates_desc[:5]:
        ymd = date_str.replace("/", "")
        url = f"https://www.twse.com.tw/rwd/zh/afterTrading/BWIBBU_d?date={ymd}&selectType=ALL&response=json"
        try:
            payload = http_get_json(url)
        except Exception:  # noqa: BLE001
            time.sleep(0.3)
            continue
        if payload.get("stat") != "OK":
            continue
        fields = payload.get("fields", [])
        idx_map = {name: i for i, name in enumerate(fields)}
        out: dict[str, dict[str, Any]] = {}
        for row in payload.get("data", []):
            code = str(row[0]).strip()
            if code not in target_codes:
                continue
            pe_val = parse_num(row[idx_map.get("本益比", 5)])
            yield_val = parse_num(row[idx_map.get("殖利率(%)", 3)])
            pb_val = parse_num(row[idx_map.get("股價淨值比", 6)])
            out[code] = {
                "pe": f"{pe_val:.1f}x" if pe_val is not None else "-",
                "yieldRate": f"{yield_val:.2f}%" if yield_val is not None else "-",
                "pb": f"{pb_val:.2f}x" if pb_val is not None else "-",
                "date": date_str,
            }
        if out:
            return out
    return {}


def fetch_tpex_peratio(target_codes: set[str]) -> dict[str, dict[str, Any]]:
    out: dict[str, dict[str, Any]] = {}
    try:
        rows = http_get_json("https://www.tpex.org.tw/openapi/v1/tpex_mainboard_peratio_analysis")
        for row in rows:
            code = str(row.get("SecuritiesCompanyCode", "")).strip()
            if code not in target_codes:
                continue
            pe_val = parse_num(row.get("PriceEarningRatio"))
            y_val = parse_num(row.get("YieldRatio"))
            pb_val = parse_num(row.get("PriceBookRatio"))
            out[code] = {
                "pe": f"{pe_val:.1f}x" if pe_val is not None and pe_val > 0 else "-",
                "yieldRate": f"{y_val:.2f}%" if y_val is not None else "-",
                "pb": f"{pb_val:.2f}x" if pb_val is not None else "-",
            }
    except Exception as err:  # noqa: BLE001
        print(f"[WARN] TPEX peratio: {err}")
    return out


# ---------------------------------------------------------------------------
# MOPS Quarterly Profitability 3 Ratios (sii & otc)
# ---------------------------------------------------------------------------
def recent_quarters_roc(count: int = 12) -> list[tuple[int, int]]:
    today = dt.date.today()
    cur_roc_year = today.year - 1911
    cur_season = (today.month - 1) // 3 + 1
    quarters: list[tuple[int, int]] = []
    y, s = cur_roc_year, cur_season
    for _ in range(count):
        quarters.append((y, s))
        s -= 1
        if s == 0:
            s = 4
            y -= 1
    quarters.reverse()
    return quarters


def parse_mops_t163sb06(
    roc_year: int, season: int, market_type: str, _target_codes: set[str] | None = None
) -> dict[str, Any]:
    url = (
        "https://mopsov.twse.com.tw/mops/web/ajax_t163sb06"
        f"?encodeURIComponent=1&step=1&firstin=1&off=1&TYPEK={market_type}&year={roc_year}&season={season:02d}"
    )
    html = http_get_text(url, timeout=25)
    if "查無" in html or "公司代號" not in html:
        return {}
    out: dict[str, Any] = {"_full": True}
    for tr in re.findall(r"<tr[^>]*>(.*?)</tr>", html, re.S):
        cells = [
            re.sub(r"\s+", " ", re.sub(r"<[^>]+>", "", c)).strip()
            for c in re.findall(r"<t[hd][^>]*>(.*?)</t[hd]>", tr, re.S)
        ]
        if len(cells) < 7:
            continue
        code = cells[0].strip()
        if not code or not code.isalnum() or code == "公司代號":
            continue
        rev = parse_num(cells[2])
        gm = parse_num(cells[3])
        om = parse_num(cells[4])
        nm = parse_num(cells[6])
        if None in (rev, gm, om, nm):
            continue
        out[code] = {"rev": rev, "grossCum": gm, "opCum": om, "netCum": nm}
    return out


_MOPS_LOCK = threading.Lock()
_MOPS_MEM_CACHE: dict[str, tuple[float, dict[tuple[int, int], dict[str, dict[str, float]]]]] = {}
_MOPS_TTL_SEC = 6 * 3600.0
_VALUATION_LOCK = threading.Lock()
_VALUATION_CACHE: dict[str, tuple[float, dict[str, dict[str, str]]]] = {}
_VALUATION_TTL_SEC = 3600.0


def _refresh_mops_cache_worker(typek: str, q_list: list[tuple[int, int]]) -> None:
    """Background/sync MOPS quarterly margin cache updater."""
    latest_two = set(q_list[-2:])
    with _MOPS_LOCK:
        cache: dict[str, Any] = {}
        if MOPS_CACHE_PATH.exists():
            try:
                cache = json.loads(MOPS_CACHE_PATH.read_text(encoding="utf-8"))
            except Exception:  # noqa: BLE001
                cache = {}

        cum_by_quarter: dict[tuple[int, int], dict[str, dict[str, float]]] = {}
        for roc_year, season in q_list:
            q_key = f"{typek}_{roc_year}Q{season}"
            legacy_key = f"{roc_year}Q{season}"
            cached_q = cache.get(q_key) or (cache.get(legacy_key) if typek == "sii" else None)
            if cached_q is not None and cached_q.get("_full") and (roc_year, season) not in latest_two:
                cum_by_quarter[(roc_year, season)] = cached_q
                continue
            try:
                parsed = parse_mops_t163sb06(roc_year, season, typek)
            except Exception as err:  # noqa: BLE001
                print(f"[WARN] MOPS {q_key}: {err}")
                parsed = cached_q or {}
            if parsed:
                merged = dict(cached_q or {})
                merged.update(parsed)
                cache[q_key] = merged
                cum_by_quarter[(roc_year, season)] = merged
            time.sleep(0.15)

        if typek == "sii":
            try:
                openapi_rows = http_get_json("https://openapi.twse.com.tw/v1/opendata/t187ap17_L", timeout=10)
                for row in openapi_rows:
                    code = str(row.get("公司代號", "")).strip()
                    if not code:
                        continue
                    y_val = parse_num(row.get("年度"))
                    s_val = parse_num(row.get("季別"))
                    rev = parse_num(row.get("營業收入(百萬元)"))
                    gm = parse_num(row.get("毛利率(%)(營業毛利)/(營業收入)"))
                    om = parse_num(row.get("營業利益率(%)(營業利益)/(營業收入)"))
                    nm = parse_num(row.get("稅後純益率(%)(稅後純益)/(營業收入)"))
                    if None not in (y_val, s_val, rev, gm, om, nm):
                        ry, sn = int(y_val), int(s_val)
                        q_key = f"sii_{ry}Q{sn}"
                        entry = {"rev": rev, "grossCum": gm, "opCum": om, "netCum": nm}
                        cum_by_quarter.setdefault((ry, sn), {})[code] = entry
                        cache.setdefault(q_key, {})[code] = entry
            except Exception as err:  # noqa: BLE001
                print(f"[WARN] OpenAPI t187ap17_L: {err}")

        cache[f"_refreshed_at_{typek}"] = time.time()
        DATA_DIR.mkdir(parents=True, exist_ok=True)
        MOPS_CACHE_PATH.write_text(json.dumps(cache, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
        _MOPS_MEM_CACHE[typek] = (time.monotonic(), cum_by_quarter)


def fetch_quarterly_margins(
    target_codes: set[str], market: str = "tse"
) -> dict[str, dict[str, Any]]:
    # ETF (00xxx) 與無企業財報代碼不查詢 MOPS 季報三率，避免阻塞
    if target_codes and all(str(c).startswith("00") for c in target_codes):
        return {c: {"quarters": [], "grossMargin": [], "opMargin": [], "netMargin": []} for c in target_codes}

    typek = "otc" if market == "otc" else "sii"
    q_list = recent_quarters_roc(12)
    now_mono = time.monotonic()
    cum_by_quarter: dict[tuple[int, int], dict[str, dict[str, float]]] | None = None

    with _MOPS_LOCK:
        mem_hit = _MOPS_MEM_CACHE.get(typek)
        if mem_hit and (now_mono - mem_hit[0]) < _MOPS_TTL_SEC:
            cum_by_quarter = mem_hit[1]
        elif MOPS_CACHE_PATH.exists():
            try:
                cache = json.loads(MOPS_CACHE_PATH.read_text(encoding="utf-8"))
                disk_cum: dict[tuple[int, int], dict[str, dict[str, float]]] = {}
                for roc_year, season in q_list:
                    q_key = f"{typek}_{roc_year}Q{season}"
                    legacy_key = f"{roc_year}Q{season}"
                    cached_q = cache.get(q_key) or (cache.get(legacy_key) if typek == "sii" else None)
                    if cached_q:
                        disk_cum[(roc_year, season)] = cached_q
                if disk_cum:
                    cum_by_quarter = disk_cum
                    _MOPS_MEM_CACHE[typek] = (now_mono, disk_cum)
                    last_refresh = float(cache.get(f"_refreshed_at_{typek}") or 0)
                    if (time.time() - last_refresh) >= _MOPS_TTL_SEC:
                        # 已有快取可立即回傳，過期資料改於背景非同步更新，不拖慢點選回應
                        threading.Thread(
                            target=_refresh_mops_cache_worker,
                            args=(typek, q_list),
                            daemon=True,
                        ).start()
            except Exception:  # noqa: BLE001
                cum_by_quarter = None

    if cum_by_quarter is None:
        _refresh_mops_cache_worker(typek, q_list)
        with _MOPS_LOCK:
            cum_by_quarter = (_MOPS_MEM_CACHE.get(typek) or (0.0, {}))[1]

    result: dict[str, dict[str, Any]] = {}
    sorted_qs = sorted(cum_by_quarter.keys())
    for code in target_codes:
        quarters: list[str] = []
        gross_list: list[float] = []
        op_list: list[float] = []
        net_list: list[float] = []

        for ry, sn in sorted_qs:
            cur = cum_by_quarter[(ry, sn)].get(code)
            if not cur:
                continue
            west_yy = (ry + 1911) % 100
            label = f"{west_yy:02d}Q{sn}"

            if sn == 1:
                gm, om, nm = cur["grossCum"], cur["opCum"], cur["netCum"]
            else:
                prev = cum_by_quarter.get((ry, sn - 1), {}).get(code)
                if not prev:
                    continue
                q_rev = cur["rev"] - prev["rev"]
                if q_rev <= 0:
                    continue
                gm = (cur["rev"] * cur["grossCum"] - prev["rev"] * prev["grossCum"]) / q_rev
                om = (cur["rev"] * cur["opCum"] - prev["rev"] * prev["opCum"]) / q_rev
                nm = (cur["rev"] * cur["netCum"] - prev["rev"] * prev["netCum"]) / q_rev

            quarters.append(label)
            gross_list.append(round(gm, 2))
            op_list.append(round(om, 2))
            net_list.append(round(nm, 2))

        result[code] = {
            "quarters": quarters[-8:],
            "grossMargin": gross_list[-8:],
            "opMargin": op_list[-8:],
            "netMargin": net_list[-8:],
        }
    return result


# ---------------------------------------------------------------------------
# On-demand single-stock fetch (used by Bridge for ANY stock in Taiwan)
# ---------------------------------------------------------------------------
def is_global_symbol(code: str, market: str = "") -> bool:
    c = str(code or "").strip().upper()
    if market == "global":
        return True
    if c in {"TAIEX", "TPEX", "^TWII"} or "*" in c or c.startswith("FITX"):
        return False
    if c.startswith("^") or "=" in c or "-USD" in c:
        return True
    return bool(re.fullmatch(r"[A-Z]{1,5}(?:\.[A-Z])?", c))


def _round_price(val: float, is_global: bool = False) -> float:
    if is_global and abs(val) < 20:
        return round(val, 4)
    return round(val, 2)


def _extract_yahoo_splits(result: dict[str, Any], tz: dt.timezone) -> list[tuple[str, float]]:
    """Extract sorted [(YYYY/MM/DD, numerator/denominator)] split/capital-reduction events from Yahoo chart result."""
    splits_map = (result.get("events") or {}).get("splits") or {}
    out: list[tuple[str, float]] = []
    for ev in splits_map.values():
        if not isinstance(ev, dict):
            continue
        ts = ev.get("date")
        num = parse_num(ev.get("numerator"))
        den = parse_num(ev.get("denominator"))
        if ts is None or num is None or den is None or num <= 0 or den <= 0:
            continue
        factor = float(num) / float(den)
        if abs(factor - 1.0) < 1e-6:
            continue
        d_str = dt.datetime.fromtimestamp(int(ts), tz).strftime("%Y/%m/%d")
        out.append((d_str, factor))
    out.sort(key=lambda x: x[0])
    return out


def _cum_split_after(splits: list[tuple[str, float]], bar_date_str: str) -> float:
    """Cumulative split/capital-reduction multiplier for all events strictly after bar_date_str.

    Yahoo Finance v8 returns `quote.open/high/low/close` ALREADY divided by future split factors
    (and `volume` multiplied by them). Multiplying Yahoo's prices by `cum_split` (and dividing
    volume by `cum_split`) restores 100% exact exchange/XQ unadjusted raw prices across
    capital reductions (減資), stock dividends (除權配股), and splits (分割).
    """
    mult = 1.0
    for sp_d, factor in splits:
        if sp_d > bar_date_str:
            mult *= factor
    return mult


def _fmt_event_num(val: float, max_dec: int = 2) -> str:
    s = f"{val:.{max_dec}f}".rstrip("0").rstrip(".")
    return s or "0"


def _extract_corporate_events(
    result: dict[str, Any],
    bars: list[dict[str, Any]],
    splits: list[tuple[str, float]],
    tz: dt.timezone,
) -> list[dict[str, Any]]:
    """Build XQ-aligned corporate action events (除權/除息/減資/分割) mapped to trading bar dates."""
    if not bars:
        return []
    bar_dates = [str(b["date"]) for b in bars]

    def _find_bar_date(ev_date: str) -> str | None:
        # Map event date (including capital-reduction suspension dates) to first trading bar >= ev_date
        for bd in bar_dates:
            if bd >= ev_date:
                return bd
        return None

    events_by_date: dict[str, dict[str, Any]] = {}
    for sp_d, factor in splits:
        rec = events_by_date.setdefault(sp_d, {"date": sp_d, "splitFactor": None, "cashDiv": 0.0})
        rec["splitFactor"] = factor

    divs_map = (result.get("events") or {}).get("dividends") or {}
    for ev in divs_map.values():
        if not isinstance(ev, dict):
            continue
        ts = ev.get("date")
        amt = parse_num(ev.get("amount"))
        if ts is None or amt is None or amt <= 0:
            continue
        d_str = dt.datetime.fromtimestamp(int(ts), tz).strftime("%Y/%m/%d")
        # Yahoo dividends are split-adjusted by splits strictly AFTER the dividend date
        cum_gt = _cum_split_after(splits, d_str) if splits else 1.0
        raw_div = round(float(amt) * cum_gt, 2)
        if raw_div <= 0:
            continue
        rec = events_by_date.setdefault(d_str, {"date": d_str, "splitFactor": None, "cashDiv": 0.0})
        rec["cashDiv"] = round(rec["cashDiv"] + raw_div, 2)

    out: list[dict[str, Any]] = []
    for ev_date in sorted(events_by_date.keys()):
        b_date = _find_bar_date(ev_date)
        if not b_date:
            continue
        rec = events_by_date[ev_date]
        factor = rec["splitFactor"]
        cash_div = float(rec["cashDiv"] or 0.0)
        ev_type = "ex_div"
        label = ""
        stock_div: float | None = None
        reduction_pct: float | None = None

        if factor is not None and factor < 0.999:
            ev_type = "capital_reduction"
            reduction_pct = round((1.0 - factor) * 100.0, 1)
            if cash_div > 0:
                label = f"減資{_fmt_event_num(reduction_pct, 1)}%·退{_fmt_event_num(cash_div, 2)}"
            else:
                label = f"減資{_fmt_event_num(reduction_pct, 1)}%"
        elif factor is not None and factor >= 1.5:
            ev_type = "split"
            near_int = round(factor)
            ratio_txt = f"1拆{near_int}" if abs(factor - near_int) < 0.02 else f"{_fmt_event_num(factor, 2)}x"
            label = f"分割 {ratio_txt}" + (f"·息{_fmt_event_num(cash_div, 2)}" if cash_div > 0 else "")
        elif factor is not None and factor > 1.001:
            stock_div = round((factor - 1.0) * 10.0, 2)
            if cash_div > 0:
                ev_type = "ex_both"
                label = f"權{_fmt_event_num(stock_div, 2)}·息{_fmt_event_num(cash_div, 2)}"
            else:
                ev_type = "ex_right"
                label = f"除權 {_fmt_event_num(stock_div, 2)}元"
        elif cash_div > 0:
            ev_type = "ex_div"
            label = f"除息 {_fmt_event_num(cash_div, 2)}元"
        else:
            continue

        out.append({
            "date": ev_date,
            "barDate": b_date,
            "type": ev_type,
            "label": label,
            "cashDiv": cash_div if cash_div > 0 else None,
            "stockDiv": stock_div,
            "splitFactor": round(factor, 6) if factor is not None else None,
            "reductionPct": reduction_pct,
        })
    return out


def fetch_yahoo_kline_with_events(code: str, market: str = "tse") -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    """Fetch full multi-year real daily OHLCV + XQ-aligned corporate events (除權/除息/減資/分割)."""
    is_glob = is_global_symbol(code, market)
    if is_glob:
        candidates = [code]
    elif code.upper() in {"TAIEX", "^TWII"}:
        candidates = ["^TWII"]
    elif code.upper() in {"TPEX", "^TWOII"}:
        candidates = ["^TWOII"]
    elif market == "otc":
        candidates = [f"{code}.TWO", f"{code}.TW"]
    else:
        candidates = [f"{code}.TW", f"{code}.TWO"]
    now_ts = int(time.time()) + 86400
    result = None
    for y_sym in candidates:
        url = (
            f"https://query1.finance.yahoo.com/v8/finance/chart/{urllib.parse.quote(y_sym)}"
            f"?period1=631152000&period2={now_ts}&interval=1d&events=div,splits"
        )
        try:
            payload = http_get_json(url, timeout=12)
            cand_res = (payload.get("chart", {}).get("result") or [None])[0]
            if cand_res and (cand_res.get("timestamp") or []):
                result = cand_res
                break
        except Exception:  # noqa: BLE001
            continue
    if not result:
        return [], []
    timestamps = result.get("timestamp") or []
    quote = (result.get("indicators", {}).get("quote") or [{}])[0]
    adjcloses = ((result.get("indicators", {}).get("adjclose") or [{}])[0]).get("adjclose") or []
    opens = quote.get("open") or []
    highs = quote.get("high") or []
    lows = quote.get("low") or []
    closes = quote.get("close") or []
    volumes = quote.get("volume") or []

    tz_tw = dt.timezone(dt.timedelta(hours=8))
    splits = [] if (is_glob or code.upper() in {"TAIEX", "^TWII", "TPEX", "^TWOII"}) else _extract_yahoo_splits(result, tz_tw)
    vol_div = 1.0 if is_glob else 1000.0
    is_idx_sym = code.upper() in {"TAIEX", "^TWII", "TPEX", "^TWOII"}
    bars_by_date: dict[str, dict[str, Any]] = {}
    for i, ts in enumerate(timestamps):
        o = opens[i] if i < len(opens) else None
        h = highs[i] if i < len(highs) else None
        l = lows[i] if i < len(lows) else None
        c = closes[i] if i < len(closes) else None
        ac = adjcloses[i] if i < len(adjcloses) else None
        v = volumes[i] if i < len(volumes) else 0
        if None in (ts, o, h, l, c):
            continue
        # Yahoo 原始回傳值已先經過分割／減資／配股調整（split-adjusted）
        sp_o, sp_h, sp_l, sp_c = float(o), float(h), float(l), float(c)
        sp_v = float(v or 0)
        # 過濾 Yahoo Finance 於台灣國定假日或減資停止買賣期間誤塞的零成交量平盤假 K 棒
        if not is_glob and not is_idx_sym and sp_v <= 0 and sp_o == sp_h == sp_l == sp_c:
            continue
        d_str = dt.datetime.fromtimestamp(ts, tz_tw).strftime("%Y/%m/%d")
        # 還原為交易所／XQ 真實「原始未還原」價格與張數（對齊 XQ 除權／除息／減資前原價）
        cum_sp = _cum_split_after(splits, d_str) if splits else 1.0
        raw_o = sp_o * cum_sp
        raw_h = sp_h * cum_sp
        raw_l = sp_l * cum_sp
        raw_c = sp_c * cum_sp
        raw_v = sp_v / cum_sp if cum_sp > 0 else sp_v
        # 還原權息（除權＋除息＋減資向後還原）：直接以 Yahoo adjclose / sp_c 換算
        adj_ratio = (float(ac) / sp_c) if (ac is not None and sp_c > 0) else 1.0
        bars_by_date[d_str] = {
            "date": d_str,
            "shortDate": d_str[5:],
            "open": _round_price(raw_o, is_glob),
            "high": _round_price(raw_h, is_glob),
            "low": _round_price(raw_l, is_glob),
            "close": _round_price(raw_c, is_glob),
            "adjOpen": _round_price(sp_o * adj_ratio, is_glob),
            "adjHigh": _round_price(sp_h * adj_ratio, is_glob),
            "adjLow": _round_price(sp_l * adj_ratio, is_glob),
            "adjClose": _round_price(float(ac) if ac is not None else sp_c, is_glob),
            "volume": int(round(raw_v / vol_div)),
            "amount": int(round(raw_v * raw_c)),
        }

    bars = [bars_by_date[d] for d in sorted(bars_by_date.keys())]
    for i, bar in enumerate(bars):
        bar["prevClose"] = bars[i - 1]["close"] if i > 0 else bar["open"]
        bar["adjPrevClose"] = bars[i - 1]["adjClose"] if i > 0 else bar["adjOpen"]
    corp_events = [] if (is_glob or is_idx_sym) else _extract_corporate_events(result, bars, splits, tz_tw)
    return bars, corp_events


def fetch_yahoo_kline(code: str, market: str = "tse") -> list[dict[str, Any]]:
    """Fetch full multi-year real daily OHLCV with XQ-aligned unadjusted raw & backward-adjusted prices."""
    bars, _events = fetch_yahoo_kline_with_events(code, market)
    return bars


_MINUTE_CACHE_LOCK = threading.Lock()


def _fetch_yahoo_chart_raw(y_sym: str, query: str, is_global: bool = False) -> list[dict[str, Any]]:
    q_full = query if "events=" in query else f"{query}&events=div,splits"
    url = f"https://query1.finance.yahoo.com/v8/finance/chart/{urllib.parse.quote(y_sym)}?{q_full}"
    payload = http_get_json(url, timeout=12)
    result = (payload.get("chart", {}).get("result") or [None])[0]
    if not result:
        return []
    timestamps = result.get("timestamp") or []
    quote = (result.get("indicators", {}).get("quote") or [{}])[0]
    opens = quote.get("open") or []
    highs = quote.get("high") or []
    lows = quote.get("low") or []
    closes = quote.get("close") or []
    volumes = quote.get("volume") or []

    tz_tw = dt.timezone(dt.timedelta(hours=8))
    splits = [] if (is_global or y_sym.startswith("^")) else _extract_yahoo_splits(result, tz_tw)
    vol_div = 1.0 if is_global else 1000.0
    out: list[dict[str, Any]] = []
    for i, ts in enumerate(timestamps):
        o = opens[i] if i < len(opens) else None
        h = highs[i] if i < len(highs) else None
        l = lows[i] if i < len(lows) else None
        c = closes[i] if i < len(closes) else None
        v = volumes[i] if i < len(volumes) else 0
        if None in (ts, o, h, l, c):
            continue
        d_str = dt.datetime.fromtimestamp(int(ts), tz_tw).strftime("%Y/%m/%d")
        cum_sp = _cum_split_after(splits, d_str) if splits else 1.0
        raw_v = float(v or 0) / cum_sp if cum_sp > 0 else float(v or 0)
        out.append({
            "ts": int(ts),
            "o": _round_price(float(o) * cum_sp, is_global),
            "h": _round_price(float(h) * cum_sp, is_global),
            "l": _round_price(float(l) * cum_sp, is_global),
            "c": _round_price(float(c) * cum_sp, is_global),
            "v": int(round(raw_v / vol_div)),
        })
    return out


def fetch_cnyes_intraday_1m(code: str, market: str = "tse") -> list[dict[str, Any]]:
    """Fetch today's real-time 1m K-line bars for Taiwan stocks/ETFs from cnyes (zero-delay gap filler)."""
    if is_global_symbol(code, market):
        return []
    code_u = str(code or "").strip().upper()
    if not code_u or "*" in code_u or code_u.startswith("FITX") or code_u in {"TAIEX", "^TWII", "TPEX", "^TWOII"}:
        return []
    tz_tw = dt.timezone(dt.timedelta(hours=8))
    now_sec = int(time.time())
    start_sec = now_sec - 3 * 86400
    cnyes_sym = f"TWS:{code_u}:STOCK"
    url = (
        f"https://ws.api.cnyes.com/ws/api/v1/charting/history"
        f"?symbol={urllib.parse.quote(cnyes_sym)}&resolution=1&from={now_sec}&to={start_sec}"
    )
    try:
        payload = http_get_json(url, timeout=8)
    except Exception:
        return []
    data = payload.get("data") if isinstance(payload, dict) else None
    if not isinstance(data, dict):
        return []
    timestamps = data.get("t") or []
    opens = data.get("o") or []
    highs = data.get("h") or []
    lows = data.get("l") or []
    closes = data.get("c") or []
    volumes = data.get("v") or []
    if not timestamps:
        return []

    rows_by_ts: dict[int, dict[str, Any]] = {}
    for i, ts in enumerate(timestamps):
        if ts is None:
            continue
        ts_i = int(ts)
        if ts_i > now_sec + 60:
            continue
        o = opens[i] if i < len(opens) else None
        h = highs[i] if i < len(highs) else None
        l = lows[i] if i < len(lows) else None
        c = closes[i] if i < len(closes) else None
        v = volumes[i] if i < len(volumes) else 0
        if None in (o, h, l, c):
            continue
        dt_tw = dt.datetime.fromtimestamp(ts_i, tz_tw)
        tot_min = dt_tw.hour * 60 + dt_tw.minute
        if tot_min < 9 * 60 or tot_min > 13 * 60 + 30:
            continue
        rows_by_ts[ts_i] = {
            "ts": ts_i,
            "o": _round_price(float(o), False),
            "h": _round_price(float(h), False),
            "l": _round_price(float(l), False),
            "c": _round_price(float(c), False),
            "v": max(0, int(round(float(v or 0)))),
        }
    return [rows_by_ts[t] for t in sorted(rows_by_ts.keys())]


def _aggregate_minute_rows(
    rows: list[dict[str, Any]],
    interval_min: int,
    is_global: bool = False,
    now_sec: int | None = None,
) -> list[dict[str, Any]]:
    """Convert raw {ts,o,h,l,c,v} minute rows into 09:00-aligned K-line bars and drop future/off-session bars."""
    if not rows:
        return []
    tz_tw = dt.timezone(dt.timedelta(hours=8))
    cutoff_ts = int(time.time() if now_sec is None else now_sec) + 60
    step = max(1, int(interval_min))

    if is_global and step == 1:
        out: list[dict[str, Any]] = []
        for b in rows:
            ts_i = int(b["ts"])
            if ts_i > cutoff_ts:
                continue
            dt_tw = dt.datetime.fromtimestamp(ts_i, tz_tw)
            out.append({
                "date": dt_tw.strftime("%Y/%m/%d %H:%M"),
                "shortDate": dt_tw.strftime("%m/%d %H:%M"),
                "open": b["o"],
                "high": b["h"],
                "low": b["l"],
                "close": b["c"],
                "volume": b["v"],
            })
        for idx, b in enumerate(out):
            b["prevClose"] = out[idx - 1]["close"] if idx > 0 else b["open"]
        return out

    buckets: dict[str, dict[str, Any]] = {}
    order: list[str] = []
    market_open = 9 * 60
    for b in rows:
        ts_i = int(b["ts"])
        if ts_i > cutoff_ts:
            continue
        dt_tw = dt.datetime.fromtimestamp(ts_i, tz_tw)
        total_min = dt_tw.hour * 60 + dt_tw.minute
        if not is_global:
            if total_min < market_open or total_min > 13 * 60 + 30:
                continue
            slot_start = market_open + ((total_min - market_open) // step) * step
        else:
            slot_start = (total_min // step) * step
        hh, mm = divmod(slot_start, 60)
        key = f"{dt_tw.strftime('%Y/%m/%d')} {hh:02d}:{mm:02d}"
        if key not in buckets:
            order.append(key)
            buckets[key] = {
                "date": key,
                "shortDate": f"{dt_tw.strftime('%m/%d')} {hh:02d}:{mm:02d}",
                "open": b["o"],
                "high": b["h"],
                "low": b["l"],
                "close": b["c"],
                "volume": b["v"],
            }
        else:
            bk = buckets[key]
            bk["high"] = max(bk["high"], b["h"])
            bk["low"] = min(bk["low"], b["l"])
            bk["close"] = b["c"]
            bk["volume"] += b["v"]

    out = [buckets[k] for k in order]
    for idx, b in enumerate(out):
        b["prevClose"] = out[idx - 1]["close"] if idx > 0 else b["open"]
    return out


def fetch_yahoo_intraday_kline(
    code: str,
    market: str = "tse",
    interval_min: int = 5,
    today_only: bool = False,
) -> list[dict[str, Any]]:
    """Fetch real intraday K-line bars from Yahoo Finance + cnyes 1m live gap-filler + local rolling cache."""
    is_glob = is_global_symbol(code, market)
    is_idx = code.upper() in {"TAIEX", "^TWII"}
    if is_glob:
        sym_candidates = [code]
    elif is_idx:
        sym_candidates = ["^TWII"]
    else:
        primary_sfx = "TWO" if market == "otc" else "TW"
        alt_sfx = "TW" if market == "otc" else "TWO"
        sym_candidates = [f"{code}.{primary_sfx}", f"{code}.{alt_sfx}"]

    interval_min = max(1, int(interval_min))
    if interval_min >= 60 and interval_min % 60 == 0:
        y_int = "60m"
        y_range = "5d" if today_only else "730d"
    elif interval_min in {5, 15, 30}:
        y_int = f"{interval_min}m"
        y_range = "5d" if today_only else "60d"
    elif interval_min % 5 == 0:
        y_int = "5m"
        y_range = "5d" if today_only else "60d"
    else:
        y_int = "1m"
        y_range = "2d" if today_only else "8d"

    now_sec = int(time.time())
    cutoff_ts = now_sec + 60
    cnyes_1m_rows: list[dict[str, Any]] = []
    if not is_glob and not is_idx:
        cnyes_1m_rows = fetch_cnyes_intraday_1m(code, market)

    fetched_map: dict[int, dict[str, Any]] = {}
    used_sym = sym_candidates[0]
    if not (today_only and cnyes_1m_rows):
        for cand_sym in sym_candidates:
            if y_int == "1m" and not today_only:
                queries = [
                    f"period1={now_sec - 28 * 86400}&period2={now_sec - 21 * 86400}&interval=1m",
                    f"period1={now_sec - 21 * 86400}&period2={now_sec - 14 * 86400}&interval=1m",
                    f"period1={now_sec - 14 * 86400}&period2={now_sec - 7 * 86400}&interval=1m",
                    "range=8d&interval=1m",
                ]
                with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
                    futs = [pool.submit(_fetch_yahoo_chart_raw, cand_sym, q, is_glob) for q in queries]
                    for fut in futs:
                        try:
                            for row in fut.result():
                                if int(row["ts"]) <= cutoff_ts:
                                    fetched_map[row["ts"]] = row
                        except Exception:
                            pass
            else:
                try:
                    for row in _fetch_yahoo_chart_raw(cand_sym, f"range={y_range}&interval={y_int}", is_glob):
                        if int(row["ts"]) <= cutoff_ts:
                            fetched_map[row["ts"]] = row
                except Exception:
                    pass
            if fetched_map:
                used_sym = cand_sym
                break

    if y_int == "1m" and cnyes_1m_rows:
        for row in cnyes_1m_rows:
            fetched_map[row["ts"]] = row

    safe_sym = re.sub(r"[^A-Za-z0-9._-]", "_", used_sym)
    cache_dir = DATA_DIR / "cache_on_demand" / "minute_history"
    cache_file = cache_dir / f"{safe_sym}_{y_int}_v2.json"
    merged_map: dict[int, dict[str, Any]] = {}
    if not today_only:
        with _MINUTE_CACHE_LOCK:
            had_bad_cache = False
            if cache_file.exists():
                try:
                    cached_rows = json.loads(cache_file.read_text(encoding="utf-8"))
                    if isinstance(cached_rows, list):
                        for row in cached_rows:
                            if isinstance(row, dict) and "ts" in row:
                                rts = int(row["ts"])
                                if rts > cutoff_ts:
                                    had_bad_cache = True
                                    continue
                                merged_map[rts] = row
                except Exception:
                    merged_map = {}
            prev_len = len(merged_map)
            merged_map.update(fetched_map)
            max_keep = 15000 if y_int == "1m" else 12000
            sorted_ts = sorted(merged_map.keys())
            if len(sorted_ts) > max_keep:
                sorted_ts = sorted_ts[-max_keep:]
            final_rows = [merged_map[t] for t in sorted_ts]
            if (fetched_map or had_bad_cache) and (len(final_rows) >= prev_len or had_bad_cache or not cache_file.exists()):
                try:
                    cache_dir.mkdir(parents=True, exist_ok=True)
                    tmp_file = cache_dir / f"{safe_sym}_{y_int}.tmp"
                    tmp_file.write_text(json.dumps(final_rows, separators=(",", ":")), encoding="utf-8")
                    tmp_file.replace(cache_file)
                except Exception:
                    pass
    else:
        final_rows = [fetched_map[t] for t in sorted(fetched_map.keys())]

    out = _aggregate_minute_rows(final_rows, interval_min, is_global=is_glob, now_sec=now_sec) if final_rows else []

    # 用鉅亨網今日完整 1m 聚合結果覆蓋當日分 K，消除 Yahoo 盤中 15~20 分鐘延遲與缺棒
    if cnyes_1m_rows:
        cnyes_bars = _aggregate_minute_rows(cnyes_1m_rows, interval_min, is_global=False, now_sec=now_sec)
        if cnyes_bars:
            cnyes_dates = {b["date"][:10] for b in cnyes_bars}
            kept = [b for b in out if b["date"][:10] not in cnyes_dates]
            merged_by_date = {b["date"]: b for b in kept}
            for cb in cnyes_bars:
                merged_by_date[cb["date"]] = cb
            out = [merged_by_date[k] for k in sorted(merged_by_date.keys())]
            for idx, b in enumerate(out):
                b["prevClose"] = out[idx - 1]["close"] if idx > 0 else b["open"]

    return out


def fetch_finmind_inst40(code: str) -> list[dict[str, Any]]:
    start = (dt.date.today() - dt.timedelta(days=75)).strftime("%Y-%m-%d")
    url = (
        "https://api.finmindtrade.com/api/v4/data"
        f"?dataset=TaiwanStockInstitutionalInvestorsBuySell&data_id={urllib.parse.quote(code)}&start_date={start}"
    )
    payload = http_get_json(url, timeout=12)
    by_date: dict[str, dict[str, int]] = {}
    for row in payload.get("data", []):
        d_str = str(row.get("date", "")).replace("-", "/")
        if not d_str:
            continue
        bucket = by_date.setdefault(d_str, {"foreign": 0, "trust": 0, "dealer": 0})
        net_lots = int(round((float(row.get("buy", 0)) - float(row.get("sell", 0))) / 1000.0))
        name = str(row.get("name", ""))
        if name.startswith("Foreign"):
            bucket["foreign"] += net_lots
        elif name == "Investment_Trust":
            bucket["trust"] += net_lots
        elif name.startswith("Dealer"):
            bucket["dealer"] += net_lots

    out: list[dict[str, Any]] = []
    for d_str in sorted(by_date.keys())[-40:]:
        b = by_date[d_str]
        out.append({
            "date": d_str[5:],
            "fullDate": d_str,
            "foreign": b["foreign"],
            "trust": b["trust"],
            "dealer": b["dealer"],
            "total": b["foreign"] + b["trust"] + b["dealer"],
        })
    return out


def fetch_finmind_margin20(code: str) -> list[dict[str, Any]]:
    start = (dt.date.today() - dt.timedelta(days=45)).strftime("%Y-%m-%d")
    url = (
        "https://api.finmindtrade.com/api/v4/data"
        f"?dataset=TaiwanStockMarginPurchaseShortSale&data_id={urllib.parse.quote(code)}&start_date={start}"
    )
    payload = http_get_json(url, timeout=12)
    out: list[dict[str, Any]] = []
    for row in payload.get("data", [])[-20:]:
        d_str = str(row.get("date", "")).replace("-", "/")
        if not d_str:
            continue
        m_bal = int(round(float(row.get("MarginPurchaseTodayBalance", 0))))
        m_prev = int(round(float(row.get("MarginPurchaseYesterdayBalance", m_bal))))
        m_limit = int(round(float(row.get("MarginPurchaseLimit", 0))))
        s_bal = int(round(float(row.get("ShortSaleTodayBalance", 0))))
        s_prev = int(round(float(row.get("ShortSaleYesterdayBalance", s_bal))))
        out.append({
            "date": d_str[5:],
            "fullDate": d_str,
            "marginBal": m_bal,
            "marginChange": m_bal - m_prev,
            "marginLimit": m_limit,
            "shortBal": s_bal,
            "shortChange": s_bal - s_prev,
        })
    return out


def fetch_valuation_cached(code: str, market: str = "tse") -> dict[str, str]:
    """Fetch PE, dividend yield, and PB with a 1-hour in-memory cache."""
    now = time.monotonic()
    with _VALUATION_LOCK:
        cached = _VALUATION_CACHE.get(market)
        if cached and (now - cached[0]) < _VALUATION_TTL_SEC:
            return cached[1].get(code, {})

    table: dict[str, dict[str, str]] = {}
    try:
        if market == "otc":
            rows = http_get_json("https://www.tpex.org.tw/openapi/v1/tpex_mainboard_peratio_analysis", timeout=10)
            for row in rows:
                c = str(row.get("SecuritiesCompanyCode", "")).strip()
                if not c:
                    continue
                pe = parse_num(row.get("PriceEarningRatio"))
                yr = parse_num(row.get("YieldRatio"))
                pb = parse_num(row.get("PriceBookRatio"))
                table[c] = {
                    "pe": f"{pe:.1f}x" if pe is not None and pe > 0 else "-",
                    "yieldRate": f"{yr:.2f}%" if yr is not None else "-",
                    "pb": f"{pb:.2f}x" if pb is not None else "-",
                }
        else:
            rows = http_get_json("https://openapi.twse.com.tw/v1/exchangeReport/BWIBBU_ALL", timeout=10)
            for row in rows:
                c = str(row.get("Code", "")).strip()
                if not c:
                    continue
                pe = parse_num(row.get("PEratio"))
                yr = parse_num(row.get("DividendYield"))
                pb = parse_num(row.get("PBratio"))
                table[c] = {
                    "pe": f"{pe:.1f}x" if pe is not None and pe > 0 else "-",
                    "yieldRate": f"{yr:.2f}%" if yr is not None else "-",
                    "pb": f"{pb:.2f}x" if pb is not None else "-",
                }
    except Exception:  # noqa: BLE001
        pass

    if table:
        with _VALUATION_LOCK:
            _VALUATION_CACHE[market] = (now, table)
    return table.get(code, {})


def is_fut_full_session_code(code: str) -> bool:
    """Return True for full-session futures (e.g. FITXN*1 台指期近全, includes 15:00-05:00 night session)."""
    cu = str(code or "").strip().upper()
    return "FITXN" in cu or "FIMTXN" in cu or "TXN" in cu or cu.endswith("N*1") or cu.endswith("N1")


def fetch_taifex_tx_kline(days: int = 0, include_night: bool = True) -> list[dict[str, Any]]:
    """Fetch real Taiwan Index Futures (TX) near-month continuous daily OHLCV via FinMind.

    - include_night=True  (FITXN*1 台指期近全): merges after_market (15:00-05:00) + position (08:45-13:45).
    - include_night=False (FITX*1  台指期近):   day/position session (08:45-13:45) only.
    - prevClose uses TAIFEX official settlement_price of the previous trading day (matches XQ PreClose).
    """
    start = "1998-07-21" if days <= 0 else (dt.date.today() - dt.timedelta(days=days)).strftime("%Y-%m-%d")
    url = (
        "https://api.finmindtrade.com/api/v4/data"
        f"?dataset=TaiwanFuturesDaily&data_id=TX&start_date={start}"
    )
    payload = http_get_json(url, timeout=35)
    by_date_pos: dict[str, list[dict[str, Any]]] = {}
    by_date_all: dict[str, list[dict[str, Any]]] = {}
    for row in payload.get("data", []):
        c_date = str(row.get("contract_date", "")).strip()
        if "/" in c_date or not c_date.isdigit():
            continue
        c_val = float(row.get("close") or 0)
        o_val = float(row.get("open") or 0)
        h_val = float(row.get("max") or 0)
        l_val = float(row.get("min") or 0)
        vol = int(row.get("volume") or 0)
        settle = float(row.get("settlement_price") or 0)
        if c_val <= 0 or o_val <= 0 or vol <= 0:
            continue
        d_str = str(row.get("date", "")).replace("-", "/")
        sess = str(row.get("trading_session", ""))
        item = {
            "contract": c_date,
            "open": o_val,
            "high": h_val,
            "low": l_val,
            "close": c_val,
            "settlement": settle,
            "volume": vol,
            "sess": sess,
        }
        by_date_all.setdefault(d_str, []).append(item)
        if sess == "position":
            by_date_pos.setdefault(d_str, []).append(item)

    bars: list[dict[str, Any]] = []
    settlements: list[float] = []
    for d_str in sorted(by_date_all.keys()):
        pos_list = by_date_pos.get(d_str) or []
        all_list = by_date_all[d_str]
        # Pick nearest-month contract with highest volume
        ref_list = pos_list if pos_list else all_list
        near_contract = sorted(ref_list, key=lambda x: (x["contract"], -x["volume"]))[0]["contract"]
        matched = [x for x in all_list if x["contract"] == near_contract]
        pos_row = next((x for x in matched if x["sess"] == "position"), None)
        aft_row = next((x for x in matched if x["sess"] == "after_market"), None)
        if not include_night:
            if pos_row is None:
                continue
            open_p = pos_row["open"]
            high_p = pos_row["high"]
            low_p = pos_row["low"]
            close_p = pos_row["close"]
            total_v = pos_row["volume"]
            settle_p = pos_row["settlement"] if pos_row["settlement"] > 0 else close_p
        else:
            eff_pos = pos_row or matched[-1]
            open_p = aft_row["open"] if aft_row else eff_pos["open"]
            high_p = max(x["high"] for x in matched)
            low_p = min(x["low"] for x in matched)
            close_p = eff_pos["close"]
            total_v = sum(x["volume"] for x in matched)
            settle_p = eff_pos["settlement"] if eff_pos["settlement"] > 0 else close_p

        ro, rh, rl, rc = round(open_p, 2), round(high_p, 2), round(low_p, 2), round(close_p, 2)
        bars.append({
            "date": d_str,
            "shortDate": d_str[5:],
            "open": ro,
            "high": rh,
            "low": rl,
            "close": rc,
            "adjOpen": ro,
            "adjHigh": rh,
            "adjLow": rl,
            "adjClose": rc,
            "settlement": round(settle_p, 2),
            "volume": total_v,
            "amount": 0,
        })
        settlements.append(round(settle_p, 2))

    for i, b in enumerate(bars):
        prev_ref = settlements[i - 1] if (i > 0 and settlements[i - 1] > 0) else (bars[i - 1]["close"] if i > 0 else b["open"])
        b["prevClose"] = prev_ref
        b["adjPrevClose"] = prev_ref
    return bars


def fetch_index_kline(code: str) -> list[dict[str, Any]]:
    """Fetch real TWSE (TAIEX) or TPEx (OTC) market index daily OHLCV + official turnover via FinMind."""
    norm_id = "TAIEX" if code.upper() in {"TAIEX", "^TWII"} else "TPEx"
    url = (
        "https://api.finmindtrade.com/api/v4/data"
        f"?dataset=TaiwanStockPrice&data_id={norm_id}&start_date=1999-01-01"
    )
    try:
        payload = http_get_json(url, timeout=22)
    except Exception:
        if norm_id == "TAIEX":
            return fetch_yahoo_kline("^TWII")
        raise
    bars: list[dict[str, Any]] = []
    for row in payload.get("data", []):
        o = row.get("open")
        h = row.get("max")
        l = row.get("min")
        c = row.get("close")
        if None in (o, h, l, c) or float(c) <= 0:
            continue
        d_str = str(row.get("date", "")).replace("-", "/")
        vol_lots = int(round(float(row.get("Trading_Volume") or 0) / 1000.0))
        amt = int(round(float(row.get("Trading_money") or 0)))
        bars.append({
            "date": d_str,
            "shortDate": d_str[5:],
            "open": round(float(o), 2),
            "high": round(float(h), 2),
            "low": round(float(l), 2),
            "close": round(float(c), 2),
            "volume": vol_lots,
            "amount": amt,
        })
    if not bars and norm_id == "TAIEX":
        return fetch_yahoo_kline("^TWII")
    for i, b in enumerate(bars):
        b["prevClose"] = bars[i - 1]["close"] if i > 0 else b["open"]
    return bars


def fetch_single_stock(
    code: str,
    market: str = "tse",
    name: str = "",
    cache_dir: Path | None = None,
) -> dict[str, Any]:
    """Fetch complete real historical, institutional, margin, and quarterly data for one stock, index, or futures."""
    if is_global_symbol(code, market):
        bars = fetch_yahoo_kline(code, market="global")
        now_iso = dt.datetime.now(dt.timezone(dt.timedelta(hours=8))).isoformat(timespec="seconds")
        disp_name = name or code
        payload = {
            "meta": {
                "code": code,
                "name": disp_name,
                "market": "global",
                "sector": "國際行情 · Yahoo Finance",
                "enName": f"{code} · {disp_name}",
                "pe": "-",
                "yieldRate": "-",
                "pb": "-",
                "marginLimit": 0,
                "marginBalance": 0,
                "marginChange": 0,
                "shortBalance": 0,
                "shortChange": 0,
                "quarters": [],
                "grossMargin": [],
                "opMargin": [],
                "netMargin": [],
                "source": "Yahoo Finance 真實國際報價與歷史 K 線",
                "historyVersion": "global_v1",
                "updatedAt": now_iso,
            },
            "klineData": bars,
            "inst40Data": [],
            "margin20Data": [],
        }
        if cache_dir is not None:
            cache_dir.mkdir(parents=True, exist_ok=True)
            safe_code = re.sub(r"[^A-Za-z0-9._-]", "_", code)
            (cache_dir / f"{safe_code}.json").write_text(
                json.dumps(payload, ensure_ascii=False, separators=(",", ":")), encoding="utf-8"
            )
        return payload

    if market == "idx" or code.upper() in {"TAIEX", "TPEX", "^TWII"}:
        norm_code = "TPEx" if code.upper() == "TPEX" else "TAIEX"
        bars = fetch_index_kline(norm_code)
        now_iso = dt.datetime.now(dt.timezone(dt.timedelta(hours=8))).isoformat(timespec="seconds")
        idx_name = name or ("櫃買指數(上櫃)" if norm_code == "TPEx" else "加權指數(上市)")
        idx_sector = "上櫃指數 · TPEx" if norm_code == "TPEx" else "上市指數 · TWSE"
        payload = {
            "meta": {
                "code": norm_code,
                "name": idx_name,
                "market": "idx",
                "sector": idx_sector,
                "enName": f"{norm_code} · {idx_name}",
                "pe": "-",
                "yieldRate": "-",
                "pb": "-",
                "marginLimit": 0,
                "marginBalance": 0,
                "marginChange": 0,
                "shortBalance": 0,
                "shortChange": 0,
                "quarters": [],
                "grossMargin": [],
                "opMargin": [],
                "netMargin": [],
                "source": "TWSE / TPEx / FinMind 真實指數資料",
                "historyVersion": "idx_vol_v4",
                "updatedAt": now_iso,
            },
            "klineData": bars,
            "inst40Data": [],
            "margin20Data": [],
        }
        if cache_dir is not None:
            cache_dir.mkdir(parents=True, exist_ok=True)
            (cache_dir / f"{norm_code}.json").write_text(
                json.dumps(payload, ensure_ascii=False, separators=(",", ":")), encoding="utf-8"
            )
        return payload

    if market == "fut" or "*" in code or code.upper().startswith("FITX"):
        include_night = is_fut_full_session_code(code)
        default_fut_name = "台指期近全" if include_night else "台指期近(日盤)"
        bars = fetch_taifex_tx_kline(include_night=include_night)
        now_iso = dt.datetime.now(dt.timezone(dt.timedelta(hours=8))).isoformat(timespec="seconds")
        payload = {
            "meta": {
                "code": code,
                "name": name or default_fut_name,
                "market": "fut",
                "sector": "期貨 · TAIFEX",
                "enName": f"{code} · {name or default_fut_name}",
                "pe": "-",
                "yieldRate": "-",
                "pb": "-",
                "marginLimit": 0,
                "marginBalance": 0,
                "marginChange": 0,
                "shortBalance": 0,
                "shortChange": 0,
                "quarters": [],
                "grossMargin": [],
                "opMargin": [],
                "netMargin": [],
                "source": "TAIFEX / FinMind 真實期貨資料",
                "historyVersion": "max_fut_v3",
                "updatedAt": now_iso,
            },
            "klineData": bars,
            "inst40Data": [],
            "margin20Data": [],
        }
        if cache_dir is not None:
            cache_dir.mkdir(parents=True, exist_ok=True)
            safe_code = code.replace("*", "_")
            (cache_dir / f"{safe_code}.json").write_text(
                json.dumps(payload, ensure_ascii=False, separators=(",", ":")), encoding="utf-8"
            )
        return payload

    market = "otc" if market == "otc" else "tse"
    target_codes = {code}

    with concurrent.futures.ThreadPoolExecutor(max_workers=5) as pool:
        f_bars = pool.submit(fetch_yahoo_kline_with_events, code, market)
        f_inst = pool.submit(fetch_finmind_inst40, code)
        f_marg = pool.submit(fetch_finmind_margin20, code)
        f_val = pool.submit(fetch_valuation_cached, code, market)
        f_mops = pool.submit(fetch_quarterly_margins, target_codes, market)
        bars, corp_events = f_bars.result()
        inst40 = f_inst.result()
        margin20 = f_marg.result()
        val_info = f_val.result()
        q_info = f_mops.result().get(
            code, {"quarters": [], "grossMargin": [], "opMargin": [], "netMargin": []}
        )

    latest_m = margin20[-1] if margin20 else {}
    now_iso = dt.datetime.now(dt.timezone(dt.timedelta(hours=8))).isoformat(timespec="seconds")
    sector_label = "上櫃 · TPEx" if market == "otc" else "上市 · TWSE"

    payload = {
        "meta": {
            "code": code,
            "name": name or code,
            "market": market,
            "sector": sector_label,
            "enName": f"{code} · {name or code}",
            "pe": val_info.get("pe", "-"),
            "yieldRate": val_info.get("yieldRate", "-"),
            "pb": val_info.get("pb", "-"),
            "marginLimit": latest_m.get("marginLimit", 0),
            "marginBalance": latest_m.get("marginBal", 0),
            "marginChange": latest_m.get("marginChange", 0),
            "shortBalance": latest_m.get("shortBal", 0),
            "shortChange": latest_m.get("shortChange", 0),
            **q_info,
            "source": "Yahoo / FinMind / MOPS 真實資料",
            "historyVersion": "max_adj_v3",
            "updatedAt": now_iso,
        },
        "klineData": bars,
        "corporateEvents": corp_events,
        "inst40Data": inst40,
        "margin20Data": margin20,
    }

    if cache_dir is not None:
        cache_dir.mkdir(parents=True, exist_ok=True)
        (cache_dir / f"{code}.json").write_text(
            json.dumps(payload, ensure_ascii=False, separators=(",", ":")), encoding="utf-8"
        )
    return payload


def load_existing_stock_data(code: str) -> dict[str, Any]:
    path = DATA_DIR / f"{code}.json"
    if not path.exists():
        return {}
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except Exception:  # noqa: BLE001
        return {}


def main() -> None:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    build_market_directory()

    cfg = json.loads(CONFIG_PATH.read_text(encoding="utf-8"))
    stocks: list[dict[str, Any]] = cfg["stocks"]
    target_codes = {s["code"] for s in stocks}

    bars_map: dict[str, list[dict[str, Any]]] = {}
    all_dates: set[str] = set()
    for stock in stocks:
        code = stock["code"]
        print(f"Fetching STOCK_DAY for {code} ({stock['name']})...")
        bars = (
            fetch_stock_day_tpex(code)
            if stock.get("market") == "otc"
            else fetch_stock_day_twse(code)
        )
        bars_map[code] = bars
        for b in bars:
            all_dates.add(b["date"])
        print(f"  -> {len(bars)} bars (latest: {bars[-1]['date'] if bars else 'none'})")

    sorted_dates_desc = sorted(all_dates, reverse=True)
    recent_40_dates = sorted(sorted_dates_desc[:40])
    recent_20_dates = sorted(sorted_dates_desc[:20])

    existing_map = {code: load_existing_stock_data(code) for code in target_codes}
    inst_by_code_date: dict[str, dict[str, dict[str, Any]]] = {}
    margin_by_code_date: dict[str, dict[str, dict[str, Any]]] = {}
    for code in target_codes:
        ex = existing_map[code]
        inst_by_code_date[code] = {d["fullDate"]: d for d in ex.get("inst40Data", [])}
        margin_by_code_date[code] = {d["fullDate"]: d for d in ex.get("margin20Data", [])}

    for d_str in recent_40_dates:
        if all(d_str in inst_by_code_date[c] for c in target_codes):
            continue
        ymd = d_str.replace("/", "")
        print(f"Fetching T86 for {d_str}...")
        try:
            day_res = fetch_t86_by_date(ymd, target_codes)
        except Exception as err:  # noqa: BLE001
            print(f"[WARN] T86 {ymd}: {err}")
            day_res = {}
        for code, val in day_res.items():
            inst_by_code_date[code][d_str] = {"date": d_str[5:], "fullDate": d_str, **val}
        time.sleep(0.3)

    for d_str in recent_20_dates:
        if all(d_str in margin_by_code_date[c] for c in target_codes):
            continue
        ymd = d_str.replace("/", "")
        print(f"Fetching MI_MARGN for {d_str}...")
        try:
            day_res = fetch_mi_margn_by_date(ymd, target_codes)
        except Exception as err:  # noqa: BLE001
            print(f"[WARN] MI_MARGN {ymd}: {err}")
            day_res = {}
        for code, val in day_res.items():
            margin_by_code_date[code][d_str] = {"date": d_str[5:], "fullDate": d_str, **val}
        time.sleep(0.3)

    print("Fetching BWIBBU_d (PE & Dividend Yield)...")
    bwibbu = fetch_bwibbu_latest(sorted_dates_desc, target_codes)

    print("Fetching MOPS quarterly profitability ratios...")
    margins_map = fetch_quarterly_margins(target_codes, market="tse")

    now_iso = dt.datetime.now(dt.timezone(dt.timedelta(hours=8))).isoformat(timespec="seconds")
    for stock in stocks:
        code = stock["code"]
        inst40 = [inst_by_code_date[code][d] for d in sorted(inst_by_code_date[code].keys())][-40:]
        margin20 = [margin_by_code_date[code][d] for d in sorted(margin_by_code_date[code].keys())][-20:]
        latest_m = margin20[-1] if margin20 else {}
        val_info = bwibbu.get(code, {})
        q_info = margins_map.get(
            code, {"quarters": [], "grossMargin": [], "opMargin": [], "netMargin": []}
        )

        payload = {
            "meta": {
                **stock,
                "pe": val_info.get("pe", "-"),
                "yieldRate": val_info.get("yieldRate", "-"),
                "pb": val_info.get("pb", "-"),
                "marginLimit": latest_m.get("marginLimit", 0),
                "marginBalance": latest_m.get("marginBal", 0),
                "marginChange": latest_m.get("marginChange", 0),
                "shortBalance": latest_m.get("shortBal", 0),
                "shortChange": latest_m.get("shortChange", 0),
                **q_info,
                "source": "TWSE / MOPS 公開資料",
                "updatedAt": now_iso,
            },
            "klineData": bars_map[code],
            "inst40Data": inst40,
            "margin20Data": margin20,
        }
        (DATA_DIR / f"{code}.json").write_text(
            json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8"
        )
        print(
            f"Wrote data/{code}.json: bars={len(payload['klineData'])}, "
            f"inst={len(inst40)}, margin={len(margin20)}, quarters={len(q_info['quarters'])}"
        )

    index_payload = {
        "updatedAt": now_iso,
        "source": "TWSE / MOPS 公開資料",
        "stocks": stocks,
    }
    (DATA_DIR / "stocks_index.json").write_text(
        json.dumps(index_payload, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    refresh_static_market_snapshots()
    print("Done.")


def refresh_static_market_snapshots() -> None:
    """Sync static index & futures JSON snapshots (TAIEX, TPEx, FITXN*1) so offline/mobile fallback never stalls."""
    targets = [
        ("TAIEX", "idx", "加權指數(上市)", "TAIEX.json"),
        ("TPEx", "idx", "櫃買指數(上櫃)", "TPEx.json"),
        ("FITXN*1", "fut", "台指期近全", "FITXN_1.json"),
    ]
    for code, mkt, nm, fname in targets:
        out_path = DATA_DIR / fname
        try:
            fresh = fetch_single_stock(code, market=mkt, name=nm, cache_dir=None)
            fresh_bars = fresh.get("klineData") or []
            if not fresh_bars:
                print(f"[WARN] Static snapshot {code}: empty fresh bars, keeping existing.")
                continue
            existing = {}
            if out_path.exists():
                try:
                    existing = json.loads(out_path.read_text(encoding="utf-8"))
                except Exception:  # noqa: BLE001
                    existing = {}
            old_bars = existing.get("klineData") or []
            by_date: dict[str, dict[str, Any]] = {}
            for b in old_bars:
                if b and b.get("date"):
                    by_date[str(b["date"])] = b
            for b in fresh_bars:
                if b and b.get("date"):
                    by_date[str(b["date"])] = b
            merged_bars = [by_date[d] for d in sorted(by_date.keys())]
            for i in range(1, len(merged_bars)):
                if not merged_bars[i].get("prevClose"):
                    merged_bars[i]["prevClose"] = merged_bars[i - 1]["close"]
            fresh["klineData"] = merged_bars
            out_path.write_text(
                json.dumps(fresh, ensure_ascii=False, separators=(",", ":")), encoding="utf-8"
            )
            print(
                f"Updated data/{fname}: bars={len(merged_bars)}, "
                f"latest={merged_bars[-1]['date'] if merged_bars else 'none'}"
            )
        except Exception as err:  # noqa: BLE001
            print(f"[WARN] Static snapshot {code} update failed: {err}")


CNYES_GLOBAL_SYMBOL_MAP: dict[str, str] = {
    "^DJI": "GI:DJI:INDEX",
    "^IXIC": "GI:IXIC:INDEX",
    "^NDX": "GI:NDX:INDEX",
    "^GSPC": "GI:INX:INDEX",
    "^SOX": "GI:SOX:INDEX",
    "^N225": "GI:NKY:INDEX",
    "^KS11": "GI:KOSPI:INDEX",
    "^HSI": "GI:HSI:INDEX",
}

GLOBAL_MARKET_CATEGORIES: dict[str, dict[str, Any]] = {
    "global_stocks": {
        "label": "1. 國際股市指數 (鉅亨網為主/Yahoo備援)",
        "items": [
            {"code": "^DJI", "name": "道瓊指數", "unit": "點", "decimals": 2},
            {"code": "^IXIC", "name": "NASDAQ", "unit": "點", "decimals": 2},
            {"code": "^NDX", "name": "NASDAQ100", "unit": "點", "decimals": 2},
            {"code": "^GSPC", "name": "S&P 500", "unit": "點", "decimals": 2},
            {"code": "^SOX", "name": "費城半導體", "unit": "點", "decimals": 2},
            {"code": "^N225", "name": "日經225指數", "unit": "點", "decimals": 2},
            {"code": "^KS11", "name": "南韓綜合指數", "unit": "點", "decimals": 2},
            {"code": "^HSI", "name": "恆生指數", "unit": "點", "decimals": 2},
        ],
    },
    "global_us_futures": {
        "label": "2. 美股期指 (小道/小那/小SP/小羅素)",
        "items": [
            {"code": "YM=F", "name": "小道瓊期 (YM=F)", "unit": "點", "decimals": 1},
            {"code": "NQ=F", "name": "小那斯達克期 (NQ=F)", "unit": "點", "decimals": 2},
            {"code": "ES=F", "name": "小S&P500期 (ES=F)", "unit": "點", "decimals": 2},
            {"code": "RTY=F", "name": "小羅素2000期 (RTY=F)", "unit": "點", "decimals": 2},
        ],
    },
    "global_us_stocks": {
        "label": "3. 熱門美股 (鉅亨網即時/Yahoo備援)",
        "items": [
            {"code": "TSM", "name": "台積電ADR", "unit": "USD", "decimals": 2},
            {"code": "NVDA", "name": "輝達", "unit": "USD", "decimals": 2},
            {"code": "AAPL", "name": "蘋果", "unit": "USD", "decimals": 2},
            {"code": "MSFT", "name": "微軟", "unit": "USD", "decimals": 2},
            {"code": "TSLA", "name": "特斯拉", "unit": "USD", "decimals": 2},
            {"code": "AMD", "name": "超微半導體", "unit": "USD", "decimals": 2},
            {"code": "AVGO", "name": "博通", "unit": "USD", "decimals": 2},
            {"code": "META", "name": "Meta平台", "unit": "USD", "decimals": 2},
            {"code": "GOOGL", "name": "Alphabet(A)", "unit": "USD", "decimals": 2},
            {"code": "AMZN", "name": "亞馬遜", "unit": "USD", "decimals": 2},
        ],
    },
    "global_energy": {
        "label": "4. 國際油價能源/貴金屬",
        "items": [
            {"code": "BZ=F", "name": "倫敦原油期 (Brent)", "unit": "USD", "decimals": 2},
            {"code": "CL=F", "name": "道瓊原油期 (WTI)", "unit": "USD", "decimals": 2},
            {"code": "GC=F", "name": "現貨黃金/期 (GC=F)", "unit": "USD", "decimals": 2},
            {"code": "SI=F", "name": "現貨白銀/期 (SI=F)", "unit": "USD", "decimals": 3},
        ],
    },
    "global_agri": {
        "label": "5. 國際農產品",
        "items": [
            {"code": "ZS=F", "name": "道瓊黃豆", "unit": "USX", "decimals": 2},
            {"code": "ZW=F", "name": "道瓊小麥", "unit": "USX", "decimals": 2},
            {"code": "ZC=F", "name": "道瓊玉米", "unit": "USX", "decimals": 2},
            {"code": "CT=F", "name": "近月紐約棉花", "unit": "USX", "decimals": 2},
        ],
    },
    "global_crypto": {
        "label": "6. 數位貨幣",
        "items": [
            {"code": "BTC-USD", "name": "比特幣 BTC", "unit": "USD", "decimals": 2},
            {"code": "ETH-USD", "name": "以太幣 ETH", "unit": "USD", "decimals": 2},
            {"code": "BNB-USD", "name": "幣安幣 BNB", "unit": "USD", "decimals": 2},
            {"code": "XRP-USD", "name": "瑞波幣 XRP", "unit": "USD", "decimals": 4},
        ],
    },
    "global_rates": {
        "label": "7. 公債殖利率 / VIX",
        "items": [
            {"code": "^VIX", "name": "VIX恐慌指數", "unit": "點", "decimals": 2},
            {"code": "^TNX", "name": "美國10年公債殖利率", "unit": "%", "decimals": 3},
            {"code": "^TYX", "name": "美國30年公債殖利率", "unit": "%", "decimals": 3},
        ],
    },
}


def _to_cnyes_global_sym(code: str) -> str | None:
    cu = str(code or "").strip().upper()
    if cu in CNYES_GLOBAL_SYMBOL_MAP:
        return CNYES_GLOBAL_SYMBOL_MAP[cu]
    if re.fullmatch(r"[A-Z]{1,5}(?:\.[A-Z])?", cu):
        return f"USS:{cu}:STOCK"
    return None


def _fetch_cnyes_global_quotes_batch(specs: list[tuple[str, dict[str, Any]]]) -> dict[str, dict[str, Any]]:
    """Fetch international indices & US stocks from cnyes (鉅亨網) in one fast batch request."""
    csym_map: dict[str, tuple[str, dict[str, Any]]] = {}
    for ck, spec in specs:
        csym = _to_cnyes_global_sym(spec["code"])
        if csym:
            csym_map[csym] = (ck, spec)
    if not csym_map:
        return {}
    url = "https://ws.api.cnyes.com/ws/api/v1/quote/quotes/" + urllib.parse.quote(",".join(csym_map.keys()), safe=":,")
    tz_tw = dt.timezone(dt.timedelta(hours=8))
    out: dict[str, dict[str, Any]] = {}
    try:
        req = urllib.request.Request(url, headers={**HEADERS, "Accept": "application/json", "Referer": "https://www.cnyes.com/"})
        with urllib.request.urlopen(req, context=SSL_CTX, timeout=6) as resp:
            payload = json.loads(resp.read().decode("utf-8", errors="replace"))
        for it in (payload.get("data") if isinstance(payload, dict) else []) or []:
            if not isinstance(it, dict):
                continue
            csym = str(it.get("0") or "").strip()
            mapped = csym_map.get(csym)
            if not mapped:
                continue
            cat_key, spec = mapped
            sym = spec["code"]
            dec = int(spec.get("decimals", 2))
            price = parse_num(it.get("6"))
            if price is None or price <= 0:
                continue
            prev_c = parse_num(it.get("21"))
            op = parse_num(it.get("19"))
            hi = parse_num(it.get("12"))
            lo = parse_num(it.get("13"))
            vol = parse_num(it.get("200013")) or parse_num(it.get("800001"))
            chg = parse_num(it.get("11"))
            pct = parse_num(it.get("56"))
            if chg is None and prev_c and prev_c > 0:
                chg = price - prev_c
            if pct is None and prev_c and prev_c > 0 and chg is not None:
                pct = (chg / prev_c) * 100.0
            ts_raw = parse_num(it.get("200007"))
            time_str = dt.datetime.fromtimestamp(int(ts_raw), tz_tw).strftime("%m/%d %H:%M") if (ts_raw and ts_raw > 1_000_000_000) else None
            cn_name = str(it.get("200009") or "").strip() or spec["name"]
            out[sym] = {
                "code": sym,
                "name": cn_name,
                "category": cat_key,
                "market": "global",
                "unit": spec.get("unit", ""),
                "decimals": dec,
                "price": round(float(price), dec),
                "prevClose": round(float(prev_c), dec) if prev_c is not None else None,
                "change": round(float(chg), dec) if chg is not None else None,
                "changePct": round(float(pct), 2) if pct is not None else None,
                "open": round(float(op), dec) if op is not None else None,
                "high": round(float(hi), dec) if hi is not None else None,
                "low": round(float(lo), dec) if lo is not None else None,
                "volume": int(round(float(vol))) if vol is not None else None,
                "time": time_str,
                "source": "cnyes_global",
            }
    except Exception:  # noqa: BLE001
        return {}
    return out


def _fetch_single_global_quote(spec: dict[str, Any], cat_key: str) -> dict[str, Any]:
    sym = spec["code"]
    dec = int(spec.get("decimals", 2))
    url = f"https://query1.finance.yahoo.com/v8/finance/chart/{urllib.parse.quote(sym)}?range=1d&interval=5m"
    base = {
        "code": sym,
        "name": spec["name"],
        "category": cat_key,
        "market": "global",
        "unit": spec.get("unit", ""),
        "decimals": dec,
        "price": None,
        "prevClose": None,
        "change": None,
        "changePct": None,
        "high": None,
        "low": None,
        "open": None,
        "volume": None,
        "time": None,
        "source": "yahoo_global",
    }
    try:
        payload = http_get_json(url, timeout=8)
        res = (payload.get("chart", {}).get("result") or [None])[0]
        if not res:
            return base
        meta = res.get("meta", {})
        price = parse_num(meta.get("regularMarketPrice"))
        prev_c = parse_num(meta.get("chartPreviousClose")) or parse_num(meta.get("previousClose"))
        quote = (res.get("indicators", {}).get("quote") or [{}])[0]
        opens = [float(x) for x in (quote.get("open") or []) if x is not None]
        if price is None:
            closes = [float(x) for x in (quote.get("close") or []) if x is not None]
            price = closes[-1] if closes else None
        if price is not None and prev_c is not None and prev_c > 0:
            chg = price - prev_c
            pct = (chg / prev_c) * 100.0
        else:
            chg = None
            pct = None
        reg_ts = meta.get("regularMarketTime")
        tz_tw = dt.timezone(dt.timedelta(hours=8))
        time_str = dt.datetime.fromtimestamp(int(reg_ts), tz_tw).strftime("%m/%d %H:%M") if reg_ts else None
        base.update({
            "price": round(float(price), dec) if price is not None else None,
            "prevClose": round(float(prev_c), dec) if prev_c is not None else None,
            "change": round(float(chg), dec) if chg is not None else None,
            "changePct": round(float(pct), 2) if pct is not None else None,
            "open": round(opens[0], dec) if opens else None,
            "high": round(float(meta.get("regularMarketDayHigh")), dec) if meta.get("regularMarketDayHigh") is not None else None,
            "low": round(float(meta.get("regularMarketDayLow")), dec) if meta.get("regularMarketDayLow") is not None else None,
            "volume": int(round(float(meta.get("regularMarketVolume") or 0))) if meta.get("regularMarketVolume") is not None else None,
            "time": time_str,
        })
    except Exception:
        pass
    return base


def fetch_global_quotes(category: str | None = None) -> dict[str, Any]:
    """Fetch real-time international quotes: cnyes (鉅亨網) primary for global indices & US stocks, Yahoo Finance fallback."""
    cat_keys = [category] if (category and category in GLOBAL_MARKET_CATEGORIES) else list(GLOBAL_MARKET_CATEGORIES.keys())
    all_specs: list[tuple[str, dict[str, Any]]] = []
    for ck in cat_keys:
        for spec in GLOBAL_MARKET_CATEGORIES[ck]["items"]:
            all_specs.append((ck, spec))

    # P2 Primary: 鉅亨網 cnyes 批次即時（美股與國際股市指數跳動即時、中文名對齊鉅亨網）
    cnyes_map = _fetch_cnyes_global_quotes_batch(all_specs)

    # P3 Fallback: 鉅亨網未涵蓋（美股期指/油金/農產品/加密貨幣/公債）或漏接者自動補查 Yahoo Finance
    missing_specs = [(ck, spec) for ck, spec in all_specs if spec["code"] not in cnyes_map]
    yahoo_map: dict[str, dict[str, Any]] = {}
    if missing_specs:
        with concurrent.futures.ThreadPoolExecutor(max_workers=8) as pool:
            futs = [(spec["code"], pool.submit(_fetch_single_global_quote, spec, ck)) for ck, spec in missing_specs]
            for code_k, fut in futs:
                yahoo_map[code_k] = fut.result()

    results_by_cat: dict[str, list[dict[str, Any]]] = {ck: [] for ck in cat_keys}
    used_cnyes = 0
    used_yahoo = 0
    for ck, spec in all_specs:
        code_k = spec["code"]
        if code_k in cnyes_map:
            results_by_cat[ck].append(cnyes_map[code_k])
            used_cnyes += 1
        elif code_k in yahoo_map:
            results_by_cat[ck].append(yahoo_map[code_k])
            if yahoo_map[code_k].get("price") is not None:
                used_yahoo += 1

    now_iso = dt.datetime.now(dt.timezone(dt.timedelta(hours=8))).isoformat(timespec="seconds")
    categories_out = {
        ck: {"label": GLOBAL_MARKET_CATEGORIES[ck]["label"], "items": results_by_cat[ck]}
        for ck in cat_keys
    }
    if used_cnyes > 0 and used_yahoo > 0:
        src_label = f"鉅亨網即時 ({used_cnyes}) + Yahoo備援 ({used_yahoo})"
    elif used_cnyes > 0:
        src_label = "鉅亨網 cnyes 即時國際行情"
    else:
        src_label = "Yahoo Finance 即時國際行情 (備援)"
    return {
        "ok": True,
        "source": src_label,
        "updatedAt": now_iso,
        "categories": categories_out,
    }


_SPECIAL_BASE_LOCK = threading.Lock()
_SPECIAL_BASE_CACHE: tuple[float, list[dict[str, Any]], str, str] | None = None
_SPECIAL_BASE_TTL_SEC = 600.0


def _parse_roc_compact_date(raw: Any) -> str:
    """Parse ROC compact date like '1151208' or '115/12/08' -> '2026/12/08'."""
    s = re.sub(r"\D", "", str(raw or "").strip())
    if len(s) == 7:
        try:
            y = int(s[:3]) + 1911
            m = int(s[3:5])
            d = int(s[5:7])
            dt.date(y, m, d)
            return f"{y:04d}/{m:02d}/{d:02d}"
        except ValueError:
            return ""
    if len(s) == 8:
        try:
            y, m, d = int(s[:4]), int(s[4:6]), int(s[6:8])
            dt.date(y, m, d)
            return f"{y:04d}/{m:02d}/{d:02d}"
        except ValueError:
            return ""
    return ""


def _load_special_base_items(force_base: bool = False) -> tuple[list[dict[str, Any]], str, str]:
    """Load cached EOD/valuation/chip base table for all TWSE + TPEx stocks.

    Returns `(items, chip_date, eod_date)`.
    """
    global _SPECIAL_BASE_CACHE
    now_mono = time.monotonic()
    now_tw = dt.datetime.now(dt.timezone(dt.timedelta(hours=8)))
    tw_today = now_tw.strftime("%Y/%m/%d")
    hhmm = now_tw.hour * 100 + now_tw.minute
    with _SPECIAL_BASE_LOCK:
        if _SPECIAL_BASE_CACHE and not force_base:
            cached_ts, cached_items, cached_chip, cached_eod = _SPECIAL_BASE_CACHE
            # 盤後 14:00~17:30 若官方尚未公布當日收盤/籌碼，縮短基底快取至 180 秒以盡快切換至官方當日完整收盤
            eff_ttl = 180.0 if (now_tw.weekday() < 5 and 1400 <= hhmm <= 1730 and (cached_eod < tw_today or cached_chip < tw_today)) else _SPECIAL_BASE_TTL_SEC
            if (now_mono - cached_ts) < eff_ttl:
                return [dict(x) for x in cached_items], cached_chip, cached_eod

    with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
        f_day = pool.submit(http_get_json, "https://openapi.twse.com.tw/v1/exchangeReport/STOCK_DAY_ALL", 10)
        f_tpex = pool.submit(http_get_json, "https://www.tpex.org.tw/openapi/v1/tpex_mainboard_quotes", 10)
        f_bw = pool.submit(http_get_json, "https://openapi.twse.com.tw/v1/exchangeReport/BWIBBU_ALL", 10)
        f_tpex_bw = pool.submit(http_get_json, "https://www.tpex.org.tw/openapi/v1/tpex_mainboard_peratio_analysis", 10)
        day_rows = f_day.result()
        try:
            tpex_rows = f_tpex.result() or []
        except Exception:  # noqa: BLE001
            tpex_rows = []
        bw_rows = f_bw.result()
        try:
            tpex_bw_rows = f_tpex_bw.result() or []
        except Exception:  # noqa: BLE001
            tpex_bw_rows = []

    bw_map: dict[str, dict[str, float | None]] = {}
    for row in bw_rows:
        c = str(row.get("Code", "")).strip()
        if not c:
            continue
        bw_map[c] = {
            "pe": parse_num(row.get("PEratio")),
            "yield": parse_num(row.get("DividendYield")),
            "pb": parse_num(row.get("PBratio")),
        }
    for row in tpex_bw_rows:
        c = str(row.get("SecuritiesCompanyCode", "")).strip()
        if not c or c in bw_map:
            continue
        bw_map[c] = {
            "pe": parse_num(row.get("PriceEarningRatio")),
            "yield": parse_num(row.get("YieldRatio")),
            "pb": parse_num(row.get("PriceBookRatio")),
        }

    # Find latest available T86 & MI_MARGN trading day
    t86_map: dict[str, dict[str, Any]] = {}
    margn_map: dict[str, dict[str, Any]] = {}
    chip_date = ""
    today = dt.date.today()
    for offset in range(7):
        d_obj = today - dt.timedelta(days=offset)
        if d_obj.weekday() >= 5:
            continue
        ymd = d_obj.strftime("%Y%m%d")
        try:
            t_res = fetch_t86_by_date(ymd, None)
            if t_res:
                t86_map = t_res
                chip_date = d_obj.strftime("%Y/%m/%d")
                try:
                    margn_map = fetch_mi_margn_by_date(ymd, None)
                except Exception:  # noqa: BLE001
                    margn_map = {}
                break
        except Exception:  # noqa: BLE001
            continue

    items: list[dict[str, Any]] = []
    for r in day_rows:
        code = str(r.get("Code", "")).strip()
        name = str(r.get("Name", "")).strip()
        open_p = parse_num(r.get("OpeningPrice"))
        high_p = parse_num(r.get("HighestPrice"))
        low_p = parse_num(r.get("LowestPrice"))
        close_p = parse_num(r.get("ClosingPrice"))
        chg = parse_num(r.get("Change"))
        vol_shares = parse_num(r.get("TradeVolume")) or 0.0
        if not code or not name or close_p is None or close_p <= 0:
            continue
        vol_lots = int(round(vol_shares / 1000.0))
        prev_p = close_p - (chg or 0.0)
        chg_pct = ((chg or 0.0) / prev_p * 100.0) if prev_p > 0 else 0.0

        op = open_p if (open_p and open_p > 0) else prev_p
        hi = high_p if (high_p and high_p > 0) else close_p
        lo = low_p if (low_p and low_p > 0) else close_p
        amp_pct = ((hi - lo) / prev_p * 100.0) if prev_p > 0 else 0.0
        bull_body_pct = ((close_p - op) / op * 100.0) if op > 0 else 0.0
        lower_shadow_pct = ((min(op, close_p) - lo) / close_p * 100.0) if close_p > 0 else 0.0

        bw = bw_map.get(code, {})
        t86 = t86_map.get(code, {})
        mg = margn_map.get(code, {})
        m_bal = mg.get("marginBal", 0)
        s_bal = mg.get("shortBal", 0)
        short_ratio = (s_bal / m_bal * 100.0) if (m_bal >= 100 and s_bal >= 30) else None

        items.append({
            "code": code,
            "name": name,
            "market": "tse",
            "price": round(close_p, 2),
            "prevClose": round(prev_p, 2),
            "change": round(chg or 0.0, 2),
            "changePct": round(chg_pct, 2),
            "volume": vol_lots,
            "ampPct": round(amp_pct, 2),
            "bullBodyPct": round(bull_body_pct, 2),
            "lowerShadowPct": round(lower_shadow_pct, 2),
            "pe": bw.get("pe"),
            "yield": bw.get("yield"),
            "pb": bw.get("pb"),
            "foreign": t86.get("foreign", 0),
            "trust": t86.get("trust", 0),
            "instTotal": t86.get("total", 0),
            "marginChange": mg.get("marginChange", 0),
            "shortRatio": round(short_ratio, 2) if short_ratio is not None else None,
            "isLive": False,
        })

    for r in tpex_rows:
        code = str(r.get("SecuritiesCompanyCode", "")).strip()
        name = str(r.get("CompanyName", "")).strip()
        open_p = parse_num(r.get("Open"))
        high_p = parse_num(r.get("High"))
        low_p = parse_num(r.get("Low"))
        close_p = parse_num(r.get("Close"))
        chg = parse_num(r.get("Change"))
        vol_shares = parse_num(r.get("TradingShares")) or 0.0
        if not code or not name or close_p is None or close_p <= 0:
            continue
        vol_lots = int(round(vol_shares / 1000.0))
        prev_p = close_p - (chg or 0.0)
        chg_pct = ((chg or 0.0) / prev_p * 100.0) if prev_p > 0 else 0.0
        op = open_p if (open_p and open_p > 0) else prev_p
        hi = high_p if (high_p and high_p > 0) else close_p
        lo = low_p if (low_p and low_p > 0) else close_p
        amp_pct = ((hi - lo) / prev_p * 100.0) if prev_p > 0 else 0.0
        bull_body_pct = ((close_p - op) / op * 100.0) if op > 0 else 0.0
        lower_shadow_pct = ((min(op, close_p) - lo) / close_p * 100.0) if close_p > 0 else 0.0
        bw = bw_map.get(code, {})
        items.append({
            "code": code,
            "name": name,
            "market": "otc",
            "price": round(close_p, 2),
            "prevClose": round(prev_p, 2),
            "change": round(chg or 0.0, 2),
            "changePct": round(chg_pct, 2),
            "volume": vol_lots,
            "ampPct": round(amp_pct, 2),
            "bullBodyPct": round(bull_body_pct, 2),
            "lowerShadowPct": round(lower_shadow_pct, 2),
            "pe": bw.get("pe"),
            "yield": bw.get("yield"),
            "pb": bw.get("pb"),
            "foreign": 0,
            "trust": 0,
            "instTotal": 0,
            "marginChange": 0,
            "shortRatio": None,
            "isLive": False,
        })

    eod_dates = [
        _parse_roc_compact_date(r.get("Date"))
        for r in (day_rows[:5] if isinstance(day_rows, list) else [])
    ]
    eod_dates.extend(
        _parse_roc_compact_date(r.get("Date"))
        for r in (tpex_rows[:5] if isinstance(tpex_rows, list) else [])
    )
    eod_dates = [d for d in eod_dates if d]
    eod_date = max(eod_dates) if eod_dates else chip_date

    with _SPECIAL_BASE_LOCK:
        _SPECIAL_BASE_CACHE = (now_mono, [dict(x) for x in items], chip_date, eod_date)
    return items, chip_date, eod_date


def _fetch_single_yahoo_tw_live(code: str, market: str, tw_date: str) -> dict[str, Any] | None:
    """Fetch a single Taiwan stock's live intraday quote from Yahoo Finance v8 (today-dated only)."""
    sfx = "TWO" if market == "otc" else "TW"
    url = f"https://query1.finance.yahoo.com/v8/finance/chart/{urllib.parse.quote(f'{code}.{sfx}')}?range=1d&interval=5m"
    try:
        payload = http_get_json(url, timeout=5)
        res = (payload.get("chart", {}).get("result") or [None])[0]
        if not res:
            return None
        meta = res.get("meta") or {}
        price = parse_num(meta.get("regularMarketPrice"))
        if price is None or price <= 0:
            return None
        reg_ts = meta.get("regularMarketTime")
        if not reg_ts:
            return None
        tz_tw = dt.timezone(dt.timedelta(hours=8))
        dt_tw = dt.datetime.fromtimestamp(int(reg_ts), tz_tw)
        q_date = dt_tw.strftime("%Y/%m/%d")
        if q_date < tw_date:
            return None
        prev_c = parse_num(meta.get("chartPreviousClose")) or parse_num(meta.get("previousClose")) or price
        hi = parse_num(meta.get("regularMarketDayHigh")) or price
        lo = parse_num(meta.get("regularMarketDayLow")) or price
        vol_shares = parse_num(meta.get("regularMarketVolume"))
        vol_lots = int(round(vol_shares / 1000.0)) if (vol_shares is not None and vol_shares >= 0) else None
        quote = (res.get("indicators", {}).get("quote") or [{}])[0]
        opens = [float(x) for x in (quote.get("open") or []) if x is not None and float(x) > 0]
        op = opens[0] if opens else prev_c
        return {
            "code": code,
            "price": round(float(price), 2),
            "prevClose": round(float(prev_c), 2),
            "open": round(float(op), 2),
            "high": round(float(max(hi, op, price)), 2),
            "low": round(float(min(lo, op, price)), 2),
            "volume": vol_lots,
            "date": q_date,
            "time": dt_tw.strftime("%H:%M:%S"),
            "source": "yahoo_live",
        }
    except Exception:  # noqa: BLE001
        return None


def _fetch_yahoo_tw_live_quotes(
    pairs: list[tuple[str, str]],
    tw_date: str,
    max_workers: int = 12,
) -> dict[str, dict[str, Any]]:
    """Parallel Yahoo Finance v8 intraday fallback when TWSE MIS rate-limits or drops connections."""
    if not pairs:
        return {}
    out: dict[str, dict[str, Any]] = {}
    with concurrent.futures.ThreadPoolExecutor(max_workers=min(max_workers, len(pairs))) as pool:
        futs = {
            pool.submit(_fetch_single_yahoo_tw_live, code, mkt, tw_date): code
            for code, mkt in pairs
        }
        for fut in concurrent.futures.as_completed(futs):
            code = futs[fut]
            try:
                q = fut.result()
                if q:
                    out[code] = q
            except Exception:  # noqa: BLE001
                pass
    return out


def fetch_special_market_quotes(
    mis_batch_fetcher: Any = None,
    dde_quotes: dict[str, dict[str, Any]] | None = None,
    force_base: bool = False,
) -> dict[str, Any]:
    """Fetch real full-market TWSE + TPEx rankings with LIVE intraday MIS + Yahoo + XQ DDE overlay."""
    items, chip_date, eod_date = _load_special_base_items(force_base=force_base)
    by_code = {x["code"]: x for x in items}

    tz_tw = dt.timezone(dt.timedelta(hours=8))
    now_tw = dt.datetime.now(tz_tw)
    tw_date = now_tw.strftime("%Y/%m/%d")
    hhmm = now_tw.hour * 100 + now_tw.minute
    # 週一至週五 09:00 起，只要官方 OpenAPI (STOCK_DAY_ALL) 尚未更新至今日，即持續以 P1(XQ) -> P2(MIS) -> P3(Yahoo) 覆寫當日行情（不再於 14:35 提前退回昨日）
    need_live_overlay = (now_tw.weekday() < 5) and (hhmm >= 900) and (eod_date < tw_date)

    live_updated_count = 0
    latest_quote_time = ""
    source_counts = {"mis": 0, "yahoo": 0, "dde": 0}

    if need_live_overlay:
        # 挑出最活躍上市/上櫃/動能/籌碼/財務代表股約 120 檔（僅 6 批 MIS，大幅降低觸發證交所限流機率）
        live_pairs: list[tuple[str, str]] = []
        seen_p: set[str] = set()

        def _add_rows(rows: list[dict[str, Any]], cap: int) -> None:
            cnt = 0
            for it in rows:
                if cnt >= cap or len(live_pairs) >= 120:
                    break
                c = it["code"]
                if c in seen_p:
                    continue
                seen_p.add(c)
                live_pairs.append((c, it["market"]))
                cnt += 1

        tse_items = sorted((x for x in items if x["market"] == "tse"), key=lambda x: x["volume"], reverse=True)
        otc_items = sorted((x for x in items if x["market"] == "otc"), key=lambda x: x["volume"], reverse=True)
        active_base = [x for x in items if x["volume"] >= 100]
        _add_rows(tse_items, 50)
        _add_rows(otc_items, 35)
        _add_rows(sorted(active_base, key=lambda x: x["changePct"], reverse=True), 12)
        _add_rows(sorted(active_base, key=lambda x: x["changePct"]), 12)
        _add_rows(sorted((x for x in items if x["foreign"] > 0), key=lambda x: x["foreign"], reverse=True), 6)
        _add_rows(sorted((x for x in items if x["trust"] > 0), key=lambda x: x["trust"], reverse=True), 5)

        # 統一透過 Data Gateway 驗證與優先序決策（P1 XQ DDE -> P2 官方 MIS -> P3 Yahoo 即時）
        bridge_dir = str(ROOT_DIR / "bridge")
        if bridge_dir not in sys.path:
            sys.path.insert(0, bridge_dir)
        from data_gateway import fetch_yahoo_live_batch as _gw_yahoo_batch
        from data_gateway import resolve_quotes_batch as _gw_resolve_batch

        dde_map: dict[str, dict[str, Any]] = {}
        if dde_quotes:
            for c, q in dde_quotes.items():
                if c in by_code and isinstance(q, dict) and q.get("price") is not None:
                    q_copy = dict(q)
                    q_copy["source"] = "xq_dde"
                    dde_map[c] = q_copy

        mis_map: dict[str, dict[str, Any]] = {}
        if callable(mis_batch_fetcher) and live_pairs:
            try:
                try:
                    fetched = mis_batch_fetcher(live_pairs, chunk_size=20, max_workers=2) or {}
                except TypeError:
                    fetched = mis_batch_fetcher(live_pairs) or {}
                for c, q in fetched.items():
                    if isinstance(q, dict) and q.get("price") is not None:
                        q_copy = dict(q)
                        q_copy.setdefault("source", "twse_mis")
                        mis_map[c] = q_copy
            except Exception:  # noqa: BLE001
                pass

        # 先用 P1+P2 進閘道檢核，確認已有多少筆今日有效即時資料
        verified_p12 = _gw_resolve_batch(
            symbols=live_pairs,
            dde_quotes=dde_map,
            mis_quotes=mis_map,
            require_today=True,
        )

        # Priority 3: 當 P1(XQ) + P2(MIS) 今日有效筆數不足 50 檔時，啟動 Yahoo v8 即時備援再統一過閘道
        yf_map: dict[str, dict[str, Any]] = {}
        if len(verified_p12) < 50 and live_pairs:
            missing_pairs = [(c, m) for c, m in live_pairs if c not in verified_p12][:90]
            if missing_pairs:
                yf_map = _gw_yahoo_batch(missing_pairs, require_today_date=tw_date, max_workers=12)

        live_map = _gw_resolve_batch(
            symbols=live_pairs,
            dde_quotes=dde_map,
            mis_quotes=mis_map,
            yahoo_quotes=yf_map,
            require_today=True,
        )

        for c, q in live_map.items():
            it = by_code.get(c)
            if not it:
                continue
            q_px = parse_num(q.get("price"))
            if q_px is None or q_px <= 0:
                continue
            q_date = str(q.get("date") or "")[:10]
            if q_date and q_date < tw_date:
                continue
            q_prev = parse_num(q.get("prevClose"))
            if not q_prev or q_prev <= 0:
                q_prev = float(it.get("price") or q_px)
            q_open = parse_num(q.get("open"))
            q_high = parse_num(q.get("high"))
            q_low = parse_num(q.get("low"))
            q_vol = parse_num(q.get("volume"))
            op = q_open if (q_open and q_open > 0) else q_prev
            hi = max(q_high if (q_high and q_high > 0) else q_px, op, q_px)
            lo = min(q_low if (q_low and q_low > 0) else q_px, op, q_px)
            chg = q_px - q_prev
            chg_pct = (chg / q_prev * 100.0) if q_prev > 0 else 0.0
            amp_pct = ((hi - lo) / q_prev * 100.0) if q_prev > 0 else 0.0
            bull_body_pct = ((q_px - op) / op * 100.0) if op > 0 else 0.0
            lower_shadow_pct = ((min(op, q_px) - lo) / q_px * 100.0) if q_px > 0 else 0.0

            it["price"] = round(q_px, 2)
            it["prevClose"] = round(q_prev, 2)
            it["change"] = round(chg, 2)
            it["changePct"] = round(chg_pct, 2)
            if q_vol is not None and q_vol >= 0:
                it["volume"] = int(round(q_vol))
            it["ampPct"] = round(amp_pct, 2)
            it["bullBodyPct"] = round(bull_body_pct, 2)
            it["lowerShadowPct"] = round(lower_shadow_pct, 2)
            it["isLive"] = True
            live_updated_count += 1

            q_src = str(q.get("source") or "")
            if q_src == "xq_dde":
                source_counts["dde"] += 1
            elif q_src == "yahoo_live":
                source_counts["yahoo"] += 1
            else:
                source_counts["mis"] += 1

            qt = str(q.get("time") or "")[:8]
            if qt and qt > latest_quote_time:
                latest_quote_time = qt

    def top_list(filtered: list[dict[str, Any]], key_fn: Any, reverse: bool, label_fn: Any) -> list[dict[str, Any]]:
        ranked = sorted(filtered, key=key_fn, reverse=reverse)[:20]
        return [{
            "code": x["code"],
            "name": x["name"],
            "market": x["market"],
            "price": x["price"],
            "prevClose": x.get("prevClose"),
            "change": x["change"],
            "changePct": x["changePct"],
            "volume": x["volume"],
            "isLive": bool(x.get("isLive")),
            "metricLabel": label_fn(x),
        } for x in ranked]

    is_realtime = live_updated_count >= 15
    # 盤中即時行情與技術面排行嚴格只取今日即時標的，避免昨日盤後大量覆蓋今日盤中量
    price_pool = [x for x in items if x.get("isLive") and x["volume"] > 0] if is_realtime else items
    active_price = [x for x in price_pool if x["volume"] >= (50 if is_realtime else 100)]
    if len(active_price) < 20:
        active_price = price_pool
    active_all = [x for x in items if x["volume"] >= 100]

    now_hms = latest_quote_time or now_tw.strftime("%H:%M:%S")
    live_src_parts: list[str] = []
    if source_counts["mis"] > 0:
        live_src_parts.append("MIS")
    if source_counts["yahoo"] > 0:
        live_src_parts.append("Yahoo")
    if source_counts["dde"] > 0:
        live_src_parts.append("XQ")
    live_src_name = "＋".join(live_src_parts) if live_src_parts else "即時"
    in_cash_session = (now_tw.weekday() < 5) and (900 <= hhmm <= 1335)
    if is_realtime:
        phase_lbl = "即時" if in_cash_session else "當日收盤"
        src_text = f"● {phase_lbl} {live_src_name} 行情 ({tw_date} {now_hms} · {live_updated_count}檔 / 籌碼日:{chip_date or '-'})"
    else:
        src_text = f"TWSE+TPEx 上市櫃全市場公開資料 (行情日:{eod_date or '-'} / 籌碼日:{chip_date or '-'})"

    return {
        "ok": True,
        "isRealtime": is_realtime,
        "quoteDate": tw_date if is_realtime else (eod_date or chip_date),
        "updatedAt": now_hms,
        "source": src_text,
        "byVol": top_list(price_pool, lambda x: x["volume"], True, lambda x: f"{x['volume']:,}張"),
        "byGain": top_list(active_price, lambda x: x["changePct"], True, lambda x: f"{x['volume']:,}張"),
        "byLoss": top_list(active_price, lambda x: x["changePct"], False, lambda x: f"{x['volume']:,}張"),
        # 技術面
        "byStrongBull": top_list([x for x in active_price if x["bullBodyPct"] > 0], lambda x: x["bullBodyPct"], True, lambda x: f"實體+{x['bullBodyPct']:.1f}%"),
        "byAmplitude": top_list(active_price, lambda x: x["ampPct"], True, lambda x: f"震幅{x['ampPct']:.1f}%"),
        "byLowerShadow": top_list([x for x in active_price if x["lowerShadowPct"] > 0.5], lambda x: x["lowerShadowPct"], True, lambda x: f"下影{x['lowerShadowPct']:.1f}%"),
        # 財務面
        "byYield": top_list([x for x in active_all if x["yield"] is not None and x["yield"] > 0], lambda x: x["yield"], True, lambda x: f"殖利{x['yield']:.2f}%"),
        "byLowPE": top_list([x for x in active_all if x["pe"] is not None and 0 < x["pe"] < 120], lambda x: x["pe"], False, lambda x: f"PE {x['pe']:.1f}x"),
        "byLowPB": top_list([x for x in active_all if x["pb"] is not None and x["pb"] > 0], lambda x: x["pb"], False, lambda x: f"PB {x['pb']:.2f}x"),
        # 籌碼面
        "byForeignBuy": top_list([x for x in items if x["foreign"] > 0], lambda x: x["foreign"], True, lambda x: f"外資+{x['foreign']:,}"),
        "byTrustBuy": top_list([x for x in items if x["trust"] > 0], lambda x: x["trust"], True, lambda x: f"投信+{x['trust']:,}"),
        "byInstTotalBuy": top_list([x for x in items if x["instTotal"] > 0], lambda x: x["instTotal"], True, lambda x: f"法人+{x['instTotal']:,}"),
        "byMarginInc": top_list([x for x in items if x["marginChange"] > 0], lambda x: x["marginChange"], True, lambda x: f"資+{x['marginChange']:,}"),
        "byShortRatio": top_list([x for x in items if x["shortRatio"] is not None], lambda x: x["shortRatio"], True, lambda x: f"券資{x['shortRatio']:.1f}%"),
    }


if __name__ == "__main__":
    main()
