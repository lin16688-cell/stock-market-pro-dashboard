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


def compute_tw_sector_and_movers(
    data_dir: Path,
    merged_quotes: dict[str, dict[str, Any]] | None = None,
    exclude_etf: bool = True,
) -> dict[str, Any]:
    """Compute real strong/weak sectors & Top 20 gainers/losers from live/official TWSE+TPEx market snapshot."""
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
            if exclude_etf and _is_etf_code(c, sec):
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
    for sec, grp in by_sec.items():
        if len(grp) < 3:
            continue
        avg_pct = sum(x["changePct"] for x in grp) / len(grp)
        up_cnt = sum(1 for x in grp if x["changePct"] > 0)
        dn_cnt = sum(1 for x in grp if x["changePct"] < 0)
        leaders_up = sorted(grp, key=lambda x: x["changePct"], reverse=True)[:3]
        leaders_dn = sorted(grp, key=lambda x: x["changePct"])[:3]
        sector_stats.append(
            {
                "sector": sec,
                "avgPct": round(avg_pct, 2),
                "count": len(grp),
                "upCount": up_cnt,
                "downCount": dn_cnt,
                "topLeaders": [f"{x['name']}({x['changePct']:+.1f}%)" for x in leaders_up],
                "weakLeaders": [f"{x['name']}({x['changePct']:+.1f}%)" for x in leaders_dn],
            }
        )

    strong_sectors = sorted(sector_stats, key=lambda x: x["avgPct"], reverse=True)[:6]
    weak_sectors = sorted(sector_stats, key=lambda x: x["avgPct"])[:6]
    top_gainers = sorted(records, key=lambda x: (x["changePct"], x["volume"]), reverse=True)[:20]
    top_losers = sorted(records, key=lambda x: (x["changePct"], -x["volume"]))[:20]

    return {
        "ok": True,
        "date": data_date or dt.datetime.now(TZ_TW).strftime("%Y/%m/%d"),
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
) -> dict[str, Any]:
    target_date = _parse_base_date(base_date_str)
    all_specs = GLOBAL_STOCK_SPECS + COMMODITY_SPECS + RISK_ASSET_SPECS + FX_SPECS
    results_by_code: dict[str, dict[str, Any]] = {}

    with concurrent.futures.ThreadPoolExecutor(max_workers=12) as pool:
        fut_map = {pool.submit(_fetch_yahoo_close_on_or_before, sp, target_date): sp["code"] for sp in all_specs}
        fut_spot = pool.submit(fetch_twse_institutional_summary, target_date)
        fut_tx = pool.submit(fetch_taifex_tx_institutional_oi, target_date)
        fut_movers = pool.submit(compute_tw_sector_and_movers, data_dir, merged_quotes, exclude_etf)

        for fut, code in fut_map.items():
            try:
                results_by_code[code] = fut.result()
            except Exception:
                results_by_code[code] = {"code": code, "ok": False}

        spot_inst = fut_spot.result()
        tx_inst = fut_tx.result()
        movers = fut_movers.result()

    trading_date = spot_inst.get("date") or tx_inst.get("date") or movers.get("date") or target_date.strftime("%Y/%m/%d")
    return {
        "ok": True,
        "queryDate": target_date.strftime("%Y/%m/%d"),
        "baseDate": trading_date,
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
    }
