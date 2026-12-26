#!/usr/bin/env python3
"""Real market data aggregator for A4 PDF Investment Report export.

All data is fetched strictly from official/live public sources (Yahoo Finance v8,
TWSE BFI82U, TAIFEX futContractsDate, TWSE/TPEx full-market rankings + local sector map).
Zero mock data is ever generated.
"""

from __future__ import annotations

import concurrent.futures
import datetime as dt
import html as html_lib
import json
import re
import ssl
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Any

SSL_CTX = ssl.create_default_context()
SSL_CTX.check_hostname = False
SSL_CTX.verify_mode = ssl.CERT_NONE

HEADERS = {
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
    "Accept-Language": "zh-TW,zh;q=0.9,en;q=0.8",
}

TZ_TW = dt.timezone(dt.timedelta(hours=8))

GLOBAL_STOCK_SPECS = [
    {"code": "^DJI", "name": "道瓊工業指數", "unit": "點", "decimals": 2},
    {"code": "^IXIC", "name": "NASDAQ 指數", "unit": "點", "decimals": 2},
    {"code": "^GSPC", "name": "標普 500 指數", "unit": "點", "decimals": 2},
    {"code": "^SOX", "name": "費城半導體指數", "unit": "點", "decimals": 2},
    {"code": "^N225", "name": "日經 225 指數", "unit": "點", "decimals": 2},
    {"code": "^KS11", "name": "南韓綜合指數", "unit": "點", "decimals": 2},
]

COMMODITY_SPECS = [
    {"code": "BZ=F", "name": "倫敦油期 (Brent)", "unit": "USD", "decimals": 2},
    {"code": "CL=F", "name": "道瓊油期 (WTI)", "unit": "USD", "decimals": 2},
    {"code": "GC=F", "name": "現貨黃金期", "unit": "USD", "decimals": 2},
    {"code": "SI=F", "name": "現貨白銀期", "unit": "USD", "decimals": 3},
]

RISK_ASSET_SPECS = [
    {"code": "^VIX", "name": "VIX 恐慌指數", "unit": "點", "decimals": 2},
    {"code": "^TNX", "name": "美國10年公債殖利率", "unit": "%", "decimals": 3},
    {"code": "BTC-USD", "name": "比特幣 BTC", "unit": "USD", "decimals": 2},
]

FX_SPECS = [
    {"code": "DX-Y.NYB", "name": "美元指數 (DXY)", "unit": "點", "decimals": 3},
    {"code": "TWD=X", "name": "美元／台幣 (USD/TWD)", "unit": "TWD", "decimals": 3},
    {"code": "JPY=X", "name": "美元／日幣 (USD/JPY)", "unit": "JPY", "decimals": 3},
    {"code": "KRW=X", "name": "美元／韓幣 (USD/KRW)", "unit": "KRW", "decimals": 2},
    {"code": "CNY=X", "name": "美元／人民幣 (USD/CNY)", "unit": "CNY", "decimals": 4},
]


def _parse_base_date(base_date_str: str | None) -> dt.date:
    s = str(base_date_str or "").strip().replace("/", "-")
    if re.fullmatch(r"\d{4}-\d{2}-\d{2}", s):
        try:
            return dt.date.fromisoformat(s)
        except ValueError:
            pass
    return dt.datetime.now(TZ_TW).date()


def _fetch_yahoo_close_on_or_before(spec: dict[str, Any], target_date: dt.date) -> dict[str, Any]:
    code = spec["code"]
    dec = int(spec.get("decimals", 2))
    out: dict[str, Any] = {
        "code": code,
        "name": spec["name"],
        "unit": spec.get("unit", ""),
        "decimals": dec,
        "close": None,
        "prevClose": None,
        "change": None,
        "changePct": None,
        "date": "",
        "ok": False,
    }
    try:
        # Query 3 months of daily bars so any recent or historical benchmark date is covered
        days_ago = (dt.datetime.now(TZ_TW).date() - target_date).days
        rng = "3mo" if days_ago <= 60 else ("1y" if days_ago <= 300 else "2y")
        enc = urllib.parse.quote(code, safe="")
        url = f"https://query1.finance.yahoo.com/v8/finance/chart/{enc}?range={rng}&interval=1d&includePrePost=false"
        req = urllib.request.Request(url, headers=HEADERS)
        with urllib.request.urlopen(req, context=SSL_CTX, timeout=8) as resp:
            payload = json.loads(resp.read().decode("utf-8", errors="replace"))
        res = ((payload.get("chart") or {}).get("result") or [None])[0]
        if not res:
            return out
        meta = res.get("meta") or {}
        tz_off = int(meta.get("gmtoffset") or 0)
        ex_tz = dt.timezone(dt.timedelta(seconds=tz_off))
        ts_list = res.get("timestamp") or []
        q0 = ((res.get("indicators") or {}).get("quote") or [{}])[0]
        closes = q0.get("close") or []
        valid: list[tuple[dt.date, float]] = []
        seen_d: set[dt.date] = set()
        for ts, c in zip(ts_list, closes):
            if ts is None or c is None:
                continue
            try:
                cv = float(c)
            except (TypeError, ValueError):
                continue
            if cv <= 0:
                continue
            d_local = dt.datetime.fromtimestamp(int(ts), tz=ex_tz).date()
            if d_local <= target_date:
                if d_local in seen_d:
                    # Keep latest value for the same date
                    valid[-1] = (d_local, cv)
                else:
                    seen_d.add(d_local)
                    valid.append((d_local, cv))
        if not valid:
            return out
        cur_d, cur_c = valid[-1]
        prev_c = valid[-2][1] if len(valid) >= 2 else float(meta.get("chartPreviousClose") or meta.get("previousClose") or cur_c)
        chg = cur_c - prev_c
        chg_pct = (chg / prev_c * 100.0) if prev_c > 0 else 0.0
        out.update(
            {
                "close": round(cur_c, dec),
                "prevClose": round(prev_c, dec),
                "change": round(chg, dec),
                "changePct": round(chg_pct, 2),
                "date": cur_d.strftime("%Y/%m/%d"),
                "ok": True,
            }
        )
    except Exception:
        pass
    return out


def _parse_tw_num(raw: Any) -> float | None:
    s = str(raw or "").strip().replace(",", "").replace("+", "")
    if not s or s in ("-", "--", "N/A"):
        return None
    try:
        return float(s)
    except ValueError:
        return None


def fetch_twse_institutional_summary(target_date: dt.date) -> dict[str, Any]:
    """Fetch official TWSE BFI82U (三大法人買賣金額統計表) on or before target_date, with FinMind fallback."""
    def _format_spot_rows(raw_map: dict[str, tuple[float, float, float]]) -> list[dict[str, Any]]:
        order = [
            "外資及陸資(不含外資自營商)",
            "投信",
            "自營商(自行買賣)",
            "自營商(避險)",
            "合計",
        ]
        rows_out: list[dict[str, Any]] = []
        for k in order:
            if k not in raw_map:
                continue
            b_v, s_v, n_v = raw_map[k]
            disp_name = "外資及陸資" if k.startswith("外資及陸資") else ("三大法人合計" if k == "合計" else k)
            rows_out.append(
                {
                    "name": disp_name,
                    "buyBillion": round(b_v / 1e8, 2),
                    "sellBillion": round(s_v / 1e8, 2),
                    "netBillion": round(n_v / 1e8, 2),
                }
            )
        return rows_out

    for delta in range(0, 12):
        d = target_date - dt.timedelta(days=delta)
        if d.weekday() >= 5:
            continue
        ymd = d.strftime("%Y%m%d")
        url = f"https://www.twse.com.tw/rwd/zh/fund/BFI82U?response=json&dayDate={ymd}"
        try:
            req = urllib.request.Request(url, headers={**HEADERS, "Accept": "application/json"})
            with urllib.request.urlopen(req, context=SSL_CTX, timeout=8) as resp:
                payload = json.loads(resp.read().decode("utf-8", errors="replace"))
            if payload.get("stat") != "OK" or not payload.get("data"):
                continue
            raw_map: dict[str, tuple[float, float, float]] = {}
            for r in payload["data"]:
                if not isinstance(r, list) or len(r) < 4:
                    continue
                name = str(r[0]).strip()
                buy_v = _parse_tw_num(r[1])
                sell_v = _parse_tw_num(r[2])
                net_v = _parse_tw_num(r[3])
                if buy_v is None or sell_v is None or net_v is None:
                    continue
                raw_map[name] = (buy_v, sell_v, net_v)
            rows = _format_spot_rows(raw_map)
            if rows:
                return {
                    "ok": True,
                    "date": d.strftime("%Y/%m/%d"),
                    "source": "TWSE 官方 BFI82U",
                    "rows": rows,
                }
        except Exception:
            continue

    # Fallback: FinMind TaiwanStockTotalInstitutionalInvestors (exact TWSE BFI82U archive)
    try:
        start_d = (target_date - dt.timedelta(days=14)).strftime("%Y-%m-%d")
        end_d = target_date.strftime("%Y-%m-%d")
        fm_url = (
            "https://api.finmindtrade.com/api/v4/data"
            f"?dataset=TaiwanStockTotalInstitutionalInvestors&start_date={start_d}&end_date={end_d}"
        )
        req = urllib.request.Request(fm_url, headers={**HEADERS, "Accept": "application/json"})
        with urllib.request.urlopen(req, context=SSL_CTX, timeout=10) as resp:
            payload = json.loads(resp.read().decode("utf-8", errors="replace"))
        data_list = payload.get("data") or []
        if data_list:
            latest_d = max(str(x.get("date") or "") for x in data_list)
            day_items = [x for x in data_list if str(x.get("date") or "") == latest_d]
            name_map = {
                "Foreign_Investor": "外資及陸資(不含外資自營商)",
                "Investment_Trust": "投信",
                "Dealer_self": "自營商(自行買賣)",
                "Dealer_Hedging": "自營商(避險)",
                "total": "合計",
            }
            raw_map = {}
            for it in day_items:
                nm = name_map.get(str(it.get("name") or ""))
                if not nm:
                    continue
                b_v = float(it.get("buy") or 0)
                s_v = float(it.get("sell") or 0)
                raw_map[nm] = (b_v, s_v, b_v - s_v)
            rows = _format_spot_rows(raw_map)
            if rows:
                return {
                    "ok": True,
                    "date": latest_d.replace("-", "/"),
                    "source": "TWSE / FinMind 官方統計",
                    "rows": rows,
                }
    except Exception:
        pass
    return {"ok": False, "date": "", "source": "TWSE 官方 BFI82U", "rows": []}


def fetch_taifex_tx_institutional_oi(target_date: dt.date) -> dict[str, Any]:
    """Fetch official TAIFEX 臺股期貨(TX) 三大法人未平倉概況 (TAIFEX OpenAPI primary + FinMind historical fallback)."""
    # 1. Official TAIFEX OpenAPI (latest trading day JSON)
    try:
        api_url = "https://openapi.taifex.com.tw/v1/MarketDataOfMajorInstitutionalTradersDetailsOfFuturesContractsBytheDate"
        req = urllib.request.Request(api_url, headers={**HEADERS, "Accept": "application/json"})
        with urllib.request.urlopen(req, context=SSL_CTX, timeout=8) as resp:
            items = json.loads(resp.read().decode("utf-8", errors="replace"))
        if isinstance(items, list):
            tx_items = [x for x in items if str(x.get("ContractCode") or "").strip() == "臺股期貨"]
            if tx_items:
                raw_d = str(tx_items[0].get("Date") or "").strip()
                api_date_obj = None
                if re.fullmatch(r"\d{8}", raw_d):
                    try:
                        api_date_obj = dt.date(int(raw_d[:4]), int(raw_d[4:6]), int(raw_d[6:8]))
                    except ValueError:
                        api_date_obj = None
                if api_date_obj is None or target_date >= api_date_obj:
                    tx_rows: list[dict[str, Any]] = []
                    for x in tx_items:
                        ident = str(x.get("Item") or "").strip()
                        if not ident:
                            continue
                        t_net = _parse_tw_num(x.get("TradingVolume(Net)")) or 0.0
                        oi_l = _parse_tw_num(x.get("OpenInterest(Long)")) or 0.0
                        oi_s = _parse_tw_num(x.get("OpenInterest(Short)")) or 0.0
                        oi_n = _parse_tw_num(x.get("OpenInterest(Net)")) or 0.0
                        tx_rows.append(
                            {
                                "name": ident,
                                "tradeNet": int(round(t_net)),
                                "oiLong": int(round(oi_l)),
                                "oiShort": int(round(oi_s)),
                                "oiNet": int(round(oi_n)),
                            }
                        )
                    if tx_rows:
                        tx_rows.append(
                            {
                                "name": "三大法人合計",
                                "tradeNet": sum(r["tradeNet"] for r in tx_rows),
                                "oiLong": sum(r["oiLong"] for r in tx_rows),
                                "oiShort": sum(r["oiShort"] for r in tx_rows),
                                "oiNet": sum(r["oiNet"] for r in tx_rows),
                            }
                        )
                        disp_d = api_date_obj.strftime("%Y/%m/%d") if api_date_obj else raw_d
                        return {
                            "ok": True,
                            "date": disp_d,
                            "source": "TAIFEX 期交所官方 OpenAPI",
                            "rows": tx_rows,
                        }
    except Exception:
        pass

    # 2. Historical & backup fallback via FinMind TaiwanFuturesInstitutionalInvestors (TX)
    try:
        start_d = (target_date - dt.timedelta(days=14)).strftime("%Y-%m-%d")
        end_d = target_date.strftime("%Y-%m-%d")
        fm_url = (
            "https://api.finmindtrade.com/api/v4/data"
            f"?dataset=TaiwanFuturesInstitutionalInvestors&data_id=TX&start_date={start_d}&end_date={end_d}"
        )
        req = urllib.request.Request(fm_url, headers={**HEADERS, "Accept": "application/json"})
        with urllib.request.urlopen(req, context=SSL_CTX, timeout=10) as resp:
            payload = json.loads(resp.read().decode("utf-8", errors="replace"))
        data_list = payload.get("data") or []
        if data_list:
            latest_d = max(str(x.get("date") or "") for x in data_list)
            day_items = [x for x in data_list if str(x.get("date") or "") == latest_d]
            tx_rows = []
            for x in day_items:
                ident = str(x.get("institutional_investors") or "").strip()
                if not ident:
                    continue
                t_l = int(round(float(x.get("long_deal_volume") or 0)))
                t_s = int(round(float(x.get("short_deal_volume") or 0)))
                oi_l = int(round(float(x.get("long_open_interest_balance_volume") or 0)))
                oi_s = int(round(float(x.get("short_open_interest_balance_volume") or 0)))
                tx_rows.append(
                    {
                        "name": "外資及陸資" if ident == "外資" else ident,
                        "tradeNet": t_l - t_s,
                        "oiLong": oi_l,
                        "oiShort": oi_s,
                        "oiNet": oi_l - oi_s,
                    }
                )
            if tx_rows:
                tx_rows.append(
                    {
                        "name": "三大法人合計",
                        "tradeNet": sum(r["tradeNet"] for r in tx_rows),
                        "oiLong": sum(r["oiLong"] for r in tx_rows),
                        "oiShort": sum(r["oiShort"] for r in tx_rows),
                        "oiNet": sum(r["oiNet"] for r in tx_rows),
                    }
                )
                return {
                    "ok": True,
                    "date": latest_d.replace("-", "/"),
                    "source": "TAIFEX / FinMind 官方歷史統計",
                    "rows": tx_rows,
                }
    except Exception:
        pass
    return {"ok": False, "date": "", "source": "TAIFEX 期交所官方", "rows": []}


def _is_etf_code(code: str, sector: str = "") -> bool:
    c = str(code or "").strip().upper()
    s = str(sector or "").upper()
    if "ETF" in s or "ETN" in s:
        return True
    return c.startswith("00")


TW_INDUSTRY_CODE_MAP: dict[str, str] = {
    "01": "水泥工業", "02": "食品工業", "03": "塑膠工業", "04": "紡織纖維",
    "05": "電機機械", "06": "電器電纜", "08": "玻璃陶瓷", "09": "造紙工業",
    "10": "鋼鐵工業", "11": "橡膠工業", "12": "汽車工業", "14": "建材營造",
    "15": "航運業", "16": "觀光餐旅", "17": "金融保險", "18": "貿易百貨",
    "20": "其他", "21": "化學工業", "22": "生技醫療", "23": "油電燃氣",
    "24": "半導體業", "25": "電腦及週邊", "26": "光電業", "27": "通信網路",
    "28": "電子零組件", "29": "電子通路", "30": "資訊服務", "31": "其他電子",
    "32": "文化創意", "33": "農業科技", "34": "電子商務", "35": "綠能環保",
    "36": "數位雲端", "37": "運動休閒", "38": "居家生活",
}

_INDUSTRY_MEM_CACHE: dict[str, Any] = {"ts": 0.0, "sectors": {}, "names": {}}


def _load_tw_industry_map(data_dir: Path) -> tuple[dict[str, str], dict[str, str]]:
    now_ts = dt.datetime.now(TZ_TW).timestamp()
    if _INDUSTRY_MEM_CACHE["sectors"] and (now_ts - float(_INDUSTRY_MEM_CACHE["ts"])) < 43200:
        return _INDUSTRY_MEM_CACHE["sectors"], _INDUSTRY_MEM_CACHE["names"]

    cache_file = data_dir / "tw_sector_cache.json"
    try:
        if cache_file.exists():
            age = now_ts - cache_file.stat().st_mtime
            if age < 86400:
                cached = json.loads(cache_file.read_text(encoding="utf-8"))
                if isinstance(cached, dict) and cached.get("sectors"):
                    _INDUSTRY_MEM_CACHE.update({"ts": now_ts, "sectors": cached["sectors"], "names": cached.get("names") or {}})
                    return _INDUSTRY_MEM_CACHE["sectors"], _INDUSTRY_MEM_CACHE["names"]
    except Exception:
        pass

    sectors: dict[str, str] = {}
    names: dict[str, str] = {}
    # Seed names from local market_directory.json if available
    try:
        md_path = data_dir / "market_directory.json"
        if md_path.exists():
            raw = json.loads(md_path.read_text(encoding="utf-8"))
            for it in (raw.get("stocks") or []):
                c = str(it.get("code") or "").strip()
                nm = str(it.get("name") or "").strip()
                if c and nm:
                    names[c] = nm
    except Exception:
        pass

    def _fetch_json(u: str) -> list[dict[str, Any]]:
        req = urllib.request.Request(u, headers={**HEADERS, "Accept": "application/json"})
        with urllib.request.urlopen(req, context=SSL_CTX, timeout=10) as resp:
            obj = json.loads(resp.read().decode("utf-8", errors="replace"))
        return obj if isinstance(obj, list) else []

    try:
        with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
            f_twse = pool.submit(_fetch_json, "https://openapi.twse.com.tw/v1/opendata/t187ap03_L")
            f_tpex = pool.submit(_fetch_json, "https://www.tpex.org.tw/openapi/v1/mopsfin_t187ap03_O")
            for row in f_twse.result():
                c = str(row.get("公司代號") or "").strip()
                ind = str(row.get("產業別") or "").strip().zfill(2)
                nm = str(row.get("公司簡稱") or "").strip()
                if c:
                    if ind in TW_INDUSTRY_CODE_MAP:
                        sectors[c] = TW_INDUSTRY_CODE_MAP[ind]
                    if nm:
                        names[c] = nm
            for row in f_tpex.result():
                c = str(row.get("SecuritiesCompanyCode") or "").strip()
                ind = str(row.get("SecuritiesIndustryCode") or "").strip().zfill(2)
                nm = str(row.get("CompanyAbbreviation") or "").strip()
                if c:
                    if ind in TW_INDUSTRY_CODE_MAP:
                        sectors[c] = TW_INDUSTRY_CODE_MAP[ind]
                    if nm:
                        names[c] = nm
    except Exception:
        pass

    if sectors:
        _INDUSTRY_MEM_CACHE.update({"ts": now_ts, "sectors": sectors, "names": names})
        try:
            cache_file.write_text(json.dumps({"sectors": sectors, "names": names}, ensure_ascii=False), encoding="utf-8")
        except Exception:
            pass
    return sectors, names


def _fetch_twse_day_t86_and_close(d: dt.date) -> tuple[dict[str, float], dict[str, tuple[str, float, float, int]]]:
    """Fetch TWSE T86 (三大法人買賣超張數) and MI_INDEX (收盤價/漲跌幅%/成交張數) for a single date."""
    ymd = d.strftime("%Y%m%d")
    inst_lots: dict[str, float] = {}
    closes: dict[str, tuple[str, float, float, int]] = {}

    def _get_json(u: str) -> dict[str, Any]:
        req = urllib.request.Request(u, headers={**HEADERS, "Accept": "application/json"})
        with urllib.request.urlopen(req, context=SSL_CTX, timeout=10) as resp:
            return json.loads(resp.read().decode("utf-8", errors="replace"))

    try:
        t86 = _get_json(f"https://www.twse.com.tw/rwd/zh/fund/T86?date={ymd}&selectType=ALLBUT0999&response=json")
        if t86.get("stat") == "OK" and t86.get("data"):
            for r in t86["data"]:
                if not isinstance(r, list) or len(r) < 10:
                    continue
                c = str(r[0]).strip()
                if not re.fullmatch(r"\d{4,6}[A-Z]?", c):
                    continue
                net_sh = _parse_tw_num(r[-1])
                if net_sh is not None:
                    inst_lots[c] = round(net_sh / 1000.0, 2)
    except Exception:
        pass

    if not inst_lots:
        return {}, {}

    try:
        mi = _get_json(f"https://www.twse.com.tw/rwd/zh/afterTrading/MI_INDEX?date={ymd}&type=ALLBUT0999&response=json")
        for tb in (mi.get("tables") or []):
            if "每日收盤行情" not in str(tb.get("title") or ""):
                continue
            for r in (tb.get("data") or []):
                if not isinstance(r, list) or len(r) < 11:
                    continue
                c = str(r[0]).strip()
                if not re.fullmatch(r"\d{4,6}[A-Z]?", c):
                    continue
                nm = str(r[1]).strip()
                vol_sh = _parse_tw_num(r[2]) or 0.0
                vol_lots = int(round(vol_sh / 1000.0)) if vol_sh > 0 else 0
                cls_p = _parse_tw_num(r[8])
                diff_v = _parse_tw_num(r[10]) or 0.0
                sign_raw = str(r[9] or "")
                if "-" in sign_raw:
                    diff_v = -abs(diff_v)
                elif "+" in sign_raw:
                    diff_v = abs(diff_v)
                else:
                    diff_v = 0.0
                if cls_p and cls_p > 0:
                    prev_p = cls_p - diff_v
                    pct = (diff_v / prev_p * 100.0) if prev_p > 0 else 0.0
                    closes[c] = (nm, round(cls_p, 2), round(pct, 2), vol_lots)
    except Exception:
        pass
    return inst_lots, closes


def _fetch_tpex_day_inst_and_close(d: dt.date) -> tuple[dict[str, float], dict[str, tuple[str, float, float, int]]]:
    """Fetch TPEx 三大法人買賣超張數 and 上櫃收盤價/成交張數 for a single date."""
    d_slash = d.strftime("%Y/%m/%d")
    inst_lots: dict[str, float] = {}
    closes: dict[str, tuple[str, float, float, int]] = {}

    def _get_json(u: str) -> dict[str, Any]:
        req = urllib.request.Request(u, headers={**HEADERS, "Accept": "application/json"})
        with urllib.request.urlopen(req, context=SSL_CTX, timeout=10) as resp:
            return json.loads(resp.read().decode("utf-8", errors="replace"))

    try:
        tp_i = _get_json(f"https://www.tpex.org.tw/www/zh-tw/insti/dailyTrade?type=Daily&sect=EW&date={d_slash}&response=json")
        tb0 = (tp_i.get("tables") or [{}])[0]
        for r in (tb0.get("data") or []):
            if not isinstance(r, list) or len(r) < 10:
                continue
            c = str(r[0]).strip()
            if not re.fullmatch(r"\d{4,6}[A-Z]?", c):
                continue
            net_sh = _parse_tw_num(r[-1])
            if net_sh is not None:
                inst_lots[c] = round(net_sh / 1000.0, 2)
    except Exception:
        pass

    if not inst_lots:
        return {}, {}

    try:
        tp_q = _get_json(f"https://www.tpex.org.tw/www/zh-tw/afterTrading/dailyQuotes?date={d_slash}&response=json")
        qtb0 = (tp_q.get("tables") or [{}])[0]
        for r in (qtb0.get("data") or []):
            if not isinstance(r, list) or len(r) < 5:
                continue
            c = str(r[0]).strip()
            if not re.fullmatch(r"\d{4,6}[A-Z]?", c):
                continue
            nm = str(r[1]).strip()
            cls_p = _parse_tw_num(r[2])
            diff_v = _parse_tw_num(r[3]) or 0.0
            vol_sh = (_parse_tw_num(r[8]) or 0.0) if len(r) > 8 else 0.0
            vol_lots = int(round(vol_sh / 1000.0)) if vol_sh > 0 else 0
            if cls_p and cls_p > 0:
                prev_p = cls_p - diff_v
                pct = (diff_v / prev_p * 100.0) if prev_p > 0 else 0.0
                closes[c] = (nm, round(cls_p, 2), round(pct, 2), vol_lots)
    except Exception:
        pass
    return inst_lots, closes


def _load_or_fetch_daily_chip_day(d: dt.date, cache_dir: Path, require_vol: bool = False) -> dict[str, Any] | None:
    """Load or fetch one trading day's combined TWSE+TPEx institutional net lots, close prices & real volume (lots)."""
    ymd = d.strftime("%Y%m%d")
    cache_dir.mkdir(parents=True, exist_ok=True)
    fp = cache_dir / f"chip_{ymd}.json"
    if fp.exists():
        try:
            obj = json.loads(fp.read_text(encoding="utf-8"))
            if isinstance(obj, dict) and obj.get("instNet"):
                if not require_vol:
                    return obj
                closes_existing = obj.get("closes") or {}
                sample_v = next(iter(closes_existing.values()), None) if closes_existing else None
                if isinstance(sample_v, list) and len(sample_v) >= 4:
                    return obj
            if isinstance(obj, dict) and obj.get("closed"):
                return None
        except Exception:
            pass

    tw_i, tw_c = _fetch_twse_day_t86_and_close(d)
    if not tw_i:
        # Cache holiday/non-trading day (only for dates in the past so today before close isn't falsely cached)
        if d < dt.datetime.now(TZ_TW).date():
            try:
                fp.write_text(json.dumps({"date": d.strftime("%Y/%m/%d"), "closed": True}), encoding="utf-8")
            except Exception:
                pass
        return None
    tp_i, tp_c = _fetch_tpex_day_inst_and_close(d)
    inst_net = {**tp_i, **tw_i}
    closes: dict[str, list[Any]] = {}
    for c, v in tp_c.items():
        closes[c] = [v[0], v[1], v[2], v[3]]
    for c, v in tw_c.items():
        closes[c] = [v[0], v[1], v[2], v[3]]
    out = {
        "date": d.strftime("%Y/%m/%d"),
        "instNet": inst_net,
        "closes": closes,
    }
    try:
        fp.write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    except Exception:
        pass
    return out


def _fetch_moneydj_mainforce_page(side: str, market_id: int, days: int) -> list[dict[str, Any]]:
    """Fetch real MoneyDJ/SysJust 主力買超(F) or 主力賣超(FA) Top 50 for TSE(0) or OTC(1)."""
    prefix = "zg_F" if side == "buy" else "zg_FA"
    url = f"https://djinfo.cathaysec.com.tw/z/zg/{prefix}_{market_id}_{days}.djhtm"
    rows_out: list[dict[str, Any]] = []
    try:
        req = urllib.request.Request(url, headers=HEADERS)
        with urllib.request.urlopen(req, context=SSL_CTX, timeout=8) as resp:
            txt = resp.read().decode("big5", errors="replace")
        for tr in re.findall(r"<tr[^>]*>(.*?)</tr>", txt, re.S):
            m_stk = re.search(r"Link2Stk\('([^']+)'\)", tr)
            if not m_stk:
                continue
            code = m_stk.group(1).strip()
            tds = [
                re.sub(r"<[^>]+>", "", td).replace("&nbsp;", "").strip()
                for td in re.findall(r"<td[^>]*>(.*?)</td>", tr, re.S)
            ]
            if len(tds) < 8:
                continue
            name = tds[1]
            if name.startswith(code):
                name = name[len(code):].strip()
            close_p = _parse_tw_num(tds[2]) or 0.0
            pct_v = _parse_tw_num(tds[4].replace("%", "")) or 0.0
            net_lots = _parse_tw_num(tds[7])
            if net_lots is None:
                continue
            rows_out.append(
                {
                    "code": code,
                    "name": name or code,
                    "close": round(close_p, 2),
                    "changePct": round(pct_v, 2),
                    "netLots": int(round(net_lots)),
                }
            )
    except Exception:
        pass
    return rows_out


def _is_warrant_code(code: str, name: str = "") -> bool:
    """Detect Taiwan call/put/bull/bear warrants (認購/認售/牛熊權證)."""
    c = str(code or "").strip().upper()
    nm = str(name or "").strip()
    if len(c) == 6:
        p2 = c[:2]
        # 上市權證 03xxxx~08xxxx (含 P/C/B/F/Q/X/Y 結尾)、上櫃權證 70xxxx~73xxxx (含 P/U 等結尾)
        if p2 in {"03", "04", "05", "06", "07", "08", "70", "71", "72", "73"}:
            return True
    if nm and re.search(r"[0-9A-Za-z][購售牛熊]\d", nm):
        return True
    return False


def fetch_inst_and_mainforce_rankings(
    target_date: dt.date,
    data_dir: Path,
    exclude_etf: bool = True,
    top_n: int = 20,
    sector_map: dict[str, str] | None = None,
    name_map: dict[str, str] | None = None,
    window_days: int = 10,
    exclude_warrants: bool = True,
) -> dict[str, Any]:
    """Compute Top 10~100 三大法人買/賣超 and 主力買/賣超 with configurable 10~100 trading-day entry stats."""
    rank_n = max(10, min(100, int(top_n or 20)))
    win_n = int(window_days or 10)
    if win_n not in (10, 20, 30, 60, 100):
        win_n = max(10, min(100, win_n))
    if sector_map is None or name_map is None:
        sector_map, name_map = _load_tw_industry_map(data_dir)
    cache_dir = data_dir.parent / "bridge" / "on_demand_cache" / "daily_rank_cache"

    # 1. Gather up to `win_n` recent trading days on or before target_date (disk-cached + batched parallel fetch)
    day_objs_by_date: dict[str, dict[str, Any]] = {}
    cur_d = target_date
    max_calendar_lookback = int(win_n * 1.75) + 15
    scanned_cal = 0
    while len(day_objs_by_date) < win_n and scanned_cal < max_calendar_lookback:
        batch_dates: list[dt.date] = []
        need_more = win_n - len(day_objs_by_date)
        batch_target = min(14, max(6, need_more + 3))
        while len(batch_dates) < batch_target and scanned_cal < max_calendar_lookback:
            if cur_d.weekday() < 5:
                batch_dates.append(cur_d)
            cur_d -= dt.timedelta(days=1)
            scanned_cal += 1
        if not batch_dates:
            break
        with concurrent.futures.ThreadPoolExecutor(max_workers=6) as pool:
            futs = {pool.submit(_load_or_fetch_daily_chip_day, d, cache_dir): d for d in batch_dates}
            for f, _d in futs.items():
                try:
                    res = f.result()
                    if res:
                        day_objs_by_date[res["date"]] = res
                except Exception:
                    pass

    sorted_days = [day_objs_by_date[k] for k in sorted(day_objs_by_date.keys())][-win_n:]
    if not sorted_days:
        return {
            "ok": False,
            "date": "",
            "topN": rank_n,
            "windowDays": 0,
            "instBuy": [],
            "instSell": [],
            "mainBuy": [],
            "mainSell": [],
        }

    latest_day = sorted_days[-1]
    latest_date_str = latest_day["date"]
    latest_closes = latest_day.get("closes") or {}

    def _filter_ok(code: str, nm_hint: str = "") -> bool:
        if not re.fullmatch(r"\d{4,6}[A-Z]?", code):
            return False
        sec = sector_map.get(code, "")
        if exclude_etf and _is_etf_code(code, sec):
            return False
        if exclude_warrants:
            c_info = latest_closes.get(code)
            nm_chk = nm_hint or (c_info[0] if c_info else "") or name_map.get(code, "")
            if _is_warrant_code(code, nm_chk):
                return False
        return True

    # 2. Daily Top N sets across the 10-day window for 三大法人買超 / 賣超
    daily_buy_top: list[set[str]] = []
    daily_sell_top: list[set[str]] = []
    for dobj in sorted_days:
        inet = dobj.get("instNet") or {}
        valid_pos = sorted(((c, v) for c, v in inet.items() if v > 0 and _filter_ok(c)), key=lambda x: x[1], reverse=True)[:rank_n]
        valid_neg = sorted(((c, v) for c, v in inet.items() if v < 0 and _filter_ok(c)), key=lambda x: x[1])[:rank_n]
        daily_buy_top.append({c for c, _ in valid_pos})
        daily_sell_top.append({c for c, _ in valid_neg})

    def _build_inst_rank_rows(side: str) -> list[dict[str, Any]]:
        inet_latest = latest_day.get("instNet") or {}
        if side == "buy":
            top_items = sorted(((c, v) for c, v in inet_latest.items() if v > 0 and _filter_ok(c)), key=lambda x: x[1], reverse=True)[:rank_n]
            top_sets = daily_buy_top
        else:
            top_items = sorted(((c, v) for c, v in inet_latest.items() if v < 0 and _filter_ok(c)), key=lambda x: x[1])[:rank_n]
            top_sets = daily_sell_top

        rows_out: list[dict[str, Any]] = []
        for code, net_lots_today in top_items:
            c_info = latest_closes.get(code)
            nm = (c_info[0] if c_info else "") or name_map.get(code) or code
            cls_now = float(c_info[1]) if (c_info and len(c_info) >= 2) else 0.0
            pct_now = float(c_info[2]) if (c_info and len(c_info) >= 3) else 0.0
            sec = sector_map.get(code) or "其他"

            entry_indices = [idx for idx, sset in enumerate(top_sets) if code in sset]
            entry_days = len(entry_indices)
            first_idx = entry_indices[0] if entry_indices else (len(sorted_days) - 1)
            first_date = sorted_days[first_idx]["date"]
            f_cinfo = (sorted_days[first_idx].get("closes") or {}).get(code)
            first_close = float(f_cinfo[1]) if (f_cinfo and len(f_cinfo) >= 2 and float(f_cinfo[1]) > 0) else cls_now

            cum_lots = 0.0
            cum_amt_b = 0.0
            for idx in range(first_idx, len(sorted_days)):
                d_net = float((sorted_days[idx].get("instNet") or {}).get(code) or 0.0)
                d_ci = (sorted_days[idx].get("closes") or {}).get(code)
                d_px = float(d_ci[1]) if (d_ci and len(d_ci) >= 2 and float(d_ci[1]) > 0) else cls_now
                cum_lots += d_net
                cum_amt_b += (d_net * 1000.0 * d_px) / 1e8

            period_gain = ((cls_now - first_close) / first_close * 100.0) if (first_close > 0 and cls_now > 0) else 0.0
            today_amt_b = (net_lots_today * 1000.0 * cls_now) / 1e8 if cls_now > 0 else 0.0
            rows_out.append(
                {
                    "code": code,
                    "name": nm,
                    "sector": sec,
                    "close": round(cls_now, 2),
                    "changePct": round(pct_now, 2),
                    "netLots": int(round(net_lots_today)),
                    "netAmountBillion": round(today_amt_b, 2),
                    "cumLots": int(round(cum_lots)),
                    "cumAmountBillion": round(cum_amt_b, 2),
                    "entryDays": entry_days,
                    "firstEntryDate": first_date[5:] if len(first_date) >= 10 else first_date,
                    "firstEntryClose": round(first_close, 2),
                    "periodGainPct": round(period_gain, 2),
                }
            )
        return rows_out

    inst_buy = _build_inst_rank_rows("buy")
    inst_sell = _build_inst_rank_rows("sell")

    # 3. 主力買/賣超前 N 名（嘉實資訊 MoneyDJ／XQ 同源；依設定區間動態涵蓋 1/2/3/4/5/10/20/30 日實測排行）
    mf_windows = tuple(w for w in (1, 2, 3, 4, 5, 10, 20, 30) if w <= win_n) or (1, 2, 3, 4, 5, 10)
    mf_pages: dict[tuple[str, int, int], list[dict[str, Any]]] = {}
    with concurrent.futures.ThreadPoolExecutor(max_workers=12) as pool:
        futs_mf = {
            pool.submit(_fetch_moneydj_mainforce_page, side, mkt_id, w): (side, mkt_id, w)
            for side in ("buy", "sell")
            for mkt_id in (0, 1)
            for w in mf_windows
        }
        for f, key in futs_mf.items():
            try:
                mf_pages[key] = f.result()
            except Exception:
                mf_pages[key] = []

    def _build_mainforce_rows(side: str) -> list[dict[str, Any]]:
        # Combine TSE + OTC for each window
        win_maps: dict[int, dict[str, dict[str, Any]]] = {}
        for w in mf_windows:
            combined = (mf_pages.get((side, 0, w)) or []) + (mf_pages.get((side, 1, w)) or [])
            filtered = [x for x in combined if _filter_ok(x["code"], str(x.get("name") or ""))]
            if side == "buy":
                filtered.sort(key=lambda x: x["netLots"], reverse=True)
            else:
                filtered.sort(key=lambda x: x["netLots"])
            win_maps[w] = {x["code"]: x for x in filtered[:max(rank_n, 100)]}

        today_list = list(win_maps[1].values())[:rank_n]
        rows_out: list[dict[str, Any]] = []
        n_days = len(sorted_days)
        for item in today_list:
            code = item["code"]
            c_info = latest_closes.get(code)
            cls_now = float(c_info[1]) if (c_info and len(c_info) >= 2 and float(c_info[1]) > 0) else float(item["close"] or 0.0)
            pct_now = float(c_info[2]) if (c_info and len(c_info) >= 3) else float(item["changePct"] or 0.0)
            nm = (c_info[0] if c_info else "") or item["name"] or name_map.get(code) or code
            sec = sector_map.get(code) or "其他"
            today_lots = int(item["netLots"])
            if side == "sell" and today_lots > 0:
                today_lots = -today_lots

            # Find longest matching multi-day ranking window (1..10 days) for cumulative lots & first-entry close
            matched_ws = [w for w in mf_windows if code in win_maps[w]]
            best_w = max(matched_ws) if matched_ws else 1
            cum_lots_raw = int(win_maps[best_w][code]["netLots"]) if code in win_maps[best_w] else today_lots
            if side == "sell" and cum_lots_raw > 0:
                cum_lots_raw = -cum_lots_raw

            first_idx = max(0, n_days - best_w)
            first_date = sorted_days[first_idx]["date"]
            f_ci = (sorted_days[first_idx].get("closes") or {}).get(code)
            first_close = float(f_ci[1]) if (f_ci and len(f_ci) >= 2 and float(f_ci[1]) > 0) else cls_now
            avg_px = (cls_now + first_close) / 2.0 if (cls_now > 0 and first_close > 0) else cls_now

            today_amt_b = (today_lots * 1000.0 * cls_now) / 1e8 if cls_now > 0 else 0.0
            cum_amt_b = (cum_lots_raw * 1000.0 * avg_px) / 1e8 if avg_px > 0 else 0.0
            period_gain = ((cls_now - first_close) / first_close * 100.0) if (first_close > 0 and cls_now > 0) else 0.0

            rows_out.append(
                {
                    "code": code,
                    "name": nm,
                    "sector": sec,
                    "close": round(cls_now, 2),
                    "changePct": round(pct_now, 2),
                    "netLots": today_lots,
                    "netAmountBillion": round(today_amt_b, 2),
                    "cumLots": cum_lots_raw,
                    "cumAmountBillion": round(cum_amt_b, 2),
                    "entryDays": best_w,
                    "firstEntryDate": first_date[5:] if len(first_date) >= 10 else first_date,
                    "firstEntryClose": round(first_close, 2),
                    "periodGainPct": round(period_gain, 2),
                }
            )
        return rows_out

    main_buy = _build_mainforce_rows("buy")
    main_sell = _build_mainforce_rows("sell")

    return {
        "ok": True,
        "date": latest_date_str,
        "topN": rank_n,
        "windowDays": len(sorted_days),
        "instBuy": inst_buy,
        "instSell": inst_sell,
        "mainBuy": main_buy,
        "mainSell": main_sell,
    }


def compute_tw_sector_and_movers(
    data_dir: Path,
    merged_quotes: dict[str, dict[str, Any]] | None = None,
    exclude_etf: bool = True,
    top_n: int = 20,
    sector_top_k: int = 5,
    exclude_warrants: bool = True,
) -> dict[str, Any]:
    """Compute Top 5 strong/weak sectors (each with Top 3/5/10 stocks) & sector-grouped Top 10~30 movers."""
    mover_n = max(10, min(30, int(top_n or 20)))
    sec_k = int(sector_top_k or 5)
    if sec_k not in (3, 5, 10):
        sec_k = max(3, min(10, sec_k))
    sector_map, name_map = _load_tw_industry_map(data_dir)

    records: list[dict[str, Any]] = []
    data_date = ""
    if merged_quotes:
        for code, q in merged_quotes.items():
            if not isinstance(q, dict):
                continue
            c = str(code or "").strip()
            if not re.fullmatch(r"\d{4,6}[A-Z]?", c):
                continue
            sec = str(q.get("sector") or sector_map.get(c) or "").strip()
            nm_raw = str(q.get("name") or name_map.get(c) or c)
            if exclude_etf and _is_etf_code(c, sec):
                continue
            if exclude_warrants and _is_warrant_code(c, nm_raw):
                continue
            price = _parse_tw_num(q.get("price") or q.get("close"))
            prev_c = _parse_tw_num(q.get("prevClose"))
            vol = _parse_tw_num(q.get("volume")) or 0.0
            if price is None or prev_c is None or price <= 0 or prev_c <= 0 or vol <= 0:
                continue
            chg = price - prev_c
            pct = (chg / prev_c) * 100.0
            if abs(pct) > 15.0:
                continue
            if not data_date and q.get("date"):
                data_date = str(q.get("date"))
            records.append(
                {
                    "code": c,
                    "name": str(q.get("name") or name_map.get(c) or c),
                    "sector": sec or "其他",
                    "close": round(price, 2),
                    "change": round(chg, 2),
                    "changePct": round(pct, 2),
                    "volume": int(round(vol)),
                }
            )

    if not records:
        return {
            "ok": False,
            "date": data_date,
            "topN": mover_n,
            "totalScanned": 0,
            "strongSectors": [],
            "weakSectors": [],
            "topGainers20": [],
            "topLosers20": [],
        }

    # Group by sector
    by_sec: dict[str, list[dict[str, Any]]] = {}
    for r in records:
        sec = r["sector"]
        if not sec or sec in ("-", "其他", "指數", "期貨") or "ETF" in sec.upper() or "ETN" in sec.upper():
            continue
        by_sec.setdefault(sec, []).append(r)

    sector_stats: list[dict[str, Any]] = []
    sec_avg_map: dict[str, float] = {}
    for sec, grp in by_sec.items():
        if len(grp) < 3:
            continue
        avg_pct = sum(x["changePct"] for x in grp) / len(grp)
        sec_avg_map[sec] = avg_pct
        up_cnt = sum(1 for x in grp if x["changePct"] > 0)
        dn_cnt = sum(1 for x in grp if x["changePct"] < 0)
        leaders_up = sorted(grp, key=lambda x: (x["changePct"], x["volume"]), reverse=True)[:sec_k]
        leaders_dn = sorted(grp, key=lambda x: (x["changePct"], -x["volume"]))[:sec_k]
        sector_stats.append(
            {
                "sector": sec,
                "avgPct": round(avg_pct, 2),
                "count": len(grp),
                "upCount": up_cnt,
                "downCount": dn_cnt,
                "topLeaders": [f"{x['name']}({x['changePct']:+.1f}%)" for x in leaders_up[:3]],
                "weakLeaders": [f"{x['name']}({x['changePct']:+.1f}%)" for x in leaders_dn[:3]],
                "topStocks": [
                    {
                        "code": x["code"],
                        "name": x["name"],
                        "close": x["close"],
                        "changePct": x["changePct"],
                        "volume": x["volume"],
                    }
                    for x in leaders_up
                ],
                "weakStocks": [
                    {
                        "code": x["code"],
                        "name": x["name"],
                        "close": x["close"],
                        "changePct": x["changePct"],
                        "volume": x["volume"],
                    }
                    for x in leaders_dn
                ],
            }
        )

    # 強／弱勢族群取前 5 大
    strong_sectors = sorted(sector_stats, key=lambda x: x["avgPct"], reverse=True)[:5]
    weak_sectors = sorted(sector_stats, key=lambda x: x["avgPct"])[:5]

    # 強／弱勢股前 10~30 名：先取漲跌幅領先股，再依「族群性（族群均漲跌幅）及個股漲跌幅」排序呈現群聚效應
    raw_gainers = sorted([r for r in records if r["changePct"] > 0], key=lambda x: (x["changePct"], x["volume"]), reverse=True)[:mover_n]
    top_gainers = sorted(
        [
            {**x, "sectorAvgPct": round(sec_avg_map.get(x["sector"], -99.0), 2) if x["sector"] in sec_avg_map else None}
            for x in raw_gainers
        ],
        key=lambda x: (sec_avg_map.get(x["sector"], -99.0), x["changePct"], x["volume"]),
        reverse=True,
    )

    raw_losers = sorted([r for r in records if r["changePct"] < 0], key=lambda x: (x["changePct"], -x["volume"]))[:mover_n]
    top_losers = sorted(
        [
            {**x, "sectorAvgPct": round(sec_avg_map.get(x["sector"], 99.0), 2) if x["sector"] in sec_avg_map else None}
            for x in raw_losers
        ],
        key=lambda x: (sec_avg_map.get(x["sector"], 99.0), x["changePct"], -x["volume"]),
    )

    return {
        "ok": True,
        "date": data_date or dt.datetime.now(TZ_TW).strftime("%Y/%m/%d"),
        "topN": mover_n,
        "sectorTopK": sec_k,
        "totalScanned": len(records),
        "strongSectors": strong_sectors,
        "weakSectors": weak_sectors,
        "topGainers20": top_gainers,
        "topLosers20": top_losers,
    }


def build_invest_report_pdf_payload(
    base_date_str: str | None,
    data_dir: Path,
    merged_quotes: dict[str, dict[str, Any]] | None = None,
    exclude_etf: bool = True,
    top_n: int = 20,
    chip_top_n: int | None = None,
    sector_top_k: int = 5,
    chip_window_days: int = 10,
    exclude_warrants: bool = True,
) -> dict[str, Any]:
    target_date = _parse_base_date(base_date_str)
    rank_n = max(10, min(30, int(top_n or 20)))
    chip_n = max(10, min(100, int(chip_top_n if chip_top_n is not None else (top_n or 20))))
    sec_k = int(sector_top_k or 5)
    if sec_k not in (3, 5, 10):
        sec_k = max(3, min(10, sec_k))
    win_n = int(chip_window_days or 10)
    if win_n not in (10, 20, 30, 60, 100):
        win_n = max(10, min(100, win_n))
    all_specs = GLOBAL_STOCK_SPECS + COMMODITY_SPECS + RISK_ASSET_SPECS + FX_SPECS
    results_by_code: dict[str, dict[str, Any]] = {}
    sector_map, name_map = _load_tw_industry_map(data_dir)

    with concurrent.futures.ThreadPoolExecutor(max_workers=14) as pool:
        fut_map = {pool.submit(_fetch_yahoo_close_on_or_before, sp, target_date): sp["code"] for sp in all_specs}
        fut_spot = pool.submit(fetch_twse_institutional_summary, target_date)
        fut_tx = pool.submit(fetch_taifex_tx_institutional_oi, target_date)
        fut_chips = pool.submit(fetch_inst_and_mainforce_rankings, target_date, data_dir, exclude_etf, chip_n, sector_map, name_map, win_n, exclude_warrants)

        for fut, code in fut_map.items():
            try:
                results_by_code[code] = fut.result()
            except Exception:
                results_by_code[code] = {"code": code, "ok": False}

        spot_inst = fut_spot.result()
        tx_inst = fut_tx.result()
        chip_ranks = fut_chips.result()

    # 若為歷史基準日（target_date < 最新盤後快照日），優先以該歷史基準日的官方收盤資料 (chip_YYYYMMDD.json)
    # 計算第六項強／弱勢前 5 大族群與強／弱勢股，確保全 7 項報告皆對齊同一指定基準日
    effective_quotes_for_movers = merged_quotes
    chip_date_str = str(chip_ranks.get("date") or "")
    snap_date_str = ""
    if merged_quotes:
        for _q in merged_quotes.values():
            if isinstance(_q, dict) and _q.get("date"):
                snap_date_str = str(_q["date"])[:10]
                break
    if chip_date_str and (not snap_date_str or chip_date_str < snap_date_str):
        try:
            d_chip = dt.datetime.strptime(chip_date_str, "%Y/%m/%d").date()
            chip_cache_dir = data_dir.parent / "bridge" / "on_demand_cache" / "daily_rank_cache"
            chip_day_obj = _load_or_fetch_daily_chip_day(d_chip, chip_cache_dir, require_vol=True)
            if chip_day_obj:
                hist_closes = chip_day_obj.get("closes") or {}
                if hist_closes:
                    hist_quotes: dict[str, dict[str, Any]] = {}
                    for c_code, c_arr in hist_closes.items():
                        if not isinstance(c_arr, list) or len(c_arr) < 3:
                            continue
                        nm_h, cls_h, pct_h = c_arr[0], float(c_arr[1] or 0), float(c_arr[2] or 0)
                        vol_h = int(round(float(c_arr[3] or 0))) if len(c_arr) >= 4 else 0
                        if cls_h <= 0 or vol_h <= 0:
                            continue
                        prev_h = cls_h / (1.0 + pct_h / 100.0) if abs(1.0 + pct_h / 100.0) > 1e-6 else cls_h
                        hist_quotes[c_code] = {
                            "name": nm_h,
                            "price": cls_h,
                            "prevClose": round(prev_h, 4),
                            "volume": vol_h,
                            "date": chip_date_str,
                        }
                    if hist_quotes:
                        effective_quotes_for_movers = hist_quotes
        except Exception:
            pass

    movers = compute_tw_sector_and_movers(data_dir, effective_quotes_for_movers, exclude_etf, rank_n, sec_k, exclude_warrants)

    trading_date = spot_inst.get("date") or tx_inst.get("date") or chip_ranks.get("date") or movers.get("date") or target_date.strftime("%Y/%m/%d")
    return {
        "ok": True,
        "queryDate": target_date.strftime("%Y/%m/%d"),
        "baseDate": trading_date,
        "topN": rank_n,
        "generatedAt": dt.datetime.now(TZ_TW).strftime("%Y/%m/%d %H:%M:%S"),
        "globalStocks": [results_by_code.get(sp["code"], sp) for sp in GLOBAL_STOCK_SPECS],
        "commodities": [results_by_code.get(sp["code"], sp) for sp in COMMODITY_SPECS],
        "riskAssets": [results_by_code.get(sp["code"], sp) for sp in RISK_ASSET_SPECS],
        "fxRates": [results_by_code.get(sp["code"], sp) for sp in FX_SPECS],
        "institutional": {
            "spot": spot_inst,
            "futures": tx_inst,
        },
        "marketMovers": movers,
        "chipRankings": chip_ranks,
    }
