#!/usr/bin/env python3
"""Local Windows XQ Direct DDE + TWSE MIS real-time bridge server.

Reads live quotes directly from XQ 全球贏家 via Windows DDEML (`XQLite|Quote` / `XQ|Quote`)
without needing Excel, and optionally falls back to TWSE MIS official real-time quotes
when XQ DDE is not running locally.

Exposes CORS + Private-Network-Access enabled HTTP & SSE endpoints on 127.0.0.1:8765
so both local files and GitHub Pages HTTPS dashboards can consume live data.
"""

from __future__ import annotations

import argparse
import concurrent.futures
import ctypes
import datetime as dt
import io
import json
import os
import re
import ssl
import subprocess
import sys
import threading
import time
import urllib.parse
import urllib.request
import zipfile
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any

if sys.platform == "win32":
    from ctypes import wintypes
else:
    wintypes = None  # type: ignore[assignment]

ROOT_DIR = Path(__file__).resolve().parent.parent
CONFIG_PATH = ROOT_DIR / "config" / "stocks.json"
ON_DEMAND_CACHE_DIR = ROOT_DIR / "bridge" / "on_demand_cache"
SSL_CTX = ssl._create_unverified_context()

if str(Path(__file__).resolve().parent) not in sys.path:
    sys.path.insert(0, str(Path(__file__).resolve().parent))
from data_gateway import (  # noqa: E402
    fetch_cnyes_live_batch,
    fetch_taifex_live_futures,
    fetch_yahoo_live_batch,
    get_data_health_report,
    ingest_live_quote,
    resolve_quote,
    resolve_quotes_batch,
    validate_kline_bars,
    validate_quote,
)
from market_data_service import (  # noqa: E402
    fetch_full_market_snapshot,
    fetch_mis_batch_quotes,
    get_snapshot_stats,
    get_unified_quotes_for_symbols,
    is_market_open_tw,
    is_premarket_tw_cash,
    load_market_directory,
    resolve_symbol_market,
)
from auth_service import AuthService, sanitize_user_public  # noqa: E402

# ---------------------------------------------------------------------------
# Windows Native DDEML Client (works on 32-bit and 64-bit Windows Python)
# ---------------------------------------------------------------------------
APPCMD_CLIENTONLY = 0x00000010
CP_WINUNICODE = 1200
CF_TEXT = 1
CF_UNICODETEXT = 13
XTYP_REQUEST = 0x20B0
DMLERR_NO_ERROR = 0


class Win32DDEClient:
    """Minimal native Windows DDEML client using user32.dll via ctypes."""

    def __init__(self) -> None:
        if sys.platform != "win32":
            raise RuntimeError("Windows DDE is only supported on Windows.")
        self.user32 = ctypes.WinDLL("user32", use_last_error=True)
        self._setup_signatures()
        self.id_inst = wintypes.DWORD(0)
        self._cb_type = ctypes.WINFUNCTYPE(
            ctypes.c_void_p,
            wintypes.UINT,
            wintypes.UINT,
            ctypes.c_void_p,
            ctypes.c_void_p,
            ctypes.c_void_p,
            ctypes.c_void_p,
            ctypes.c_void_p,
            ctypes.c_void_p,
        )
        self._cb = self._cb_type(self._dde_callback)
        res = self.user32.DdeInitializeW(
            ctypes.byref(self.id_inst),
            self._cb,
            APPCMD_CLIENTONLY,
            0,
        )
        if res != DMLERR_NO_ERROR:
            raise RuntimeError(f"DdeInitializeW failed with code {res}")

        self.hconv: ctypes.c_void_p | None = None
        self.service_name: str | None = None
        self._str_handles: dict[str, ctypes.c_void_p] = {}
        self._msg = wintypes.MSG()

    @staticmethod
    def _dde_callback(*_args: Any) -> int:
        return 0

    def _setup_signatures(self) -> None:
        u = self.user32
        u.DdeInitializeW.argtypes = [
            ctypes.POINTER(wintypes.DWORD),
            ctypes.c_void_p,
            wintypes.DWORD,
            wintypes.DWORD,
        ]
        u.DdeInitializeW.restype = wintypes.UINT
        u.DdeUninitialize.argtypes = [wintypes.DWORD]
        u.DdeUninitialize.restype = wintypes.BOOL
        u.DdeCreateStringHandleW.argtypes = [wintypes.DWORD, wintypes.LPCWSTR, ctypes.c_int]
        u.DdeCreateStringHandleW.restype = ctypes.c_void_p
        u.DdeFreeStringHandle.argtypes = [wintypes.DWORD, ctypes.c_void_p]
        u.DdeFreeStringHandle.restype = wintypes.BOOL
        u.DdeConnect.argtypes = [wintypes.DWORD, ctypes.c_void_p, ctypes.c_void_p, ctypes.c_void_p]
        u.DdeConnect.restype = ctypes.c_void_p
        u.DdeDisconnect.argtypes = [ctypes.c_void_p]
        u.DdeDisconnect.restype = wintypes.BOOL
        u.DdeClientTransaction.argtypes = [
            ctypes.c_void_p,
            wintypes.DWORD,
            ctypes.c_void_p,
            ctypes.c_void_p,
            wintypes.UINT,
            wintypes.UINT,
            wintypes.DWORD,
            ctypes.POINTER(wintypes.DWORD),
        ]
        u.DdeClientTransaction.restype = ctypes.c_void_p
        u.DdeGetData.argtypes = [
            ctypes.c_void_p,
            ctypes.c_void_p,
            wintypes.DWORD,
            wintypes.DWORD,
        ]
        u.DdeGetData.restype = wintypes.DWORD
        u.DdeFreeDataHandle.argtypes = [ctypes.c_void_p]
        u.DdeFreeDataHandle.restype = wintypes.BOOL
        u.PeekMessageW.argtypes = [
            ctypes.POINTER(wintypes.MSG),
            wintypes.HWND,
            wintypes.UINT,
            wintypes.UINT,
            wintypes.UINT,
        ]
        u.PeekMessageW.restype = wintypes.BOOL
        u.TranslateMessage.argtypes = [ctypes.POINTER(wintypes.MSG)]
        u.TranslateMessage.restype = wintypes.BOOL
        u.DispatchMessageW.argtypes = [ctypes.POINTER(wintypes.MSG)]
        u.DispatchMessageW.restype = ctypes.c_ssize_t

    def pump_messages(self, max_msgs: int = 64) -> None:
        PM_REMOVE = 0x0001
        for _ in range(max_msgs):
            if not self.user32.PeekMessageW(ctypes.byref(self._msg), None, 0, 0, PM_REMOVE):
                break
            self.user32.TranslateMessage(ctypes.byref(self._msg))
            self.user32.DispatchMessageW(ctypes.byref(self._msg))

    def _get_str_handle(self, text: str) -> ctypes.c_void_p | None:
        h = self._str_handles.get(text)
        if h:
            return h
        h = self.user32.DdeCreateStringHandleW(self.id_inst, text, CP_WINUNICODE)
        if h:
            if len(self._str_handles) > 2048:
                for old_h in self._str_handles.values():
                    self.user32.DdeFreeStringHandle(self.id_inst, old_h)
                self._str_handles.clear()
            self._str_handles[text] = h
        return h

    def connect(self, services: list[str], topic: str = "Quote") -> bool:
        self.disconnect()
        h_topic = self.user32.DdeCreateStringHandleW(self.id_inst, topic, CP_WINUNICODE)
        try:
            for svc in services:
                h_svc = self.user32.DdeCreateStringHandleW(self.id_inst, svc, CP_WINUNICODE)
                try:
                    hconv = self.user32.DdeConnect(self.id_inst, h_svc, h_topic, None)
                    if hconv:
                        self.hconv = hconv
                        self.service_name = svc
                        return True
                finally:
                    self.user32.DdeFreeStringHandle(self.id_inst, h_svc)
        finally:
            self.user32.DdeFreeStringHandle(self.id_inst, h_topic)
        return False

    def request_item(self, item: str, timeout_ms: int = 180) -> str | None:
        if not self.hconv:
            return None
        h_item = self._get_str_handle(item)
        if not h_item:
            return None
        for fmt in (CF_UNICODETEXT, CF_TEXT):
            result_code = wintypes.DWORD(0)
            h_data = self.user32.DdeClientTransaction(
                None,
                0,
                self.hconv,
                h_item,
                fmt,
                XTYP_REQUEST,
                timeout_ms,
                ctypes.byref(result_code),
            )
            if not h_data:
                continue
            try:
                size = self.user32.DdeGetData(h_data, None, 0, 0)
                if size <= 0 or size > 65536:
                    continue
                buf = ctypes.create_string_buffer(size)
                self.user32.DdeGetData(h_data, buf, size, 0)
                raw_bytes = buf.raw
                if fmt == CF_UNICODETEXT:
                    text = raw_bytes.decode("utf-16-le", errors="ignore").rstrip("\x00").strip()
                else:
                    text = raw_bytes.split(b"\x00", 1)[0].decode("cp950", errors="replace").strip()
                if text:
                    return text
            finally:
                self.user32.DdeFreeDataHandle(h_data)
        return None

    def disconnect(self) -> None:
        if self.hconv:
            self.user32.DdeDisconnect(self.hconv)
            self.hconv = None
            self.service_name = None

    def close(self) -> None:
        self.disconnect()
        if self.id_inst.value:
            for h in self._str_handles.values():
                self.user32.DdeFreeStringHandle(self.id_inst, h)
            self._str_handles.clear()
            self.user32.DdeUninitialize(self.id_inst)
            self.id_inst = wintypes.DWORD(0)


# ---------------------------------------------------------------------------
# Quote State & Pollers (XQ Direct DDE + TWSE MIS Fallback)
# ---------------------------------------------------------------------------
def parse_float(val: Any) -> float | None:
    if val is None:
        return None
    s = str(val).replace(",", "").strip()
    if s in {"", "-", "--", "N/A"}:
        return None
    try:
        return float(s)
    except ValueError:
        return None


class LiveQuoteStore:
    def __init__(
        self,
        stocks: list[dict[str, Any]],
        dde_services: list[str],
        dde_topic: str,
        enable_mis_fallback: bool,
    ) -> None:
        # 啟動預設即預訂台指期近全與加權/櫃買指數，確保開盤期間一打開網頁就有即時串流
        base_stocks = list(stocks)
        existing_codes = {s["code"] for s in base_stocks}
        for core_s in (
            {"code": "FITXN*1", "name": "台指期近全", "market": "fut"},
            {"code": "FITX*1", "name": "台指期近(日盤)", "market": "fut"},
            {"code": "TAIEX", "name": "加權指數", "market": "idx"},
            {"code": "TPEx", "name": "櫃買指數", "market": "idx"},
        ):
            if core_s["code"] not in existing_codes:
                base_stocks.append(core_s)
                existing_codes.add(core_s["code"])
        self.stocks = base_stocks
        self.dde_services = dde_services
        self.dde_topic = dde_topic
        self.enable_mis_fallback = enable_mis_fallback

        self.lock = threading.Lock()
        self.focus_code: str = base_stocks[0]["code"] if base_stocks else "2330"
        self.quotes: dict[str, dict[str, Any]] = {}
        self.intraday: dict[str, list[dict[str, Any]]] = {s["code"]: [] for s in base_stocks}
        self.intraday_date: dict[str, str] = {}
        self.intraday_session: dict[str, str] = {}
        self.cum_pv: dict[str, float] = {}
        self.cum_vol: dict[str, float] = {}
        self.last_total_vol: dict[str, float] = {}
        self._last_intraday_save_ts: float = 0.0
        self._load_today_intraday_cache()
        init_settings_ts = 0
        try:
            us_path = ON_DEMAND_CACHE_DIR / "user_settings.json"
            if us_path.exists():
                init_settings_ts = int(json.loads(us_path.read_text(encoding="utf-8")).get("updatedAt") or 0)
        except Exception:
            init_settings_ts = 0
        self.status: dict[str, Any] = {
            "ddeConnected": False,
            "ddeService": None,
            "ddeTopic": dde_topic,
            "activeSource": "none",
            "marketOpen": False,
            "misFallbackEnabled": enable_mis_fallback,
            "lastError": None,
            "updatedAt": None,
            "settingsUpdatedAt": init_settings_ts,
        }
        self.subscribers: set[threading.Condition] = set()
        self.focus_event: threading.Event = threading.Event()
        self.visible_stocks: list[dict[str, str]] = []
        self.visible_version: int = 0

    def set_visible_stocks(self, items: list[dict[str, str]]) -> None:
        cleaned: list[dict[str, str]] = []
        seen: set[str] = set()
        for it in items:
            code = str((it or {}).get("code") or "").strip()
            if not code or code in seen:
                continue
            mkt = resolve_symbol_market(code, str((it or {}).get("market") or ""))
            if mkt == "global":
                continue
            seen.add(code)
            cleaned.append({"code": code, "market": mkt, "name": str((it or {}).get("name") or code)})
            if len(cleaned) >= 36:
                break
        with self.lock:
            prev_codes = [x["code"] for x in self.visible_stocks]
            next_codes = [x["code"] for x in cleaned]
            if prev_codes != next_codes:
                self.visible_stocks = cleaned
                self.visible_version += 1
                self.focus_event.set()

    def get_visible_stocks(self) -> tuple[int, list[dict[str, str]]]:
        with self.lock:
            return self.visible_version, list(self.visible_stocks)

    def _today_cache_path(self) -> Path:
        ON_DEMAND_CACHE_DIR.mkdir(parents=True, exist_ok=True)
        today = dt.datetime.now(dt.timezone(dt.timedelta(hours=8))).strftime("%Y%m%d")
        return ON_DEMAND_CACHE_DIR / f"intraday_{today}.json"

    def _load_today_intraday_cache(self) -> None:
        p = self._today_cache_path()
        if not p.exists():
            return
        try:
            data = json.loads(p.read_text(encoding="utf-8"))
            if isinstance(data.get("intraday"), dict):
                self.intraday.update(data["intraday"])
            if isinstance(data.get("intraday_date"), dict):
                self.intraday_date.update(data["intraday_date"])
            if isinstance(data.get("intraday_session"), dict):
                self.intraday_session.update(data["intraday_session"])
            if isinstance(data.get("cum_pv"), dict):
                self.cum_pv.update(data["cum_pv"])
            if isinstance(data.get("cum_vol"), dict):
                self.cum_vol.update(data["cum_vol"])
            if isinstance(data.get("last_total_vol"), dict):
                self.last_total_vol.update(data["last_total_vol"])
            # 清理跨日殘留的昨日現貨分時快取，以及舊版截斷快取造成的異常爆表 avgPrice
            today_cash_d = _last_trading_date_str(is_fut=False)
            for code, bars in list(self.intraday.items()):
                if not bars:
                    continue
                is_fut_c = "*" in code or code.upper().startswith("FITX")
                c_date = str(self.intraday_date.get(code) or "").strip()
                if not is_fut_c and c_date and c_date < today_cash_d:
                    self.intraday[code] = []
                    self.cum_pv.pop(code, None)
                    self.cum_vol.pop(code, None)
                    self.last_total_vol.pop(code, None)
                    continue
                fixed_pv = 0.0
                fixed_v = 0.0
                dirty = False
                for b in bars:
                    p = float(b.get("price") or b.get("close") or 0)
                    ap = float(b.get("avgPrice") or 0)
                    v = float(b.get("volume") or 0)
                    if p > 0 and (ap <= 0 or abs(ap - p) > p * 0.25):
                        dirty = True
                    fixed_pv += p * v
                    fixed_v += v
                    if dirty and fixed_v > 0:
                        b["avgPrice"] = round(fixed_pv / fixed_v, 2)
                if dirty or code not in self.cum_vol:
                    self.cum_pv[code] = fixed_pv
                    self.cum_vol[code] = fixed_v
        except Exception:
            pass

    def _maybe_save_today_intraday_cache(self) -> None:
        now = time.monotonic()
        if now - self._last_intraday_save_ts < 15.0:
            return
        self._last_intraday_save_ts = now
        try:
            p = self._today_cache_path()
            payload = {
                "intraday": self.intraday,
                "intraday_date": self.intraday_date,
                "intraday_session": self.intraday_session,
                "cum_pv": self.cum_pv,
                "cum_vol": self.cum_vol,
                "last_total_vol": self.last_total_vol,
            }
            p.write_text(json.dumps(payload, ensure_ascii=False), encoding="utf-8")
        except Exception:
            pass

    def ensure_subscribed(self, code: str, market: str = "tse", name: str = "") -> dict[str, Any]:
        market = resolve_symbol_market(code, market)
        dir_info = load_market_directory().get(code, {})
        resolved_name = name or dir_info.get("name") or code
        with self.lock:
            changed = self.focus_code != code
            self.focus_code = code
            for item in self.stocks:
                if item["code"] == code:
                    if item.get("market") != market:
                        item["market"] = market
                    if resolved_name and item.get("name") == code and resolved_name != code:
                        item["name"] = resolved_name
                    if changed:
                        self.focus_event.set()
                    return item
            entry = {"code": code, "name": resolved_name, "market": market}
            self.stocks.insert(0, entry)
            self.intraday.setdefault(code, [])
            if len(self.stocks) > 20:
                self.stocks.pop()
            self.focus_event.set()
            return entry

    def get_stocks(self) -> list[dict[str, Any]]:
        with self.lock:
            return list(self.stocks)

    def notify(self) -> None:
        with self.lock:
            subs = list(self.subscribers)
        for cond in subs:
            with cond:
                cond.notify_all()

    def record_tick(self, code: str, quote: dict[str, Any]) -> None:
        price = quote.get("price")
        prev_close = quote.get("prevClose")
        total_vol = quote.get("volume") or 0
        if price is None or prev_close is None or price <= 0:
            return
        now_hhmm = quote.get("time", "")[:5] or dt.datetime.now().strftime("%H:%M")
        q_date = str(quote.get("date") or "")
        is_fut = "*" in code or code.upper().startswith("FITX")
        is_fut_full = _is_fut_full_session(code) if is_fut else False
        if not is_fut and not ("09:00" <= now_hhmm <= "13:31"):
            return
        if is_fut and is_fut_full and not ("08:40" <= now_hhmm <= "13:50" or now_hhmm >= "15:00" or now_hhmm <= "05:05"):
            return
        if is_fut and not is_fut_full and not ("08:40" <= now_hhmm <= "13:50"):
            return

        sess_kind = ("day" if "08:40" <= now_hhmm <= "13:50" else "night") if (is_fut and is_fut_full) else "day"
        prev_sess = self.intraday_session.get(code)
        prev_date = self.intraday_date.get(code)
        session_switched = False
        if is_fut:
            if prev_sess and prev_sess != sess_kind:
                session_switched = True
            elif q_date and prev_date and prev_date != q_date and not (sess_kind == "night" and now_hhmm <= "05:05"):
                session_switched = True
        elif q_date and prev_date and prev_date != q_date:
            session_switched = True

        if session_switched:
            self.intraday[code] = []
            self.cum_pv[code] = 0.0
            self.cum_vol[code] = 0.0
            self.last_total_vol.pop(code, None)

        if q_date:
            self.intraday_date[code] = q_date
        self.intraday_session[code] = sess_kind

        prev_tot = self.last_total_vol.get(code, total_vol)
        delta_vol = max(0.0, float(total_vol) - float(prev_tot)) if float(total_vol) >= float(prev_tot) else float(total_vol)
        self.last_total_vol[code] = float(total_vol)

        def _ord(hhmm_s: str) -> int:
            try:
                hh, mm = int(hhmm_s[:2]), int(hhmm_s[3:5])
                return (hh + 24) * 60 + mm if (is_fut and sess_kind == "night" and hh < 6) else (hh * 60 + mm)
            except Exception:
                return 0

        series = self.intraday.setdefault(code, [])
        if series and _ord(now_hhmm) < _ord(series[-1]["time"]):
            target = next((b for b in reversed(series) if b["time"] == now_hhmm), None)
            if target is not None:
                target["price"] = price
                target["close"] = price
                target["volume"] = int(round(target["volume"] + delta_vol))
            return

        if series and series[-1]["time"] == now_hhmm:
            bar = series[-1]
            bar["price"] = price
            bar["close"] = price
            bar["volume"] = int(round(bar["volume"] + delta_vol))
            self.cum_pv[code] = self.cum_pv.get(code, 0.0) + price * delta_vol
            self.cum_vol[code] = self.cum_vol.get(code, 0.0) + delta_vol
            cum_v = self.cum_vol.get(code, 0.0)
            avg_p = round(self.cum_pv[code] / cum_v, 2) if cum_v > 0 else price
            if abs(avg_p - price) > price * 0.25:
                s_pv = sum(float(b.get("price") or price) * float(b.get("volume") or 0) for b in series)
                s_v = sum(float(b.get("volume") or 0) for b in series)
                if s_v > 0:
                    self.cum_pv[code] = s_pv
                    self.cum_vol[code] = s_v
                    avg_p = round(s_pv / s_v, 2)
                else:
                    avg_p = price
            bar["avgPrice"] = avg_p
        else:
            init_vol = delta_vol if series else float(total_vol)
            self.cum_pv[code] = self.cum_pv.get(code, 0.0) + price * init_vol
            self.cum_vol[code] = self.cum_vol.get(code, 0.0) + init_vol
            cum_v = self.cum_vol.get(code, 0.0)
            avg_p = round(self.cum_pv[code] / cum_v, 2) if cum_v > 0 else price
            if abs(avg_p - price) > price * 0.25:
                s_pv = sum(float(b.get("price") or price) * float(b.get("volume") or 0) for b in series) + price * delta_vol
                s_v = sum(float(b.get("volume") or 0) for b in series) + delta_vol
                if s_v > 0:
                    self.cum_pv[code] = s_pv
                    self.cum_vol[code] = s_v
                    avg_p = round(s_pv / s_v, 2)
                else:
                    avg_p = price
            series.append(
                {
                    "time": now_hhmm,
                    "rawDate": q_date,
                    "price": price,
                    "close": price,
                    "avgPrice": avg_p,
                    "volume": int(round(delta_vol)),
                    "prevClose": prev_close,
                }
            )
            if len(series) > 960:
                del series[0]
        self._maybe_save_today_intraday_cache()

    def snapshot(self) -> dict[str, Any]:
        with self.lock:
            return {
                "status": dict(self.status),
                "quotes": dict(self.quotes),
            }

    def intraday_for(self, code: str) -> list[dict[str, Any]]:
        is_fut_c = "*" in code or code.upper().startswith("FITX")
        today_cash_d = _last_trading_date_str(is_fut=False)
        with self.lock:
            c_date = str(self.intraday_date.get(code) or "").strip()
            if not is_fut_c and c_date and c_date < today_cash_d:
                return []
            return list(self.intraday.get(code, []))


def request_first_float(dde_client: Win32DDEClient, prefix: str, fields: list[str]) -> float | None:
    for field in fields:
        val = parse_float(dde_client.request_item(f"{prefix}-{field}"))
        if val is not None:
            return val
    return None


def _is_fut_full_session(code: str) -> bool:
    """Return True for full-session futures (e.g. FITXN*1 台指期近全, includes 15:00-05:00 night session)."""
    cu = str(code or "").strip().upper()
    return "FITXN" in cu or "FIMTXN" in cu or "TXN" in cu or cu.endswith("N*1") or cu.endswith("N1")


def _fut_minute_slot(tot: int, m_step: int) -> int:
    """Align TAIFEX/XQ futures minute bars to session open:
    - Morning session (08:45-13:45, 525..825): anchored at 08:45 (525); folds 13:45 close print into 13:44.
    - Night session (15:00-23:59 & 00:00-05:00): 900 and 0 already divide evenly; folds 05:00 into 04:59.
    """
    if 525 <= tot <= 825:
        eff = min(tot, 824)
        return 525 + ((eff - 525) // m_step) * m_step
    if tot == 300:
        return (299 // m_step) * m_step
    return (tot // m_step) * m_step


def _fetch_cnyes_fut_intraday_kline(interval_min: int = 5, include_night: bool = True) -> list[dict[str, Any]]:
    """Fetch TAIFEX TXF current session 1m bars from cnyes and aggregate to aligned minute bars (night/day gap filler)."""
    tz_tw = dt.timezone(dt.timedelta(hours=8))
    now_sec = int(time.time())
    start_sec = now_sec - 2 * 86400
    url = (
        f"https://ws.api.cnyes.com/ws/api/v1/charting/history"
        f"?symbol=TWF%3ATXF%3AFUTURES&resolution=1&from={now_sec}&to={start_sec}"
    )
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
    try:
        with urllib.request.urlopen(req, timeout=8) as resp:
            payload = json.loads(resp.read().decode("utf-8", errors="ignore"))
    except Exception:
        return []
    data = payload.get("data") if isinstance(payload, dict) else None
    if not isinstance(data, dict):
        return []
    ts_arr = data.get("t") or []
    o_arr = data.get("o") or []
    h_arr = data.get("h") or []
    l_arr = data.get("l") or []
    c_arr = data.get("c") or []
    v_arr = data.get("v") or []
    if not ts_arr:
        return []

    rows: list[tuple[int, float, float, float, float, int]] = []
    cutoff = now_sec + 60
    for i, ts in enumerate(ts_arr):
        if ts is None:
            continue
        ts_i = int(ts)
        if ts_i > cutoff:
            continue
        o = o_arr[i] if i < len(o_arr) else None
        h = h_arr[i] if i < len(h_arr) else None
        l = l_arr[i] if i < len(l_arr) else None
        c = c_arr[i] if i < len(c_arr) else None
        v = v_arr[i] if i < len(v_arr) else 0
        if None in (o, h, l, c) or float(c) <= 0:
            continue
        rows.append((ts_i, float(o), float(h), float(l), float(c), max(0, int(round(float(v or 0))))))
    if not rows:
        return []
    rows.sort(key=lambda r: r[0])

    m_step = max(1, int(interval_min or 5))
    buckets: dict[str, dict[str, Any]] = {}
    order: list[str] = []
    for ts_i, o, h, l, c, v in rows:
        dt_tw = dt.datetime.fromtimestamp(ts_i, tz_tw)
        tot = dt_tw.hour * 60 + dt_tw.minute
        is_day = 525 <= tot <= 825
        is_night = tot >= 900 or tot <= 300
        if not is_day and not (include_night and is_night):
            continue
        slot = _fut_minute_slot(tot, m_step)
        bh, bm = divmod(slot, 60)
        d_str = dt_tw.strftime("%Y/%m/%d")
        key = f"{d_str} {bh:02d}:{bm:02d}"
        ex = buckets.get(key)
        if ex is None:
            buckets[key] = {
                "date": key,
                "shortDate": f"{d_str[5:]} {bh:02d}:{bm:02d}",
                "open": round(o, 2),
                "high": round(h, 2),
                "low": round(l, 2),
                "close": round(c, 2),
                "volume": v,
                "session": "day" if is_day else "night",
            }
            order.append(key)
        else:
            ex["high"] = max(ex["high"], round(h, 2))
            ex["low"] = min(ex["low"], round(l, 2))
            ex["close"] = round(c, 2)
            ex["volume"] += v
    return [buckets[k] for k in order]


def _to_cnyes_symbol(code: str, market: str = "tse") -> str | None:
    cu = str(code or "").strip().upper()
    if not cu:
        return None
    if cu in {"TAIEX", "^TWII"}:
        return "TWS:TSE01:INDEX"
    if cu in {"TPEX", "^TWOII"}:
        return "TWS:OTC01:INDEX"
    if market == "fut" or "*" in cu or cu.startswith("FITX"):
        return "TWF:TXF:FUTURES"
    global_map = {
        "^DJI": "GI:DJI:INDEX", "^IXIC": "GI:IXIC:INDEX", "^NDX": "GI:NDX:INDEX",
        "^GSPC": "GI:INX:INDEX", "^SOX": "GI:SOX:INDEX", "^N225": "GI:NKY:INDEX",
        "^KS11": "GI:KOSPI:INDEX", "^HSI": "GI:HSI:INDEX",
    }
    if cu in global_map:
        return global_map[cu]
    if market == "global" or re.fullmatch(r"[A-Z]{1,5}(?:\.[A-Z])?", cu):
        if cu.startswith("^") or "=" in cu or "-USD" in cu:
            return None
        return f"USS:{cu}:STOCK"
    return f"TWS:{cu}:STOCK"


def _fetch_cnyes_intraday_kline_generic(code: str, market: str = "tse", interval_min: int = 5) -> list[dict[str, Any]]:
    """Fetch current-session 1m bars from cnyes for TW stocks/indices and aggregate into aligned minute bars."""
    csym = _to_cnyes_symbol(code, market)
    if not csym or csym == "TWF:TXF:FUTURES":
        return []
    is_idx = csym in {"TWS:TSE01:INDEX", "TWS:OTC01:INDEX"}
    is_global = csym.startswith("GI:") or csym.startswith("USS:")
    tz_tw = dt.timezone(dt.timedelta(hours=8))
    now_sec = int(time.time())
    start_sec = now_sec - 2 * 86400
    url = (
        f"https://ws.api.cnyes.com/ws/api/v1/charting/history"
        f"?symbol={urllib.parse.quote(csym)}&resolution=1&from={now_sec}&to={start_sec}"
    )
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
    try:
        with urllib.request.urlopen(req, timeout=8) as resp:
            payload = json.loads(resp.read().decode("utf-8", errors="ignore"))
    except Exception:
        return []
    data = payload.get("data") if isinstance(payload, dict) else None
    if not isinstance(data, dict):
        return []
    ts_arr = data.get("t") or []
    o_arr = data.get("o") or []
    h_arr = data.get("h") or []
    l_arr = data.get("l") or []
    c_arr = data.get("c") or []
    v_arr = data.get("v") or []
    if not ts_arr:
        return []
    rows = []
    cutoff = now_sec + 60
    for i, ts in enumerate(ts_arr):
        if ts is None:
            continue
        ts_i = int(ts)
        if ts_i > cutoff:
            continue
        o = o_arr[i] if i < len(o_arr) else None
        h = h_arr[i] if i < len(h_arr) else None
        l = l_arr[i] if i < len(l_arr) else None
        c = c_arr[i] if i < len(c_arr) else None
        v = v_arr[i] if i < len(v_arr) else 0
        if None in (o, h, l, c) or float(c) <= 0:
            continue
        vol_val = max(0, int(round(float(v or 0) / 1000.0))) if is_idx else max(0, int(round(float(v or 0))))
        rows.append((ts_i, float(o), float(h), float(l), float(c), vol_val))
    if not rows:
        return []
    rows.sort(key=lambda r: r[0])
    m_step = max(1, int(interval_min or 5))
    buckets: dict[str, dict[str, Any]] = {}
    order: list[str] = []
    for ts_i, o, h, l, c, v in rows:
        dt_tw = dt.datetime.fromtimestamp(ts_i, tz_tw)
        tot = dt_tw.hour * 60 + dt_tw.minute
        if not is_global and (tot < 540 or tot > 810):
            continue
        slot = (tot // m_step) * m_step if is_global else (540 + ((tot - 540) // m_step) * m_step)
        bh, bm = divmod(slot, 60)
        d_str = dt_tw.strftime("%Y/%m/%d")
        key = f"{d_str} {bh:02d}:{bm:02d}"
        ex = buckets.get(key)
        if ex is None:
            buckets[key] = {
                "date": key,
                "shortDate": f"{d_str[5:]} {bh:02d}:{bm:02d}",
                "open": round(o, 2), "high": round(h, 2), "low": round(l, 2), "close": round(c, 2),
                "volume": v, "session": "day",
            }
            order.append(key)
        else:
            ex["high"] = max(ex["high"], round(h, 2))
            ex["low"] = min(ex["low"], round(l, 2))
            ex["close"] = round(c, 2)
            ex["volume"] += v
    return [buckets[k] for k in order]


def _fetch_cnyes_daily_patch(code: str, market: str = "tse", days_back: int = 60) -> list[dict[str, Any]]:
    """Fetch recent daily OHLCV bars from cnyes to heal missing daily K-bars."""
    csym = _to_cnyes_symbol(code, market)
    if not csym:
        return []
    is_idx = csym in {"TWS:TSE01:INDEX", "TWS:OTC01:INDEX"}
    is_fut = csym == "TWF:TXF:FUTURES"
    tz_tw = dt.timezone(dt.timedelta(hours=8))
    now_tw = dt.datetime.now(tz_tw)
    today_str = now_tw.strftime("%Y/%m/%d")
    max_allowed = _last_trading_date_str(is_fut=True, include_night=True) if is_fut else today_str
    now_sec = int(time.time())
    start_sec = now_sec - max(14, int(days_back)) * 86400
    url = (
        f"https://ws.api.cnyes.com/ws/api/v1/charting/history"
        f"?symbol={urllib.parse.quote(csym)}&resolution=D&from={now_sec}&to={start_sec}"
    )
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
    try:
        with urllib.request.urlopen(req, timeout=8) as resp:
            payload = json.loads(resp.read().decode("utf-8", errors="ignore"))
    except Exception:
        return []
    data = payload.get("data") if isinstance(payload, dict) else None
    if not isinstance(data, dict):
        return []
    ts_arr = data.get("t") or []
    o_arr = data.get("o") or []
    h_arr = data.get("h") or []
    l_arr = data.get("l") or []
    c_arr = data.get("c") or []
    v_arr = data.get("v") or []
    by_date: dict[str, dict[str, Any]] = {}
    for i, ts in enumerate(ts_arr):
        if ts is None:
            continue
        o = o_arr[i] if i < len(o_arr) else None
        h = h_arr[i] if i < len(h_arr) else None
        l = l_arr[i] if i < len(l_arr) else None
        c = c_arr[i] if i < len(c_arr) else None
        v = v_arr[i] if i < len(v_arr) else 0
        if None in (o, h, l, c) or float(c) <= 0:
            continue
        d_str = dt.datetime.fromtimestamp(int(ts), tz_tw).strftime("%Y/%m/%d")
        if d_str > max_allowed:
            continue
        vol_val = max(0, int(round(float(v or 0) / 1000.0))) if is_idx else max(0, int(round(float(v or 0))))
        by_date[d_str] = {
            "date": d_str,
            "shortDate": d_str[5:],
            "open": round(float(o), 2),
            "high": round(float(h), 2),
            "low": round(float(l), 2),
            "close": round(float(c), 2),
            "adjOpen": round(float(o), 2),
            "adjHigh": round(float(h), 2),
            "adjLow": round(float(l), 2),
            "adjClose": round(float(c), 2),
            "volume": vol_val,
        }
    return [by_date[d] for d in sorted(by_date.keys())]


def _detect_and_heal_daily_gaps(
    payload: dict[str, Any],
    code: str,
    market: str,
    expected_date: str,
    is_fut: bool,
    is_global: bool,
) -> dict[str, Any]:
    """Auto-detect missing tail or internal daily K-bars and immediately heal via cnyes daily API."""
    kd = payload.get("klineData") or []
    if not kd:
        return payload
    last_date = str(kd[-1].get("date") or "")
    tail_stale = bool(expected_date and last_date < expected_date)
    internal_gap_days = 0
    tail_slice = kd[-30:]
    for i in range(1, len(tail_slice)):
        try:
            d0 = dt.datetime.strptime(str(tail_slice[i - 1]["date"])[:10], "%Y/%m/%d").date()
            d1 = dt.datetime.strptime(str(tail_slice[i]["date"])[:10], "%Y/%m/%d").date()
            diff = (d1 - d0).days
            if diff >= 6:
                internal_gap_days = max(internal_gap_days, diff)
        except Exception:
            continue
    if not tail_stale and internal_gap_days == 0:
        return payload
    days_back = max(45, internal_gap_days + 30)
    try:
        patch_bars = _fetch_cnyes_daily_patch(code, market=market, days_back=days_back)
    except Exception:
        patch_bars = []
    if not patch_bars:
        return payload
    by_date = {str(b["date"]): b for b in kd if b and b.get("date")}
    healed = 0
    for pb in patch_bars:
        d_key = str(pb["date"])
        if d_key not in by_date:
            by_date[d_key] = pb
            healed += 1
    if healed > 0:
        merged = [by_date[d] for d in sorted(by_date.keys())]
        for idx in range(1, len(merged)):
            if not merged[idx].get("prevClose"):
                merged[idx]["prevClose"] = merged[idx - 1]["close"]
            if not merged[idx].get("adjPrevClose"):
                merged[idx]["adjPrevClose"] = merged[idx - 1].get("adjClose", merged[idx - 1]["close"])
        payload = {**payload, "klineData": merged}
        meta = dict(payload.get("meta") or {})
        meta["gapCheck"] = {"detected": True, "healed": healed}
        payload["meta"] = meta
    return payload


def _detect_minute_kline_gaps(
    bars: list[dict[str, Any]],
    interval_min: int,
    is_fut: bool,
    is_fut_full: bool,
    is_global: bool,
) -> dict[str, Any]:
    """Detect tail staleness or internal missing slots on the latest trading session."""
    if is_global:
        return {"hasGap": False, "missing": 0, "reason": ""}
    if not bars:
        return {"hasGap": True, "missing": 1, "reason": "empty"}
    tz_tw = dt.timezone(dt.timedelta(hours=8))
    now_tw = dt.datetime.now(tz_tw)
    today_str = now_tw.strftime("%Y/%m/%d")
    now_tot = now_tw.hour * 60 + now_tw.minute
    m_step = max(1, int(interval_min or 5))
    last_d = str(bars[-1].get("date") or "")
    missing = 0
    reasons: list[str] = []

    # 1. Check active-session tail staleness
    if now_tw.weekday() < 5:
        if is_fut:
            in_day = (8 * 60 + 45 + m_step) <= now_tot <= (13 * 60 + 45)
            in_night = is_fut_full and ((15 * 60 + m_step) <= now_tot or now_tot <= (5 * 60))
            if in_day or in_night:
                if not last_d.startswith(today_str):
                    missing += 1
                    reasons.append("stale_date")
                elif len(last_d) >= 16 and ":" in last_d[11:16]:
                    lh, lm = int(last_d[11:13]), int(last_d[14:16])
                    if (now_tot - (lh * 60 + lm)) > (m_step + 2):
                        missing += max(1, (now_tot - (lh * 60 + lm)) // m_step - 1)
                        reasons.append("stale_tail")
        else:
            if (9 * 60 + m_step) <= now_tot <= (13 * 60 + 30):
                if not last_d.startswith(today_str):
                    missing += 1
                    reasons.append("stale_date")
                elif len(last_d) >= 16 and ":" in last_d[11:16]:
                    lh, lm = int(last_d[11:13]), int(last_d[14:16])
                    if (now_tot - (lh * 60 + lm)) > (m_step + 2):
                        missing += max(1, (now_tot - (lh * 60 + lm)) // m_step - 1)
                        reasons.append("stale_tail")

    # 2. Check internal missing slots on the latest day's continuous session
    latest_day = last_d[:10]
    day_bars = [b for b in bars if str(b.get("date") or "").startswith(latest_day)]
    for i in range(1, len(day_bars)):
        d0 = str(day_bars[i - 1].get("date") or "")
        d1 = str(day_bars[i].get("date") or "")
        if len(d0) < 16 or len(d1) < 16:
            continue
        t0 = int(d0[11:13]) * 60 + int(d0[14:16])
        t1 = int(d1[11:13]) * 60 + int(d1[14:16])
        # Skip natural day->night break (13:45 -> 15:00) or night->day break (05:00 -> 08:45)
        if is_fut and ((t0 <= 825 and t1 >= 900) or (t0 <= 300 and t1 >= 525)):
            continue
        # Skip natural TW cash closing call auction (13:25~13:29 no trades -> 13:30 close print)
        if not is_fut and t0 >= 800 and t1 == 810:
            continue
        diff = t1 - t0
        if diff > m_step:
            missing += (diff // m_step) - 1
            if "internal_gap" not in reasons:
                reasons.append("internal_gap")
    return {"hasGap": missing > 0, "missing": missing, "reason": ",".join(reasons)}


def _last_trading_date_str(is_fut: bool = False, include_night: bool = True) -> str:
    tz_tw = dt.timezone(dt.timedelta(hours=8))
    now = dt.datetime.now(tz_tw)
    d = now.date()
    hhmm = now.hour * 100 + now.minute
    if is_fut and include_night:
        if d.weekday() == 5:
            d += dt.timedelta(days=2)
        elif d.weekday() == 6:
            d += dt.timedelta(days=1)
        elif hhmm >= 1500:
            # 台指期近全夜盤 (15:00 開盤) 屬於次一營業日之交易日
            d += dt.timedelta(days=1)
            while d.weekday() >= 5:
                d += dt.timedelta(days=1)
        return d.strftime("%Y/%m/%d")
    if d.weekday() == 5:
        d -= dt.timedelta(days=1)
    elif d.weekday() == 6:
        d -= dt.timedelta(days=2)
    elif hhmm < (845 if is_fut else 900):
        # 尚未開盤前（日盤期貨 <08:45 / 現貨 <09:00），報價仍屬前一交易日
        d -= dt.timedelta(days=1)
        while d.weekday() >= 5:
            d -= dt.timedelta(days=1)
    return d.strftime("%Y/%m/%d")


def _expected_latest_daily_date_str() -> str:
    """Return latest completed TWSE trading date (yesterday's close if before 14:30, else today)."""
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


def _is_market_open_tw() -> bool:
    """Check whether TW stock (08:45-13:45) or futures night session (15:00-05:00) is active."""
    tz_tw = dt.timezone(dt.timedelta(hours=8))
    now = dt.datetime.now(tz_tw)
    wd = now.weekday()
    hhmm = now.hour * 100 + now.minute
    if wd <= 4 and (845 <= hhmm <= 1345 or hhmm >= 1500):
        return True
    if 1 <= wd <= 5 and hhmm <= 500:
        return True
    return False


_TAIFEX_1M_LOCK = threading.Lock()
_TAIFEX_HIST_CACHE: tuple[float, list[dict[str, Any]]] | None = None


def _prev_weekday_str(d: dt.date) -> str:
    prev = d - dt.timedelta(days=1)
    while prev.weekday() >= 5:
        prev -= dt.timedelta(days=1)
    return prev.strftime("%Y/%m/%d")


def _parse_taifex_zip_1m(zip_bytes: bytes) -> list[dict[str, Any]]:
    with zipfile.ZipFile(io.BytesIO(zip_bytes)) as zf:
        names = zf.namelist()
        if not names:
            return []
        lines = zf.open(names[0]).read().decode("cp950", errors="replace").splitlines()

    exp_counts: dict[str, int] = {}
    raw_ticks: list[tuple[str, str, str, float, int]] = []
    for line in lines[1:]:
        parts = line.split(",")
        if len(parts) < 6:
            continue
        sym = parts[1].strip()
        if sym != "TX":
            continue
        exp = parts[2].strip()
        if not exp or "/" in exp:
            continue
        d_raw = parts[0].strip()
        t_raw = parts[3].strip().zfill(6)
        if len(d_raw) != 8 or len(t_raw) < 4:
            continue
        try:
            price = float(parts[4].strip())
            qty = int(float(parts[5].strip() or 0))
        except ValueError:
            continue
        if price <= 0:
            continue
        exp_counts[exp] = exp_counts.get(exp, 0) + 1
        raw_ticks.append((d_raw, exp, t_raw[:4], price, qty))

    if not raw_ticks or not exp_counts:
        return []
    dominant_exp = max(exp_counts, key=lambda k: exp_counts[k])

    buckets: dict[str, dict[str, Any]] = {}
    for d_raw, exp, hhmm4, price, qty in raw_ticks:
        if exp != dominant_exp:
            continue
        hh, mm = hhmm4[:2], hhmm4[2:4]
        key = f"{d_raw[:4]}/{d_raw[4:6]}/{d_raw[6:8]} {hh}:{mm}"
        bk = buckets.get(key)
        if bk is None:
            buckets[key] = {
                "d": key,
                "o": price,
                "h": price,
                "l": price,
                "c": price,
                "v": qty,
                "s": "day" if "08:45" <= f"{hh}:{mm}" <= "13:45" else "night",
            }
        else:
            if price > bk["h"]:
                bk["h"] = price
            if price < bk["l"]:
                bk["l"] = price
            bk["c"] = price
            bk["v"] += qty

    out = [buckets[k] for k in sorted(buckets.keys())]
    for bk in out:
        bk["v"] = max(1, bk["v"] // 2)
    return out


def _load_or_fetch_taifex_day_1m(day_obj: dt.date) -> list[dict[str, Any]]:
    cache_dir = ON_DEMAND_CACHE_DIR / "taifex_1m"
    ymd = day_obj.strftime("%Y%m%d")
    day_file = cache_dir / f"{ymd}.json"
    empty_file = cache_dir / f"{ymd}.empty"

    if day_file.exists():
        try:
            return json.loads(day_file.read_text(encoding="utf-8"))
        except Exception:
            pass
    if empty_file.exists():
        return []

    url = f"https://www.taifex.com.tw/file/taifex/Dailydownload/DailydownloadCSV/Daily_{day_obj.strftime('%Y_%m_%d')}.zip"
    headers = {"User-Agent": "Mozilla/5.0"}
    is_old_day = day_obj < (dt.date.today() - dt.timedelta(days=2))
    try:
        req = urllib.request.Request(url, headers=headers)
        data = urllib.request.urlopen(req, context=SSL_CTX, timeout=5).read()
        bars = _parse_taifex_zip_1m(data)
        if bars:
            cache_dir.mkdir(parents=True, exist_ok=True)
            tmp = cache_dir / f"{ymd}.tmp"
            tmp.write_text(json.dumps(bars, separators=(",", ":")), encoding="utf-8")
            tmp.replace(day_file)
        elif is_old_day:
            cache_dir.mkdir(parents=True, exist_ok=True)
            empty_file.write_text("empty", encoding="utf-8")
        return bars
    except urllib.error.HTTPError as err:
        if err.code in (404, 410) and is_old_day:
            try:
                cache_dir.mkdir(parents=True, exist_ok=True)
                empty_file.write_text(str(err.code), encoding="utf-8")
            except Exception:
                pass
        return []
    except Exception:
        return []


def fetch_taifex_historical_1m(days_back: int = 45) -> list[dict[str, Any]]:
    global _TAIFEX_HIST_CACHE
    now_mono = time.monotonic()
    with _TAIFEX_1M_LOCK:
        if _TAIFEX_HIST_CACHE and (now_mono - _TAIFEX_HIST_CACHE[0]) < 900.0:
            return _TAIFEX_HIST_CACHE[1]

        tz_tw = dt.timezone(dt.timedelta(hours=8))
        now_tw = dt.datetime.now(tz_tw)
        today = now_tw.date()
        end_offset = 0 if (now_tw.hour * 100 + now_tw.minute) >= 1530 else 1
        target_days = [
            today - dt.timedelta(days=off)
            for off in range(days_back, end_offset - 1, -1)
            if (today - dt.timedelta(days=off)).weekday() < 5
        ]

        day_results: list[list[dict[str, Any]]] = [[] for _ in target_days]
        with concurrent.futures.ThreadPoolExecutor(max_workers=6) as pool:
            futs = {pool.submit(_load_or_fetch_taifex_day_1m, d): idx for idx, d in enumerate(target_days)}
            for fut in concurrent.futures.as_completed(futs):
                idx = futs[fut]
                try:
                    day_results[idx] = fut.result() or []
                except Exception:
                    day_results[idx] = []

        merged: dict[str, dict[str, Any]] = {}
        for bars in day_results:
            for b in bars:
                merged[b["d"]] = b
        out = [merged[k] for k in sorted(merged.keys())]
        _TAIFEX_HIST_CACHE = (time.monotonic(), out)
        return out


def fetch_taifex_intraday_kline(
    interval_min: int = 5,
    spot_symbol: str | None = None,
    today_only: bool = False,
    include_night: bool = True,
) -> list[dict[str, Any]]:
    """Fetch official TAIFEX 1-minute OHLCV bars (multi-day ZIP history + live day/night session)."""
    tz_tw = dt.timezone(dt.timedelta(hours=8))
    now = dt.datetime.now(tz_tw)
    hhmm_now = now.hour * 100 + now.minute
    headers = {"User-Agent": "Mozilla/5.0", "Content-Type": "application/json"}
    cash_trade_date_str = _last_trading_date_str(is_fut=False)
    fut_trade_date_str = _last_trading_date_str(is_fut=True, include_night=include_night)
    fut_trade_date_obj = dt.datetime.strptime(fut_trade_date_str, "%Y/%m/%d").date()
    prev_fut_date_obj = dt.datetime.strptime(_prev_weekday_str(fut_trade_date_obj), "%Y/%m/%d").date()
    m_step = max(1, int(interval_min or 5))

    def _parse_cdate(raw_cdate: Any) -> dt.date | None:
        s = "".join(ch for ch in str(raw_cdate or "").strip() if ch.isdigit())
        if len(s) == 8:
            try:
                return dt.datetime.strptime(s, "%Y%m%d").date()
            except ValueError:
                return None
        return None

    if spot_symbol:
        buckets: dict[tuple[int, str], dict[str, Any]] = {}
        try:
            req2 = urllib.request.Request(
                "https://mis.taifex.com.tw/futures/api/getChartData1M",
                data=json.dumps({"SymbolID": spot_symbol}).encode("utf-8"),
                headers=headers,
            )
            d2 = json.loads(urllib.request.urlopen(req2, context=SSL_CTX, timeout=5).read().decode("utf-8", "replace"))
            rt_spot = d2.get("RtData", {})
            spot_cdate = _parse_cdate((rt_spot.get("Quote") or {}).get("CDate"))
            spot_date_str = spot_cdate.strftime("%Y/%m/%d") if spot_cdate else cash_trade_date_str
            for row in rt_spot.get("Ticks", []):
                if len(row) < 5:
                    continue
                t_str = str(row[0]).zfill(6)
                hh, mm = int(t_str[:2]), int(t_str[2:4])
                tot = hh * 60 + mm - 1
                if not (9 * 60 <= tot <= 13 * 60 + 34):
                    continue
                slot = (tot // m_step) * m_step
                bh, bm = divmod(slot, 60)
                key_str = f"{spot_date_str} {bh:02d}:{bm:02d}"
                o, h, l, c = float(row[1]), float(row[2]), float(row[3]), float(row[4])
                v = int(float(row[5] or 0)) if len(row) > 5 else 0
                bkey = (slot, key_str)
                if bkey not in buckets:
                    buckets[bkey] = {"date": key_str, "shortDate": f"{spot_date_str[5:]} {bh:02d}:{bm:02d}", "open": o, "high": h, "low": l, "close": c, "volume": v}
                else:
                    bk = buckets[bkey]
                    bk["high"] = max(bk["high"], h)
                    bk["low"] = min(bk["low"], l)
                    bk["close"] = c
                    bk["volume"] += v
            bars = [buckets[k] for k in sorted(buckets.keys())]
            for idx, b in enumerate(bars):
                b["prevClose"] = bars[idx - 1]["close"] if idx > 0 else b["open"]
            return bars
        except Exception:
            return []

    raw_1m: dict[str, dict[str, Any]] = {}
    if not today_only:
        for hb in fetch_taifex_historical_1m(days_back=45):
            if not include_night and hb.get("s") != "day":
                continue
            raw_1m[hb["d"]] = hb

    # 先套用夜盤(1)再套用日盤(0)，並嚴格採用 TAIFEX 官方 CDate 與「結束分→起始分(-1m)」對齊 XQ
    mkt_types = ("1", "0") if include_night else ("0",)
    for mkt_type in mkt_types:
        sym_id = None
        quote_cdate_raw = ""
        try:
            req = urllib.request.Request(
                "https://mis.taifex.com.tw/futures/api/getQuoteList",
                data=json.dumps({"MarketType": mkt_type, "SymbolType": "F", "KindID": "1", "CID": "TXF", "ExpireMonth": "", "RowSize": "全部"}).encode("utf-8"),
                headers=headers,
            )
            d = json.loads(urllib.request.urlopen(req, context=SSL_CTX, timeout=5).read().decode("utf-8", "replace"))
            for item in d.get("RtData", {}).get("QuoteList", []):
                sid = str(item.get("SymbolID", ""))
                if sid and not sid.endswith(("-P", "-S")) and item.get("CLastPrice"):
                    sym_id = sid
                    quote_cdate_raw = str(item.get("CDate") or "")
                    break
        except Exception:
            continue
        if not sym_id:
            continue

        try:
            req2 = urllib.request.Request(
                "https://mis.taifex.com.tw/futures/api/getChartData1M",
                data=json.dumps({"SymbolID": sym_id}).encode("utf-8"),
                headers=headers,
            )
            d2 = json.loads(urllib.request.urlopen(req2, context=SSL_CTX, timeout=6).read().decode("utf-8", "replace"))
            rt_data = d2.get("RtData", {})
            ticks = rt_data.get("Ticks", [])
            cdate_obj = _parse_cdate((rt_data.get("Quote") or {}).get("CDate")) or _parse_cdate(quote_cdate_raw)
        except Exception:
            continue

        if mkt_type == "1":
            if cdate_obj is None:
                cdate_obj = now.date() if hhmm_now >= 1430 else prev_fut_date_obj
            if cdate_obj == now.date() and hhmm_now < 1430:
                # 凌晨 00:00-05:00 或上午盤期間 (06:00-14:29)，TAIFEX 夜盤 API 仍回傳剛結束的昨晚夜盤，
                # 其 CDate 可能為今日（週一上午則回溯至週五夜盤起日），不可誤標為今日下午尚未開盤的夜盤
                if cdate_obj.weekday() == 0:
                    night_start_obj = cdate_obj - dt.timedelta(days=3)
                    night_next_obj = cdate_obj - dt.timedelta(days=2)
                else:
                    night_start_obj = cdate_obj - dt.timedelta(days=1)
                    night_next_obj = cdate_obj
            elif cdate_obj.weekday() == 5:
                # 週五夜盤延續至週六凌晨 05:00，若 CDate 為週六則起日為週五
                night_start_obj = cdate_obj - dt.timedelta(days=1)
                night_next_obj = cdate_obj
            else:
                night_start_obj = cdate_obj
                night_next_obj = cdate_obj + dt.timedelta(days=1)
            night_start_str = night_start_obj.strftime("%Y/%m/%d")
            night_next_str = night_next_obj.strftime("%Y/%m/%d")
        else:
            day_date_obj = cdate_obj or fut_trade_date_obj
            day_date_str = day_date_obj.strftime("%Y/%m/%d")

        for row in ticks:
            if len(row) < 6:
                continue
            t_str = str(row[0]).zfill(6)
            hh, mm = int(t_str[:2]), int(t_str[2:4])
            raw_tot = hh * 60 + mm
            if mkt_type == "1":
                # 過濾晚上 15:00 後仍殘留的當日凌晨舊盤尾巴
                if raw_tot <= 300 and hhmm_now >= 1400 and night_start_obj == now.date():
                    continue
                if raw_tot == 0 or raw_tot == 24 * 60:
                    date_str, bh, bm = night_start_str, 23, 59
                elif 1 <= raw_tot <= 300:
                    bh, bm = divmod(raw_tot - 1, 60)
                    date_str = night_next_str
                elif 15 * 60 + 1 <= raw_tot <= 24 * 60 - 1:
                    bh, bm = divmod(raw_tot - 1, 60)
                    date_str = night_start_str
                else:
                    continue
            else:
                # 日盤 08:46..13:45 (結束分) 對應起始分 08:45..13:44
                tot = raw_tot - 1
                if not (8 * 60 + 45 <= tot <= 13 * 60 + 44):
                    continue
                bh, bm = divmod(tot, 60)
                date_str = day_date_str

            key_str = f"{date_str} {bh:02d}:{bm:02d}"
            o, h, l, c, v = float(row[1]), float(row[2]), float(row[3]), float(row[4]), int(float(row[5] or 0))
            raw_1m[key_str] = {
                "d": key_str,
                "o": o,
                "h": h,
                "l": l,
                "c": c,
                "v": v,
                "s": "day" if mkt_type == "0" else "night",
            }

    if not raw_1m:
        return []

    agg_buckets: dict[str, dict[str, Any]] = {}
    for k in sorted(raw_1m.keys()):
        b = raw_1m[k]
        date_part, hm_part = b["d"].split(" ", 1)
        hh, mm = int(hm_part[:2]), int(hm_part[3:5])
        tot = hh * 60 + mm
        slot = _fut_minute_slot(tot, m_step)
        bh, bm = divmod(slot, 60)
        bkey = f"{date_part} {bh:02d}:{bm:02d}"
        cur = agg_buckets.get(bkey)
        if cur is None:
            agg_buckets[bkey] = {
                "date": bkey,
                "shortDate": f"{date_part[5:]} {bh:02d}:{bm:02d}",
                "open": b["o"],
                "high": b["h"],
                "low": b["l"],
                "close": b["c"],
                "volume": b["v"],
                "session": b.get("s", "day"),
            }
        else:
            if b["h"] > cur["high"]:
                cur["high"] = b["h"]
            if b["l"] < cur["low"]:
                cur["low"] = b["l"]
            cur["close"] = b["c"]
            cur["volume"] += b["v"]

    bars = [agg_buckets[k] for k in sorted(agg_buckets.keys())]
    if m_step == 1 and not today_only and len(bars) > 12000:
        bars = bars[-12000:]
    for idx, b in enumerate(bars):
        b["prevClose"] = bars[idx - 1]["close"] if idx > 0 else b["open"]
    return bars


def _poll_dde_once(
    dde_client: Win32DDEClient,
    store: LiveQuoteStore,
    now_iso: str,
    was_dde_connected: bool,
    focus_only: bool = False,
) -> tuple[bool, bool]:
    if not dde_client.hconv and dde_client.connect(store.dde_services, store.dde_topic):
        print(f"[DDE] Connected to {dde_client.service_name}|{store.dde_topic}", file=sys.stderr)

    if not dde_client.hconv:
        return False, was_dde_connected

    fetched_any = False
    cash_trade_date = _last_trading_date_str(is_fut=False)
    fut_full_trade_date = _last_trading_date_str(is_fut=True, include_night=True)
    fut_day_trade_date = _last_trading_date_str(is_fut=True, include_night=False)
    all_stocks = store.get_stocks()
    dde_eligible = [s for s in all_stocks if s.get("market") != "global"]
    if focus_only:
        target_stocks = [s for s in dde_eligible if s["code"] == store.focus_code][:1]
        if not target_stocks:
            target_stocks = dde_eligible[:1]
    else:
        # 切片輪詢：每次必含目前主圖焦點股 (focus_code)，背景股僅輪詢 6 檔，避免 50+ 檔一次同步 DDE 阻塞焦點股 K 棒數秒
        focus_items = [s for s in dde_eligible if s["code"] == store.focus_code][:1]
        bg_items = [s for s in dde_eligible if s["code"] != store.focus_code]
        bg_batch_size = 6
        if len(bg_items) <= bg_batch_size:
            target_stocks = focus_items + bg_items
        else:
            offset = int(getattr(store, "_dde_bg_offset", 0)) % len(bg_items)
            sliced = [bg_items[(offset + i) % len(bg_items)] for i in range(bg_batch_size)]
            setattr(store, "_dde_bg_offset", (offset + bg_batch_size) % len(bg_items))
            target_stocks = focus_items + sliced
    if not target_stocks:
        target_stocks = dde_eligible[:3]
    for stock in target_stocks:
        code = stock["code"]
        mkt = stock.get("market")
        if mkt == "global":
            continue
        if mkt == "idx" or code.upper() in {"TAIEX", "TPEX", "^TWII"}:
            candidates = ["OTC.TW", "TW01.TW"] if code.upper() == "TPEX" else ["TSE.TW", "TW00.TW"]
            prefix = candidates[0]
            p_val = None
            for cand in candidates:
                p_val = request_first_float(dde_client, cand, ["Price", "Last", "ID,Price", "成交"])
                if p_val is not None:
                    prefix = cand
                    break
        elif mkt == "fut" or "*" in code or code.upper().startswith("FITX"):
            prefix = f"{code}.TF"
            p_val = request_first_float(dde_client, prefix, ["Price", "Last", "ID,Price", "成交"])
            if p_val is None:
                prefix = code
                p_val = request_first_float(dde_client, prefix, ["Price", "Last", "ID,Price", "成交"])
        else:
            # XQ uses `.TW` for ALL Taiwan equities including OTC (verified in SymbolList.xml).
            # Request `.TW` first and only fall back to `.TWO` if `.TW` returns nothing.
            prefix = f"{code}.TW"
            p_val = request_first_float(dde_client, prefix, ["Price", "Last", "ID,Price", "成交"])
            if p_val is None and mkt == "otc":
                prefix = f"{code}.TWO"
                p_val = request_first_float(dde_client, prefix, ["Price", "Last", "ID,Price", "成交"])
        if p_val is None:
            continue
        fetched_any = True
        is_fut_item = mkt == "fut" or "*" in code or code.upper().startswith("FITX")
        q_date = (fut_full_trade_date if _is_fut_full_session(code) else fut_day_trade_date) if is_fut_item else cash_trade_date
        with store.lock:
            prev_q = store.quotes.get(code)
            same_day_prev = dict(prev_q) if (prev_q and prev_q.get("date") == q_date) else None

        raw_o = request_first_float(dde_client, prefix, ["Open", "DailyOpen", "開盤"])
        raw_h = request_first_float(dde_client, prefix, ["High", "DailyHigh", "最高"])
        raw_l = request_first_float(dde_client, prefix, ["Low", "DailyLow", "最低"])
        raw_y = request_first_float(dde_client, prefix, ["PreClose", "RefPrice", "參考價"])
        raw_v = request_first_float(dde_client, prefix, ["TotalVolume", "DailyVolume", "總量"])
        amt_val = request_first_float(dde_client, prefix, ["TotalAmount", "Amount", "DailyAmount", "成交金額", "成交值"])
        bid_val = request_first_float(dde_client, prefix, ["Bid", "買進"])
        ask_val = request_first_float(dde_client, prefix, ["Ask", "賣出"])

        prev_o = same_day_prev.get("open") if same_day_prev else None
        prev_h = same_day_prev.get("high") if same_day_prev else None
        prev_l = same_day_prev.get("low") if same_day_prev else None
        prev_y = same_day_prev.get("prevClose") if same_day_prev else None
        prev_v = same_day_prev.get("volume") if same_day_prev else None

        o_val = raw_o if (raw_o is not None and raw_o > 0) else (prev_o if (prev_o is not None and prev_o > 0) else p_val)
        h_base = raw_h if (raw_h is not None and raw_h > 0) else (prev_h if (prev_h is not None and prev_h > 0) else p_val)
        l_base = raw_l if (raw_l is not None and raw_l > 0) else (prev_l if (prev_l is not None and prev_l > 0) else p_val)
        h_val = max(h_base, o_val, p_val)
        l_val = min(l_base, o_val, p_val)
        y_val = raw_y if (raw_y is not None and raw_y > 0) else (prev_y if (prev_y is not None and prev_y > 0) else o_val)
        v_val = raw_v if (raw_v is not None and raw_v >= 0) else (prev_v if (prev_v is not None and prev_v >= 0) else 0)
        if amt_val is None and same_day_prev is not None:
            amt_val = same_day_prev.get("amount")

        q = {
            "code": code,
            "name": stock["name"],
            "price": p_val,
            "open": o_val,
            "high": h_val,
            "low": l_val,
            "prevClose": y_val,
            "volume": int(round(v_val)),
            "amount": amt_val,
            "bid": bid_val,
            "ask": ask_val,
            "time": dt.datetime.now(dt.timezone(dt.timedelta(hours=8))).strftime("%H:%M:%S"),
            "date": q_date,
            "source": "xq_dde",
        }
        with store.lock:
            prev_valid_q = store.quotes.get(code)
        ok_q, _reason_q, clean_q = ingest_live_quote(
            code=code,
            quote=q,
            market=str(mkt or ""),
            prev_valid=prev_valid_q,
        )
        if ok_q and clean_q is not None:
            with store.lock:
                store.quotes[code] = clean_q
                store.record_tick(code, clean_q)

    if fetched_any:
        dde_client.pump_messages()
        if not was_dde_connected:
            print(f"[DDE] Streaming live XQ quotes from {dde_client.service_name}|{store.dde_topic}", file=sys.stderr)
        with store.lock:
            store.status.update(
                {
                    "ddeConnected": True,
                    "ddeService": dde_client.service_name,
                    "activeSource": "xq_dde",
                    "lastError": None,
                    "updatedAt": now_iso,
                }
            )
        store.notify()
        return True, True

    if was_dde_connected:
        print("[DDE] Connected but no quote fields returned; disconnecting", file=sys.stderr)
    dde_client.pump_messages()
    dde_client.disconnect()
    return False, False


def _poll_dde_visible_batch(
    dde_client: Win32DDEClient,
    store: LiveQuoteStore,
    now_iso: str,
    batch_size: int = 12,
) -> bool:
    """Ultra-lightweight 2-3 field DDE poll for currently visible right-panel rows (~30ms per 12 stocks)."""
    if not dde_client.hconv:
        return False
    _ver, vis_all = store.get_visible_stocks()
    vis_list = [s for s in vis_all if s["code"] != store.focus_code and s.get("market") != "global"]
    if not vis_list:
        return False

    if len(vis_list) <= batch_size:
        batch = vis_list
    else:
        offset = int(getattr(store, "_dde_vis_offset", 0)) % len(vis_list)
        batch = [vis_list[(offset + i) % len(vis_list)] for i in range(batch_size)]
        setattr(store, "_dde_vis_offset", (offset + batch_size) % len(vis_list))

    cash_trade_date = _last_trading_date_str(is_fut=False)
    fut_full_trade_date = _last_trading_date_str(is_fut=True, include_night=True)
    fut_day_trade_date = _last_trading_date_str(is_fut=True, include_night=False)
    now_hhmmss = dt.datetime.now(dt.timezone(dt.timedelta(hours=8))).strftime("%H:%M:%S")
    fetched_any = False

    for stock in batch:
        code = stock["code"]
        mkt = stock.get("market", "tse")
        if mkt == "idx" or code.upper() in {"TAIEX", "TPEX", "^TWII"}:
            prefix = "OTC.TW" if code.upper() == "TPEX" else "TSE.TW"
            p_val = request_first_float(dde_client, prefix, ["Price", "Last", "ID,Price", "成交"])
        elif mkt == "fut" or "*" in code or code.upper().startswith("FITX"):
            prefix = f"{code}.TF"
            p_val = request_first_float(dde_client, prefix, ["Price", "Last", "ID,Price", "成交"])
            if p_val is None:
                prefix = code
                p_val = request_first_float(dde_client, prefix, ["Price", "Last", "ID,Price", "成交"])
        else:
            prefix = f"{code}.TW"
            p_val = request_first_float(dde_client, prefix, ["Price", "Last", "ID,Price", "成交"])
            if p_val is None and mkt == "otc":
                prefix = f"{code}.TWO"
                p_val = request_first_float(dde_client, prefix, ["Price", "Last", "ID,Price", "成交"])
        if p_val is None or p_val <= 0:
            continue
        fetched_any = True

        with store.lock:
            prev_q = store.quotes.get(code)
        is_fut = mkt == "fut" or "*" in code or code.upper().startswith("FITX")
        q_date = (fut_full_trade_date if _is_fut_full_session(code) else fut_day_trade_date) if is_fut else cash_trade_date
        same_day_prev = prev_q if (prev_q and str(prev_q.get("date") or "") == q_date) else None

        # PreClose 當日僅需抓取一次並快取，後續只讀 Price + TotalVolume（每檔 2 次 DDE ≈ 2~4ms）
        prev_y = float(same_day_prev.get("prevClose") or 0) if same_day_prev else 0.0
        if prev_y > 0:
            y_val = prev_y
        else:
            raw_y = request_first_float(dde_client, prefix, ["PreClose", "Yesterday", "RefPrice", "昨收"])
            y_val = raw_y if (raw_y is not None and raw_y > 0) else p_val

        raw_v = request_first_float(dde_client, prefix, ["TotalVolume", "Volume", "總量"])
        prev_v = float(same_day_prev.get("volume") or 0) if same_day_prev else 0.0
        v_val = raw_v if (raw_v is not None and raw_v >= 0) else prev_v

        o_val = float(same_day_prev.get("open") or p_val) if same_day_prev else p_val
        h_val = max(float(same_day_prev.get("high") or p_val) if same_day_prev else p_val, o_val, p_val)
        l_val = min(float(same_day_prev.get("low") or p_val) if same_day_prev else p_val, o_val, p_val)

        q = {
            "code": code,
            "name": (prev_q.get("name") if prev_q else None) or stock.get("name") or code,
            "price": p_val,
            "open": o_val,
            "high": h_val,
            "low": l_val,
            "prevClose": y_val,
            "volume": int(round(v_val)),
            "amount": same_day_prev.get("amount") if same_day_prev else None,
            "bid": same_day_prev.get("bid") if same_day_prev else None,
            "ask": same_day_prev.get("ask") if same_day_prev else None,
            "time": now_hhmmss,
            "date": q_date,
            "source": "xq_dde",
        }
        ok_q, _reason_q, clean_q = ingest_live_quote(
            code=code,
            quote=q,
            market=str(mkt or ""),
            prev_valid=prev_q,
        )
        if ok_q and clean_q is not None:
            with store.lock:
                store.quotes[code] = clean_q

    if fetched_any:
        dde_client.pump_messages()
        with store.lock:
            store.status["updatedAt"] = now_iso
    return fetched_any


def _poll_mis_once(store: LiveQuoteStore, now_iso: str, only_missing_codes: set[str] | None = None) -> None:
    """Multi-tier automatic live fallback (P2 cnyes / TAIFEX / Official MIS -> P3 Yahoo v8).

    Covers Taiwan equities, indices, TAIFEX day/night futures (FITXN*1 / FITX*1), AND global/US symbols
    so quotes NEVER freeze when XQ DDE is offline or does not carry a symbol.
    """
    try:
        all_stocks = store.get_stocks()
        focus = store.focus_code
        ordered_stocks = [s for s in all_stocks if s["code"] == focus] + [
            s for s in all_stocks if s["code"] != focus
        ]
        if only_missing_codes is not None:
            ordered_stocks = [s for s in ordered_stocks if s["code"] in only_missing_codes]
        if not ordered_stocks:
            return

        tw_symbols: list[tuple[str, str]] = []
        fut_codes: list[str] = []
        global_symbols: list[tuple[str, str]] = []
        for s in ordered_stocks:
            code = s["code"]
            mkt = resolve_symbol_market(code, s.get("market", ""))
            if mkt == "fut":
                fut_codes.append(code)
            elif mkt == "global":
                global_symbols.append((code, "global"))
            else:
                tw_symbols.append((code, mkt))

        # P2 Futures: Official TAIFEX real-time (day + night) + cnyes TWF:TXF:FUTURES backup
        fetched_taifex = fetch_taifex_live_futures(fut_codes) if fut_codes else {}
        cnyes_req: list[tuple[str, str]] = list(global_symbols)
        for fc in fut_codes:
            if fc not in fetched_taifex:
                cnyes_req.append((fc, "fut"))
        cnyes_req.extend(tw_symbols[:20])

        # P2 cnyes (鉅亨網): fast single-batch live quotes for global indices, US stocks, TW stocks/indices, TXF
        fetched_cnyes = fetch_cnyes_live_batch(cnyes_req, ttl_sec=3.0) if cnyes_req else {}

        # P2 Official TWSE/TPEx MIS for TW stocks/indices
        fetched_mis = fetch_mis_batch_quotes(tw_symbols) if tw_symbols else {}

        # P3 Yahoo v8 live fallback for any symbols still missing or stale
        fetched_yf: dict[str, dict[str, Any]] = {}
        tw_today = dt.datetime.now(dt.timezone(dt.timedelta(hours=8))).strftime("%Y/%m/%d")
        missing_yf: list[tuple[str, str]] = []
        for c, m in global_symbols:
            if c not in fetched_cnyes:
                missing_yf.append((c, m))
        if _is_market_open_tw():
            for c, m in tw_symbols:
                has_fresh_cnyes = c in fetched_cnyes and str(fetched_cnyes[c].get("date") or "") >= tw_today
                has_fresh_mis = c in fetched_mis and str(fetched_mis[c].get("date") or "") >= tw_today
                if not has_fresh_cnyes and not has_fresh_mis:
                    missing_yf.append((c, m))
        if missing_yf:
            fetched_yf = fetch_yahoo_live_batch(missing_yf[:20], require_today_date=None, max_workers=6)

        updated = False
        used_sources: set[str] = set()
        in_premarket_cash = is_premarket_tw_cash()
        for s in ordered_stocks:
            code = s["code"]
            mkt = resolve_symbol_market(code, s.get("market", ""))
            if mkt == "fut":
                cands = [fetched_taifex.get(code), fetched_cnyes.get(code)]
            elif mkt == "global":
                cands = [fetched_cnyes.get(code), fetched_yf.get(code)]
            elif in_premarket_cash:
                cands = [fetched_mis.get(code), fetched_cnyes.get(code), fetched_yf.get(code)]
            else:
                cands = [fetched_cnyes.get(code), fetched_mis.get(code), fetched_yf.get(code)]
            if not any(cands):
                continue
            with store.lock:
                prev_q = store.quotes.get(code)
            verified = resolve_quote(
                code,
                mkt,
                cands,
                prev_valid=prev_q,
                allow_xq_failover=(only_missing_codes is None),
            )
            if verified is not None:
                v_src = str(verified.get("source") or "")
                if v_src != "xq_dde":
                    with store.lock:
                        store.quotes[code] = verified
                        store.record_tick(code, verified)
                    used_sources.add(v_src or "cnyes_live")
                    updated = True

        if updated and only_missing_codes is None:
            if "cnyes_live" in used_sources or "cnyes_global" in used_sources:
                active_src = "cnyes_live"
                err_msg = "未偵測到 XQ DDE，已自動切換 P2 鉅亨網／期交所／官方MIS 即時串流"
            elif "taifex" in used_sources:
                active_src = "taifex"
                err_msg = "未偵測到 XQ DDE，已自動切換 P2 期交所 TAIFEX 即時報價"
            elif "twse_mis" in used_sources:
                active_src = "twse_mis"
                err_msg = "未偵測到 XQ DDE，已自動切換 P2 TWSE/TPEx 官方MIS 即時報價"
            else:
                active_src = "yahoo_live"
                err_msg = "未偵測到 XQ DDE，已自動切換 P3 Yahoo Finance 即時備援"
            with store.lock:
                store.status.update(
                    {
                        "activeSource": active_src,
                        "lastError": err_msg,
                        "updatedAt": now_iso,
                    }
                )
            store.notify()
        elif updated:
            store.notify()
    except Exception as err:  # noqa: BLE001
        if only_missing_codes is None:
            with store.lock:
                store.status["activeSource"] = "none"
                store.status["lastError"] = f"XQ DDE 未連線；備援來源讀取失敗: {err}"
                store.status["updatedAt"] = now_iso


def _fetch_single_mis_quote(code: str, market: str = "tse") -> dict[str, Any] | None:
    """Fetch a single TWSE/TPEx stock or index real-time quote from unified MIS service."""
    c = str(code or "").strip()
    if not c:
        return None
    res = fetch_mis_batch_quotes([(c, resolve_symbol_market(c, market))])
    return res.get(c) or res.get(c.upper())


def _merge_today_live_bar(
    payload: dict[str, Any], code: str, market: str, store: LiveQuoteStore
) -> dict[str, Any]:
    """Ensure today's live K-bar from DDE/MIS is merged into historical daily klineData."""
    kd = payload.get("klineData")
    if not isinstance(kd, list) or not kd:
        return payload
    cu = str(code or "").strip().upper()
    is_global = market == "global" or (
        cu not in {"TAIEX", "TPEX", "^TWII"}
        and not ("*" in cu or cu.startswith("FITX"))
        and (cu.startswith("^") or "=" in cu or "-USD" in cu or bool(re.fullmatch(r"[A-Z]{1,5}(?:\.[A-Z])?", cu)))
    )
    if is_global:
        return payload

    is_fut = market == "fut" or "*" in code or cu.startswith("FITX")
    is_fut_full = _is_fut_full_session(code) if is_fut else False
    trade_date = _last_trading_date_str(is_fut=is_fut, include_night=is_fut_full)
    with store.lock:
        raw_q = store.quotes.get(code)
        store_q = dict(raw_q) if raw_q else None

    cands: list[dict[str, Any] | None] = [store_q]
    if is_fut and (store_q is None or store_q.get("source") == "local_cache" or str(store_q.get("date") or "") < trade_date):
        tfx_res = fetch_taifex_live_futures([code])
        if code in tfx_res:
            cands.append(tfx_res[code])
        cny_res = fetch_cnyes_live_batch([(code, "fut")])
        if code in cny_res:
            cands.append(cny_res[code])
    elif (store_q is None or str(store_q.get("date") or "") < trade_date) and not is_fut and str(kd[-1].get("date", "")) < trade_date:
        tz_tw = dt.timezone(dt.timedelta(hours=8))
        now_tw = dt.datetime.now(tz_tw)
        if now_tw.weekday() < 5 and (now_tw.hour * 100 + now_tw.minute) >= 900:
            cny_res = fetch_cnyes_live_batch([(code, market)])
            if code in cny_res:
                cands.append(cny_res[code])
            else:
                fetched_q = _fetch_single_mis_quote(code, market)
                if fetched_q is not None:
                    cands.append(fetched_q)
                else:
                    yf_res = fetch_yahoo_live_batch([(code, market)], require_today_date=trade_date, max_workers=2)
                    if code in yf_res:
                        cands.append(yf_res[code])

    q = resolve_quote(code, market, cands, prev_valid=store_q)
    if q is not None and store_q is None:
        with store.lock:
            if code not in store.quotes:
                store.quotes[code] = q

    if not q:
        return payload
    q_date = str(q.get("date") or "").strip()
    price = q.get("price")
    if not q_date or price is None:
        return payload
    try:
        price_f = float(price)
        q_dt = dt.datetime.strptime(q_date, "%Y/%m/%d").date()
    except Exception:  # noqa: BLE001
        return payload
    if price_f <= 0 or q_dt.weekday() >= 5:
        return payload

    is_idx = market == "idx" or cu in {"TAIEX", "TPEX", "^TWII"}
    vol = int(round(float(q.get("volume") or 0)))
    if not (vol > 0 or is_idx):
        return payload

    # XQ DDE 指數 (TSE.TW / OTC.TW) 的 TotalVolume 單位為「萬元」，不可寫入張數欄位 volume，應換算為元寫入 amount
    idx_live_amt = 0
    if is_idx:
        raw_q_amt = q.get("amount")
        if raw_q_amt is not None and float(raw_q_amt or 0) > 0:
            idx_live_amt = int(round(float(raw_q_amt)))
        elif vol > 0:
            idx_live_amt = int(round(vol * 10000))

    o = float(q.get("open") or price_f)
    c = price_f
    h = max(float(q.get("high") or price_f), o, c)
    l = min(float(q.get("low") or price_f), o, c)

    new_kd = list(kd)
    last = dict(new_kd[-1])
    last_date = str(last.get("date", ""))

    if q_date == last_date:
        existing_o = float(last.get("open") or 0)
        keep_open = existing_o if (existing_o > 0 and round(o, 2) == round(c, 2)) else round(o, 2)
        last["open"] = keep_open
        last["high"] = round(max(float(last.get("high") or h), h), 2)
        last["low"] = round(min(float(last.get("low") or l), l), 2)
        last["close"] = round(c, 2)
        last["adjOpen"] = last["open"]
        last["adjHigh"] = last["high"]
        last["adjLow"] = last["low"]
        last["adjClose"] = last["close"]
        if is_idx:
            if idx_live_amt > 0:
                last["amount"] = max(int(last.get("amount") or 0), idx_live_amt)
        else:
            last["volume"] = max(int(last.get("volume") or 0), vol)
            if q.get("amount") is not None and float(q.get("amount") or 0) > 0:
                last["amount"] = max(int(last.get("amount") or 0), int(round(float(q.get("amount")))))
            elif not int(last.get("amount") or 0) and not is_fut and last["volume"] > 0:
                last["amount"] = int(round(last["close"] * last["volume"] * 1000))
        if is_fut and q.get("prevClose") is not None and float(q.get("prevClose") or 0) > 0:
            pc_live = round(float(q["prevClose"]), 2)
            last["prevClose"] = pc_live
            last["adjPrevClose"] = pc_live
        new_kd[-1] = last
        return {**payload, "klineData": new_kd}

    if q_date > last_date:
        last_o = round(float(last.get("open") or 0), 2)
        last_h = round(float(last.get("high") or 0), 2)
        last_l = round(float(last.get("low") or 0), 2)
        last_c = round(float(last.get("close") or 0), 2)
        last_pc = round(float(last.get("prevClose") or 0), 2)
        q_pc = round(float(q.get("prevClose") or 0), 2)
        same_ohlc = (
            abs(round(o, 2) - last_o) < 1e-4
            and abs(round(h, 2) - last_h) < 1e-4
            and abs(round(l, 2) - last_l) < 1e-4
            and abs(round(c, 2) - last_c) < 1e-4
        )
        stale_prev_close = (
            q_pc > 0
            and last_pc > 0
            and abs(q_pc - last_pc) < 1e-4
            and abs(q_pc - last_c) > 1e-4
        )
        if same_ohlc or stale_prev_close:
            return payload
        # 若期貨下午盤已開盤（q_date 為次一營業日 T+1），但 FinMind 尚未發布剛收盤之 T 日線，
        # 以 TAIFEX 官方 1 分 K 補齊 T 日完整日棒，避免跨盤日中間漏掉一根日 K
        if is_fut:
            prev_wd = _prev_weekday_str(q_dt)
            if last_date < prev_wd:
                try:
                    t_day_obj = dt.datetime.strptime(prev_wd, "%Y/%m/%d").date()
                    prev_night_start_str = (
                        (t_day_obj - dt.timedelta(days=3)).strftime("%Y/%m/%d")
                        if t_day_obj.weekday() == 0
                        else (t_day_obj - dt.timedelta(days=1)).strftime("%Y/%m/%d")
                    )
                    prev_night_next_str = (
                        (t_day_obj - dt.timedelta(days=2)).strftime("%Y/%m/%d")
                        if t_day_obj.weekday() == 0
                        else prev_wd
                    )
                    intra_1m = fetch_taifex_intraday_kline(interval_min=1, today_only=False, include_night=is_fut_full)
                    t_bars: list[dict[str, Any]] = []
                    for mb in intra_1m:
                        md = str(mb.get("date") or "")
                        if len(md) < 16:
                            continue
                        d_p, hm_p = md[:10], md[11:16]
                        if d_p == prev_wd and "08:45" <= hm_p <= "13:45":
                            t_bars.append(mb)
                        elif is_fut_full and (
                            (d_p == prev_night_start_str and hm_p >= "15:00")
                            or (d_p == prev_night_next_str and hm_p <= "05:00")
                        ):
                            t_bars.append(mb)
                    if t_bars:
                        t_o = round(float(t_bars[0]["open"]), 2)
                        t_h = round(max(float(x["high"]) for x in t_bars), 2)
                        t_l = round(min(float(x["low"]) for x in t_bars), 2)
                        t_c = round(float(t_bars[-1]["close"]), 2)
                        t_v = sum(int(x.get("volume") or 0) for x in t_bars)
                        t_pc = round(float(last.get("settlement") or last.get("close") or t_o), 2)
                        t_settle = round(float(q.get("prevClose") or t_c), 2)
                        new_kd.append(
                            {
                                "date": prev_wd,
                                "shortDate": prev_wd[5:],
                                "open": t_o,
                                "high": t_h,
                                "low": t_l,
                                "close": t_c,
                                "adjOpen": t_o,
                                "adjHigh": t_h,
                                "adjLow": t_l,
                                "adjClose": t_c,
                                "settlement": t_settle,
                                "volume": t_v,
                                "amount": 0,
                                "prevClose": t_pc,
                                "adjPrevClose": t_pc,
                            }
                        )
                        last = new_kd[-1]
                        last_date = prev_wd
                except Exception:
                    pass
        prev_c = round(float(q.get("prevClose") or last.get("settlement") or last.get("close") or c), 2)
        ro, rh, rl, rc = round(o, 2), round(h, 2), round(l, 2), round(c, 2)
        if is_idx:
            bar_vol = 0
            amt = idx_live_amt
        else:
            bar_vol = vol
            amt = q.get("amount")
            if amt is None:
                amt = int(round(rc * vol * 1000)) if not is_fut else 0
        new_kd.append(
            {
                "date": q_date,
                "shortDate": q_date[5:],
                "open": ro,
                "high": rh,
                "low": rl,
                "close": rc,
                "adjOpen": ro,
                "adjHigh": rh,
                "adjLow": rl,
                "adjClose": rc,
                "volume": bar_vol,
                "amount": amt,
                "prevClose": prev_c,
                "adjPrevClose": prev_c,
            }
        )
        return {**payload, "klineData": new_kd}

    return payload


def run_dde_worker(services: list[str], topic: str, interval_sec: float) -> None:
    """Isolated DDEML worker process: streams JSON quote snapshots on stdout."""
    cfg = json.loads(CONFIG_PATH.read_text(encoding="utf-8"))
    store = LiveQuoteStore(
        stocks=cfg["stocks"],
        dde_services=services,
        dde_topic=topic,
        enable_mis_fallback=False,
    )
    stop_event = threading.Event()

    def _stdin_reader() -> None:
        try:
            for line in sys.stdin:
                line = line.strip()
                if not line:
                    continue
                cmd = json.loads(line)
                if cmd.get("cmd") == "subscribe":
                    store.ensure_subscribed(cmd["code"], cmd.get("market", "tse"), cmd.get("name", ""))
                elif cmd.get("cmd") == "set_visible":
                    store.set_visible_stocks(cmd.get("items") or [])
        except Exception:
            pass
        finally:
            stop_event.set()

    threading.Thread(target=_stdin_reader, daemon=True).start()
    dde_client = Win32DDEClient()
    last_full_ts = 0.0
    last_vis_ts = 0.0
    was_connected = False
    try:
        while not stop_event.is_set():
            is_open = _is_market_open_tw()
            now_mono = time.monotonic()
            now_iso = dt.datetime.now(dt.timezone(dt.timedelta(hours=8))).isoformat(timespec="seconds")
            do_full = (now_mono - last_full_ts) >= (1.5 if is_open else 6.0)
            ok, was_connected = _poll_dde_once(
                dde_client, store, now_iso, was_connected, focus_only=not do_full
            )
            if ok:
                if do_full:
                    last_full_ts = now_mono
                if is_open and not do_full and (now_mono - last_vis_ts) >= 0.40:
                    last_vis_ts = now_mono
                    _poll_dde_visible_batch(dde_client, store, now_iso, batch_size=12)
                snap = store.snapshot()
                sys.stdout.write(json.dumps({"type": "dde_ok", "status": snap["status"], "quotes": snap["quotes"]}, ensure_ascii=False) + "\n")
                sys.stdout.flush()
            else:
                sys.stdout.write(json.dumps({"type": "dde_miss"}, ensure_ascii=False) + "\n")
                sys.stdout.flush()
            sleep_sec = 0.15 if is_open else max(2.5, interval_sec)
            if store.focus_event.wait(timeout=sleep_sec):
                store.focus_event.clear()
    finally:
        dde_client.close()


def poll_dde_and_mis(store: LiveQuoteStore, stop_event: threading.Event, interval_sec: float) -> None:
    if sys.platform == "win32":
        last_mis_ts = 0.0
        last_dde_ok_ts = 0.0
        last_focus = store.focus_code
        last_vis_ver = -1
        known_codes = {s["code"] for s in store.get_stocks()}
        worker: subprocess.Popen[str] | None = None
        worker_lock = threading.Lock()

        def _spawn_worker() -> subprocess.Popen[str]:
            flags = getattr(subprocess, "CREATE_NO_WINDOW", 0)
            cmd = [
                sys.executable,
                str(Path(__file__).resolve()),
                "--dde-worker",
                "--services",
                ",".join(store.dde_services),
                "--topic",
                store.dde_topic,
                "--interval",
                str(interval_sec),
            ]
            proc = subprocess.Popen(
                cmd,
                stdin=subprocess.PIPE,
                stdout=subprocess.PIPE,
                stderr=subprocess.DEVNULL,
                text=True,
                encoding="utf-8",
                errors="replace",
                bufsize=1,
                creationflags=flags,
            )
            # Sync any dynamically subscribed stocks to new worker
            with store.lock:
                cur_stocks = list(store.stocks)
                cur_focus = store.focus_code
            if proc.stdin:
                for s in cur_stocks:
                    if s["code"] != cur_focus:
                        proc.stdin.write(json.dumps({"cmd": "subscribe", "code": s["code"], "market": s.get("market", "tse"), "name": s.get("name", "")}, ensure_ascii=False) + "\n")
                f_info = next((s for s in cur_stocks if s["code"] == cur_focus), None)
                if f_info:
                    proc.stdin.write(json.dumps({"cmd": "subscribe", "code": f_info["code"], "market": f_info.get("market", "tse"), "name": f_info.get("name", "")}, ensure_ascii=False) + "\n")
                proc.stdin.flush()
            return proc

        def _reader_loop() -> None:
            nonlocal worker, last_dde_ok_ts
            last_notify_ts = 0.0
            while not stop_event.is_set():
                try:
                    with worker_lock:
                        if worker is None or worker.poll() is not None:
                            worker = _spawn_worker()
                        proc = worker
                    if not proc.stdout:
                        stop_event.wait(0.5)
                        continue
                    line = proc.stdout.readline()
                    if not line:
                        with worker_lock:
                            if worker is proc:
                                try:
                                    proc.kill()
                                except Exception:
                                    pass
                                worker = None
                        stop_event.wait(0.5)
                        continue
                    msg = json.loads(line)
                    if msg.get("type") == "dde_ok":
                        now_mono = time.monotonic()
                        last_dde_ok_ts = now_mono
                        focus_changed = False
                        trade_changed = False
                        book_changed = False
                        with store.lock:
                            cur_focus_code = store.focus_code
                            for code, q in msg.get("quotes", {}).items():
                                prev_q = store.quotes.get(code)
                                ok_q, _r, clean_q = ingest_live_quote(
                                    code=code,
                                    quote=q,
                                    market=resolve_symbol_market(code, str((q or {}).get("market") or "")),
                                    prev_valid=prev_q,
                                )
                                if ok_q and clean_q is not None:
                                    if (
                                        not prev_q
                                        or prev_q.get("price") != clean_q.get("price")
                                        or prev_q.get("volume") != clean_q.get("volume")
                                        or prev_q.get("high") != clean_q.get("high")
                                        or prev_q.get("low") != clean_q.get("low")
                                        or prev_q.get("open") != clean_q.get("open")
                                        or prev_q.get("date") != clean_q.get("date")
                                    ):
                                        trade_changed = True
                                        if code == cur_focus_code:
                                            focus_changed = True
                                    elif (
                                        prev_q.get("bid") != clean_q.get("bid")
                                        or prev_q.get("ask") != clean_q.get("ask")
                                    ):
                                        book_changed = True
                                    store.quotes[code] = clean_q
                                    store.record_tick(code, clean_q)
                            st = msg.get("status", {})
                            for k in ("ddeConnected", "ddeService", "activeSource", "lastError"):
                                if k in st and store.status.get(k) != st[k]:
                                    trade_changed = True
                                    store.status[k] = st[k]
                            if "updatedAt" in st:
                                store.status["updatedAt"] = st["updatedAt"]
                        # 主圖焦點股價量異動採 >=0.12s 極速推送，其餘背景股 >=0.35s、五檔微跳 >=1.0s、心跳 2.0s
                        elapsed = now_mono - last_notify_ts
                        if (
                            (focus_changed and elapsed >= 0.12)
                            or (trade_changed and elapsed >= 0.35)
                            or (book_changed and elapsed >= 1.0)
                            or elapsed >= 2.0
                        ):
                            last_notify_ts = now_mono
                            store.notify()
                except Exception:
                    stop_event.wait(0.5)

        threading.Thread(target=_reader_loop, daemon=True).start()

        while not stop_event.is_set():
            is_open = _is_market_open_tw()
            now_iso = dt.datetime.now(dt.timezone(dt.timedelta(hours=8))).isoformat(timespec="seconds")
            with store.lock:
                store.status["marketOpen"] = is_open
                cur_focus = store.focus_code
                cur_stocks = list(store.stocks)

            new_items = [s for s in cur_stocks if s["code"] not in known_codes]
            cur_vis_ver, cur_vis_items = store.get_visible_stocks()
            if cur_focus != last_focus or new_items or cur_vis_ver != last_vis_ver:
                last_focus = cur_focus
                for s in new_items:
                    known_codes.add(s["code"])
                with worker_lock:
                    if worker and worker.poll() is None and worker.stdin:
                        try:
                            for s in new_items:
                                if s["code"] != cur_focus:
                                    worker.stdin.write(
                                        json.dumps(
                                            {"cmd": "subscribe", "code": s["code"], "market": s.get("market", "tse"), "name": s.get("name", "")},
                                            ensure_ascii=False,
                                        ) + "\n"
                                    )
                            f_info = next((s for s in cur_stocks if s["code"] == cur_focus), {"code": cur_focus, "market": resolve_symbol_market(cur_focus), "name": cur_focus})
                            worker.stdin.write(
                                json.dumps(
                                    {"cmd": "subscribe", "code": f_info["code"], "market": f_info.get("market", "tse"), "name": f_info.get("name", "")},
                                    ensure_ascii=False,
                                ) + "\n"
                            )
                            if cur_vis_ver != last_vis_ver:
                                last_vis_ver = cur_vis_ver
                                worker.stdin.write(
                                    json.dumps({"cmd": "set_visible", "items": cur_vis_items}, ensure_ascii=False) + "\n"
                                )
                            worker.stdin.flush()
                        except Exception:
                            pass

            dde_recent = (time.monotonic() - last_dde_ok_ts) < 4.0
            if not dde_recent:
                with store.lock:
                    store.status["ddeConnected"] = False
                    store.status["ddeService"] = None
                # 自癒機制：斷線時定期重建 DDEML worker，確保使用者開啟或重啟 XQ 時可快速回連 P1（開盤前後 08:40~09:05 / 14:55~15:10 縮短為 10 秒）
                now_m = time.monotonic()
                now_tw_rc = dt.datetime.now(dt.timezone(dt.timedelta(hours=8)))
                hhmm_rc = now_tw_rc.hour * 100 + now_tw_rc.minute
                recycle_sec = 10.0 if (now_tw_rc.weekday() < 5 and (840 <= hhmm_rc <= 905 or 1455 <= hhmm_rc <= 1510)) else 45.0
                if not hasattr(store, "_last_worker_recycle_ts"):
                    store._last_worker_recycle_ts = now_m
                if (now_m - store._last_worker_recycle_ts) >= recycle_sec:
                    store._last_worker_recycle_ts = now_m
                    with worker_lock:
                        if worker and worker.poll() is None:
                            try:
                                worker.kill()
                            except Exception:
                                pass
                            worker = None
                mis_interval = 2.0 if is_open else 10.0
                if store.enable_mis_fallback and (time.monotonic() - last_mis_ts >= mis_interval):
                    last_mis_ts = time.monotonic()
                    _poll_mis_once(store, now_iso)
            else:
                # 即使 P1 XQ 在線（例如 08:45 台指期已開盤），盤前試搓時段 (08:30~08:59) XQ DDE 對台股個股尚未提供成交價(Price=--)
                # 因此主動每 3.5 秒透過官方 TWSE/TPEx MIS 取得精準即時試搓價(pz)並推送至前端；09:00 正式開盤後由 XQ P1 無縫接手
                if store.enable_mis_fallback:
                    if is_premarket_tw_cash():
                        if time.monotonic() - last_mis_ts >= 3.5:
                            tw_today_pm = dt.datetime.now(dt.timezone(dt.timedelta(hours=8))).strftime("%Y/%m/%d")
                            with store.lock:
                                pm_codes = {
                                    s["code"]
                                    for s in store.stocks
                                    if resolve_symbol_market(s["code"], s.get("market", "")) in {"tse", "otc"}
                                    and not (
                                        (store.quotes.get(s["code"]) or {}).get("source") == "xq_dde"
                                        and str((store.quotes.get(s["code"]) or {}).get("date") or "") >= tw_today_pm
                                    )
                                }
                                vis_pm_pairs = [
                                    (s["code"], resolve_symbol_market(s["code"], s.get("market", "")))
                                    for s in store.visible_stocks
                                    if resolve_symbol_market(s["code"], s.get("market", "")) in {"tse", "otc"}
                                    and s["code"] not in pm_codes
                                    and not (
                                        (store.quotes.get(s["code"]) or {}).get("source") == "xq_dde"
                                        and str((store.quotes.get(s["code"]) or {}).get("date") or "") >= tw_today_pm
                                    )
                                ]
                            if pm_codes or vis_pm_pairs:
                                last_mis_ts = time.monotonic()
                                if pm_codes:
                                    _poll_mis_once(store, now_iso, only_missing_codes=pm_codes)
                                if vis_pm_pairs:
                                    try:
                                        vis_mis = fetch_mis_batch_quotes(vis_pm_pairs[:40], chunk_size=20, max_workers=2)
                                        if vis_mis:
                                            with store.lock:
                                                for vc, vq in vis_mis.items():
                                                    if vq and vq.get("price") is not None:
                                                        store.quotes[vc] = vq
                                            store.notify()
                                    except Exception:
                                        pass
                    elif time.monotonic() - last_mis_ts >= 5.0:
                        with store.lock:
                            focus_q = store.quotes.get(cur_focus)
                            focus_mkt = resolve_symbol_market(cur_focus)
                        if focus_mkt == "global" or focus_q is None or focus_q.get("source") == "local_cache":
                            last_mis_ts = time.monotonic()
                            _poll_mis_once(store, now_iso, only_missing_codes={cur_focus})

            if store.focus_event.wait(timeout=0.5):
                store.focus_event.clear()

        with worker_lock:
            if worker and worker.poll() is None:
                try:
                    worker.terminate()
                except Exception:
                    pass
        return

    dde_client: Win32DDEClient | None = None
    if sys.platform == "win32":
        try:
            dde_client = Win32DDEClient()
        except Exception as err:  # noqa: BLE001
            with store.lock:
                store.status["lastError"] = f"DDEML init failed: {err}"

    last_mis_ts = 0.0
    last_full_dde_ts = 0.0
    was_dde_connected = False
    try:
        while not stop_event.is_set():
            is_open = _is_market_open_tw()
            now_iso = dt.datetime.now(dt.timezone(dt.timedelta(hours=8))).isoformat(timespec="seconds")
            with store.lock:
                store.status["marketOpen"] = is_open

            dde_ok = False
            if dde_client is not None:
                do_full = (time.monotonic() - last_full_dde_ts) >= (2.5 if is_open else 6.0)
                dde_ok, was_dde_connected = _poll_dde_once(
                    dde_client, store, now_iso, was_dde_connected, focus_only=not do_full
                )
                if do_full and dde_ok:
                    last_full_dde_ts = time.monotonic()

            if not dde_ok:
                with store.lock:
                    store.status["ddeConnected"] = False
                    store.status["ddeService"] = None
                mis_interval = 1.5 if is_open else 10.0
                if store.enable_mis_fallback and (time.monotonic() - last_mis_ts >= mis_interval):
                    last_mis_ts = time.monotonic()
                    _poll_mis_once(store, now_iso)

            sleep_sec = 0.25 if is_open else max(2.5, interval_sec)
            if store.focus_event.wait(timeout=sleep_sec):
                store.focus_event.clear()
    finally:
        if dde_client is not None:
            dde_client.close()


# ---------------------------------------------------------------------------
# HTTP + SSE Server with CORS & Private Network Access headers
# ---------------------------------------------------------------------------
class BridgeHandler(BaseHTTPRequestHandler):
    store: LiveQuoteStore
    auth: AuthService = AuthService(ON_DEMAND_CACHE_DIR)
    fetch_locks_guard = threading.Lock()
    fetch_locks: dict[str, threading.Lock] = {}
    user_settings_lock = threading.Lock()
    _resp_cache_lock = threading.Lock()
    _hist_payload_cache: dict[tuple[str, str, str], tuple[float, dict[str, Any]]] = {}
    _kline_m_bytes_cache: dict[tuple[str, str, int, bool], tuple[float, bytes]] = {}
    _last_user_activity_ts: float = time.monotonic()

    @classmethod
    def _touch_user_activity(cls) -> None:
        cls._last_user_activity_ts = time.monotonic()

    @classmethod
    def _reclaim_idle_memory(cls) -> None:
        import gc
        with cls._resp_cache_lock:
            cls._hist_payload_cache.clear()
            cls._kline_m_bytes_cache.clear()
        if hasattr(cls, "_global_quotes_cache"):
            cls._global_quotes_cache = {}
        if hasattr(cls, "_special_quotes_cache"):
            cls._special_quotes_cache = None
        gc.collect()

    @classmethod
    def _get_fetch_lock(cls, code: str) -> threading.Lock:
        with cls.fetch_locks_guard:
            return cls.fetch_locks.setdefault(code, threading.Lock())

    def log_message(self, format: str, *args: Any) -> None:
        return

    def _send_cors_headers(self) -> None:
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type, Authorization")
        self.send_header("Access-Control-Allow-Private-Network", "true")

    def _is_direct_localhost(self) -> bool:
        try:
            client_ip = str(self.client_address[0] or "")
            if client_ip not in {"127.0.0.1", "::1"}:
                return False
            for h in ("CF-Connecting-IP", "X-Forwarded-For", "X-Real-IP", "Forwarded", "CF-Ray"):
                if self.headers.get(h):
                    return False
            host = str(self.headers.get("Host") or "").strip().lower()
            return host.startswith("127.0.0.1") or host.startswith("localhost")
        except Exception:
            return False

    def _extract_auth_token(self, parsed_query: str = "", body_obj: dict[str, Any] | None = None) -> str:
        auth_hdr = str(self.headers.get("Authorization") or "").strip()
        if auth_hdr.lower().startswith("bearer "):
            return auth_hdr[7:].strip()
        if isinstance(body_obj, dict) and body_obj.get("token"):
            return str(body_obj.get("token") or "").strip()
        if parsed_query:
            qs = urllib.parse.parse_qs(parsed_query)
            tok = qs.get("token", [""])[0].strip()
            if tok:
                return tok
        return ""

    def do_OPTIONS(self) -> None:
        self.send_response(204)
        self._send_cors_headers()
        self.end_headers()

    def do_POST(self) -> None:
        self._touch_user_activity()
        parsed = urllib.parse.urlparse(self.path)
        if parsed.path == "/api/auth/auto_local":
            if not self._is_direct_localhost():
                self._send_json({"ok": False, "error": "僅限本機 127.0.0.1 直接連線自動登入"}, status=403)
                return
            res = self.auth.auto_login_local_creator()
            self._send_json(res, status=200 if res.get("ok") else 400)
            return

        if parsed.path == "/api/auth/login":
            try:
                length = int(self.headers.get("Content-Length") or "0")
                raw = self.rfile.read(min(max(0, length), 64 * 1024)).decode("utf-8", "replace")
                body = json.loads(raw) if raw.strip() else {}
                res = self.auth.login(
                    username=str(body.get("username") or ""),
                    password=str(body.get("password") or ""),
                    remember=bool(body.get("remember", True)),
                )
                self._send_json(res, status=200 if res.get("ok") else 401)
            except Exception as err:  # noqa: BLE001
                self._send_json({"ok": False, "error": str(err)}, status=500)
            return

        if parsed.path == "/api/auth/change_password":
            try:
                length = int(self.headers.get("Content-Length") or "0")
                raw = self.rfile.read(min(max(0, length), 64 * 1024)).decode("utf-8", "replace")
                body = json.loads(raw) if raw.strip() else {}
                tok = self._extract_auth_token(parsed.query, body)
                caller, err_msg = self.auth.verify_token(tok, force_remote=False)
                if not caller:
                    self._send_json({"ok": False, "error": err_msg or "請先登入"}, status=401)
                    return
                res = self.auth.change_own_password(
                    caller,
                    old_pwd=str(body.get("oldPassword") or ""),
                    new_pwd=str(body.get("newPassword") or ""),
                )
                self._send_json(res, status=200 if res.get("ok") else 400)
            except Exception as err:  # noqa: BLE001
                self._send_json({"ok": False, "error": str(err)}, status=500)
            return

        if parsed.path == "/api/auth/users":
            try:
                length = int(self.headers.get("Content-Length") or "0")
                raw = self.rfile.read(min(max(0, length), 128 * 1024)).decode("utf-8", "replace")
                body = json.loads(raw) if raw.strip() else {}
                tok = self._extract_auth_token(parsed.query, body)
                caller, err_msg = self.auth.verify_token(tok, force_remote=True)
                if not caller:
                    self._send_json({"ok": False, "error": err_msg or "請先登入"}, status=401)
                    return
                res = self.auth.admin_mutate_user(caller, body)
                status = int(res.pop("status", 200 if res.get("ok") else 400))
                self._send_json(res, status=status)
            except Exception as err:  # noqa: BLE001
                self._send_json({"ok": False, "error": str(err)}, status=500)
            return
        if parsed.path == "/api/smart_screener":
            try:
                length = int(self.headers.get("Content-Length") or "0")
                raw = self.rfile.read(min(max(0, length), 1024 * 1024)).decode("utf-8", "replace")
                req_body = json.loads(raw) if raw.strip() else {}
                sys.path.insert(0, str(ROOT_DIR / "scripts"))
                from smart_screener import run_smart_screener

                live_snap = self.store.snapshot().get("quotes", {})
                snap_map, _snap_stats = fetch_full_market_snapshot()
                # 統一透過 Data Gateway 檢核並依優先序合併（P1 XQ DDE > P4 官方收盤快照）
                all_pairs: list[tuple[str, str]] = []
                seen_p: set[str] = set()
                for src_map in (live_snap or {}, snap_map or {}):
                    for c, q in src_map.items():
                        if c not in seen_p and isinstance(q, dict):
                            seen_p.add(c)
                            all_pairs.append((c, resolve_symbol_market(c, str(q.get("market") or ""))))
                merged_quotes = resolve_quotes_batch(
                    symbols=all_pairs,
                    dde_quotes=live_snap,
                    snap_quotes=snap_map,
                    require_today=False,
                )
                result = run_smart_screener(
                    req_body=req_body,
                    live_quotes=merged_quotes,
                    cache_dir=ON_DEMAND_CACHE_DIR,
                    data_dir=ROOT_DIR / "data",
                    taifex_intraday_fetcher=fetch_taifex_intraday_kline,
                    intraday_ticks_getter=self.store.intraday_for,
                    mis_batch_fetcher=fetch_mis_batch_quotes,
                    dde_quotes=live_snap,
                )
                self._send_json(result)
            except Exception as err:  # noqa: BLE001
                self._send_json({"ok": False, "error": str(err), "items": []}, status=500)
            return
        if parsed.path == "/api/screener_horizon_presets":
            try:
                length = int(self.headers.get("Content-Length") or "0")
                raw = self.rfile.read(min(max(0, length), 256 * 1024)).decode("utf-8", "replace")
                req_body = json.loads(raw) if raw.strip() else {}
                sys.path.insert(0, str(ROOT_DIR / "scripts"))
                from horizon_optimizer import get_or_compute_horizon_presets

                res = get_or_compute_horizon_presets(
                    period=str(req_body.get("period") or "1y"),
                    start_date=str(req_body.get("startDate") or ""),
                    end_date=str(req_body.get("endDate") or ""),
                    force=bool(req_body.get("force")),
                    flagship_cfg=req_body.get("flagshipCfg"),
                    ma_configs=req_body.get("maConfigs"),
                    sub_slots=req_body.get("subSlots"),
                )
                self._send_json(res)
            except Exception as err:  # noqa: BLE001
                self._send_json({"ok": False, "error": str(err)}, status=500)
            return
        if parsed.path == "/api/invest_report_pdf_data":
            try:
                length = int(self.headers.get("Content-Length") or "0")
                raw = self.rfile.read(min(max(0, length), 256 * 1024)).decode("utf-8", "replace")
                req_body = json.loads(raw) if raw.strip() else {}
                sys.path.insert(0, str(ROOT_DIR / "scripts"))
                from invest_report_pdf_data import build_invest_report_pdf_payload

                live_snap = self.store.snapshot().get("quotes", {})
                snap_map, _snap_stats = fetch_full_market_snapshot()
                all_pairs: list[tuple[str, str]] = []
                seen_p: set[str] = set()
                for src_map in (live_snap or {}, snap_map or {}):
                    for c, q in src_map.items():
                        if c not in seen_p and isinstance(q, dict):
                            seen_p.add(c)
                            all_pairs.append((c, resolve_symbol_market(c, str(q.get("market") or ""))))
                merged_quotes = resolve_quotes_batch(
                    symbols=all_pairs,
                    dde_quotes=live_snap,
                    snap_quotes=snap_map,
                    require_today=False,
                )
                result = build_invest_report_pdf_payload(
                    base_date_str=req_body.get("baseDate"),
                    data_dir=ROOT_DIR / "data",
                    merged_quotes=merged_quotes,
                    exclude_etf=bool(req_body.get("excludeEtf", True)),
                    top_n=int(req_body.get("topN") or 20),
                    chip_top_n=int(req_body.get("chipTopN") or req_body.get("topN") or 20),
                    sector_top_k=int(req_body.get("sectorTopK") or 5),
                    chip_window_days=int(req_body.get("chipWindowDays") or 10),
                    exclude_warrants=bool(req_body.get("excludeWarrants", True)),
                )
                self._send_json(result)
            except Exception as err:  # noqa: BLE001
                self._send_json({"ok": False, "error": str(err)}, status=500)
            return
        if parsed.path == "/api/screener_backtest_history":
            try:
                length = int(self.headers.get("Content-Length") or "0")
                raw = self.rfile.read(min(max(0, length), 256 * 1024)).decode("utf-8", "replace")
                payload = json.loads(raw) if raw.strip() else {}
                sys.path.insert(0, str(ROOT_DIR / "scripts"))
                from smart_screener import MAX_BACKTEST_HISTORY, delete_backtest_record, load_backtest_history

                action = str(payload.get("action") or "").strip().lower()
                if action == "clear":
                    records = delete_backtest_record(ON_DEMAND_CACHE_DIR, clear_all=True)
                elif action == "delete":
                    records = delete_backtest_record(ON_DEMAND_CACHE_DIR, record_id=str(payload.get("id") or ""))
                else:
                    records = load_backtest_history(ON_DEMAND_CACHE_DIR)
                self._send_json({
                    "ok": True,
                    "maxRecords": MAX_BACKTEST_HISTORY,
                    "count": len(records),
                    "records": records,
                })
            except Exception as err:  # noqa: BLE001
                self._send_json({"ok": False, "error": str(err), "records": []}, status=500)
            return
        if parsed.path == "/api/user_settings":
            try:
                length = int(self.headers.get("Content-Length") or "0")
                raw = self.rfile.read(min(max(0, length), 2 * 1024 * 1024)).decode("utf-8", "replace")
                payload = json.loads(raw) if raw.strip() else {}
                settings = payload.get("settings")
                updated_at = int(payload.get("updatedAt") or int(time.time() * 1000))
                if not isinstance(settings, dict):
                    self._send_json({"ok": False, "error": "Invalid settings object"}, status=400)
                    return
                ON_DEMAND_CACHE_DIR.mkdir(parents=True, exist_ok=True)
                target = ON_DEMAND_CACHE_DIR / "user_settings.json"
                tmp = ON_DEMAND_CACHE_DIR / "user_settings.tmp"
                with self.user_settings_lock:
                    existing_ts = 0
                    if target.exists():
                        try:
                            existing_ts = int(json.loads(target.read_text(encoding="utf-8")).get("updatedAt") or 0)
                        except Exception:
                            existing_ts = 0
                    if updated_at >= existing_ts or payload.get("force"):
                        data_obj = {"updatedAt": updated_at, "settings": settings}
                        tmp.write_text(json.dumps(data_obj, ensure_ascii=False), encoding="utf-8")
                        tmp.replace(target)
                        saved_ts = updated_at
                        with self.store.lock:
                            self.store.status["settingsUpdatedAt"] = saved_ts
                        self.store.notify()
                    else:
                        saved_ts = existing_ts
                self._send_json({"ok": True, "updatedAt": saved_ts})
            except Exception as err:  # noqa: BLE001
                self._send_json({"ok": False, "error": str(err)}, status=500)
            return
        self._send_json({"error": "Not found"}, status=404)

    def _send_json_bytes(self, body: bytes, status: int = 200) -> None:
        try:
            self.send_response(status)
            self._send_cors_headers()
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Cache-Control", "no-store")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
        except (BrokenPipeError, ConnectionResetError, OSError):
            return

    def _send_json(self, obj: Any, status: int = 200) -> None:
        body = json.dumps(obj, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
        self._send_json_bytes(body, status=status)

    def do_GET(self) -> None:
        parsed = urllib.parse.urlparse(self.path)
        if parsed.path in {"/", "/index.html", "/stock_market_pro_dashboard.html"}:
            html_file = ROOT_DIR / "index.html"
            if html_file.exists():
                body = html_file.read_bytes()
                self.send_response(200)
                self._send_cors_headers()
                self.send_header("Content-Type", "text/html; charset=utf-8")
                self.send_header("Cache-Control", "no-store")
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)
                return

        if parsed.path.startswith("/data/") and parsed.path.endswith(".json"):
            rel_name = Path(urllib.parse.unquote(parsed.path[len("/data/"):])).name
            data_file = ROOT_DIR / "data" / rel_name
            if data_file.is_file():
                body = data_file.read_bytes()
                self.send_response(200)
                self._send_cors_headers()
                self.send_header("Content-Type", "application/json; charset=utf-8")
                self.send_header("Cache-Control", "no-store")
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)
                return
            self._send_json({"error": "Not found"}, status=404)
            return

        if parsed.path.startswith("/assets/"):
            rel_asset = urllib.parse.unquote(parsed.path[len("/assets/"):]).lstrip("/")
            assets_root = (ROOT_DIR / "assets").resolve()
            try:
                asset_file = (assets_root / rel_asset).resolve()
                asset_file.relative_to(assets_root)
            except Exception:
                self._send_json({"error": "Forbidden"}, status=403)
                return
            if asset_file.is_file():
                ext = asset_file.suffix.lower()
                mime_map = {
                    ".css": "text/css; charset=utf-8",
                    ".js": "application/javascript; charset=utf-8",
                    ".mjs": "application/javascript; charset=utf-8",
                    ".json": "application/json; charset=utf-8",
                    ".svg": "image/svg+xml",
                    ".png": "image/png",
                    ".ico": "image/x-icon",
                }
                ctype = mime_map.get(ext, "application/octet-stream")
                body = asset_file.read_bytes()
                self.send_response(200)
                self._send_cors_headers()
                self.send_header("Content-Type", ctype)
                self.send_header("Cache-Control", "no-cache")
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)
                return
            self._send_json({"error": "Not found"}, status=404)
            return

        if parsed.path in {"/healthz", "/api/health"}:
            idle_sec = max(0, int(time.monotonic() - self._last_user_activity_ts))
            self._send_json({
                "ok": True,
                "mode": "local" if sys.platform == "win32" else "cloud",
                "platform": sys.platform,
                "idleSec": idle_sec,
            })
            return

        self._touch_user_activity()

        if parsed.path == "/api/sector_money_flow":
            try:
                qs = urllib.parse.parse_qs(parsed.query)
                market_param = str((qs.get("market") or ["all"])[0]).strip().lower()
                force_param = str((qs.get("force") or ["0"])[0]).strip().lower() in {"1", "true", "yes"}
                sys.path.insert(0, str(ROOT_DIR / "scripts"))
                from money_flow_service import build_sector_money_flow

                live_snap = self.store.snapshot().get("quotes", {})
                snap_map, _snap_stats = fetch_full_market_snapshot(force=False)
                res = build_sector_money_flow(
                    snap_quotes=snap_map or {},
                    dde_quotes=live_snap or {},
                    data_dir=ROOT_DIR / "data",
                    cache_dir=ON_DEMAND_CACHE_DIR,
                    market=market_param,
                    is_market_open=is_market_open_tw(),
                    force=force_param,
                )
                self._send_json(res, status=200 if res.get("ok") else 500)
            except Exception as err:  # noqa: BLE001
                self._send_json({"ok": False, "error": str(err), "sectors": []}, status=500)
            return

        if parsed.path == "/api/extra_quotes":
            try:
                qs = urllib.parse.parse_qs(parsed.query)
                kind_p = str((qs.get("kind") or ["chip"])[0]).strip().lower()
                sub_p = str((qs.get("sub") or [""])[0]).strip().lower()
                side_p = str((qs.get("side") or ["gain"])[0]).strip().lower()
                try:
                    period_p = int((qs.get("period") or ["5"])[0])
                except (TypeError, ValueError):
                    period_p = 5
                try:
                    limit_p = int((qs.get("limit") or ["30"])[0])
                except (TypeError, ValueError):
                    limit_p = 30
                force_p = str((qs.get("force") or ["0"])[0]).strip().lower() in {"1", "true", "yes"}
                sys.path.insert(0, str(ROOT_DIR / "scripts"))
                from extra_quotes_service import build_extra_quotes

                live_snap = self.store.snapshot().get("quotes", {})
                snap_map, _snap_stats = fetch_full_market_snapshot(force=False)
                res = build_extra_quotes(
                    kind=kind_p,
                    sub=sub_p,
                    period=period_p,
                    side=side_p,
                    snap_quotes=snap_map or {},
                    dde_quotes=live_snap or {},
                    data_dir=ROOT_DIR / "data",
                    cache_dir=ON_DEMAND_CACHE_DIR,
                    force=force_p,
                    limit=limit_p,
                )
                self._send_json(res, status=200 if res.get("ok") else 500)
            except Exception as err:  # noqa: BLE001
                self._send_json({"ok": False, "error": str(err), "items": []}, status=500)
            return

        if parsed.path == "/api/auth/status":
            tok = self._extract_auth_token(parsed.query)
            caller, err_msg = self.auth.verify_token(tok, force_remote=False) if tok else (None, "")
            self._send_json({
                "ok": True,
                "directLocalhost": self._is_direct_localhost(),
                "authenticated": bool(caller),
                "user": sanitize_user_public(caller) if caller else None,
                "error": err_msg if (tok and not caller) else "",
            })
            return

        if parsed.path == "/api/auth/me":
            tok = self._extract_auth_token(parsed.query)
            caller, err_msg = self.auth.verify_token(tok, force_remote=False)
            if not caller:
                self._send_json({"ok": False, "error": err_msg or "尚未登入"}, status=401)
                return
            self._send_json({"ok": True, "user": sanitize_user_public(caller)})
            return

        if parsed.path == "/api/auth/users":
            tok = self._extract_auth_token(parsed.query)
            caller, err_msg = self.auth.verify_token(tok, force_remote=True)
            if not caller:
                self._send_json({"ok": False, "error": err_msg or "尚未登入"}, status=401)
                return
            res = self.auth.list_users_for_admin(caller)
            status = int(res.pop("status", 200 if res.get("ok") else 400))
            self._send_json(res, status=status)
            return

        if parsed.path in {"/api/status", "/api/quotes"}:
            qs_st = urllib.parse.parse_qs(parsed.query)
            ensure_live = qs_st.get("ensure_live", ["0"])[0].strip() == "1"
            if ensure_live and self.store.enable_mis_fallback:
                with self.store.lock:
                    need_probe = (
                        not self.store.status.get("ddeConnected")
                        and (
                            not self.store.quotes
                            or self.store.focus_code not in self.store.quotes
                            or self.store.quotes.get(self.store.focus_code, {}).get("source") == "local_cache"
                            or "FITXN*1" not in self.store.quotes
                            or self.store.quotes.get("FITXN*1", {}).get("source") == "local_cache"
                        )
                    )
                if need_probe:
                    now_iso = dt.datetime.now(dt.timezone(dt.timedelta(hours=8))).isoformat(timespec="seconds")
                    _poll_mis_once(self.store, now_iso)
            snap = self.store.snapshot()
            snap["status"]["marketSnapshot"] = get_snapshot_stats()
            gw_rep = get_data_health_report(
                dde_connected=bool(snap["status"].get("ddeConnected")),
                dde_service=snap["status"].get("ddeService"),
                active_source=str(snap["status"].get("activeSource") or "unknown"),
            )
            snap["status"]["dataGateway"] = {
                "xqOnline": gw_rep["xqOnline"],
                "activePrimarySource": gw_rep["activePrimarySource"],
                "acceptedTotal": gw_rep["acceptedTotal"],
                "rejectedTotal": gw_rep["rejectedTotal"],
                "acceptedBySource": gw_rep["acceptedBySource"],
            }
            self._send_json(snap)
            return

        if parsed.path == "/api/data_health":
            snap_st = self.store.snapshot().get("status", {})
            rep = get_data_health_report(
                dde_connected=bool(snap_st.get("ddeConnected")),
                dde_service=snap_st.get("ddeService"),
                active_source=str(snap_st.get("activeSource") or "unknown"),
            )
            rep["marketSnapshot"] = get_snapshot_stats()
            self._send_json(rep)
            return

        if parsed.path == "/api/screener_backtest_history":
            try:
                sys.path.insert(0, str(ROOT_DIR / "scripts"))
                from smart_screener import MAX_BACKTEST_HISTORY, load_backtest_history

                records = load_backtest_history(ON_DEMAND_CACHE_DIR)
                self._send_json({
                    "ok": True,
                    "maxRecords": MAX_BACKTEST_HISTORY,
                    "count": len(records),
                    "records": records,
                })
            except Exception as err:  # noqa: BLE001
                self._send_json({"ok": False, "error": str(err), "records": []}, status=500)
            return

        if parsed.path == "/api/user_settings":
            target = ON_DEMAND_CACHE_DIR / "user_settings.json"
            with self.user_settings_lock:
                if target.exists():
                    try:
                        data_obj = json.loads(target.read_text(encoding="utf-8"))
                        self._send_json({
                            "ok": True,
                            "updatedAt": int(data_obj.get("updatedAt") or 0),
                            "settings": data_obj.get("settings"),
                        })
                        return
                    except Exception:
                        pass
            self._send_json({"ok": True, "updatedAt": 0, "settings": None})
            return

        if parsed.path == "/api/intraday":
            qs = urllib.parse.parse_qs(parsed.query)
            code = qs.get("code", [""])[0].strip()
            self._send_json({"code": code, "intraday": self.store.intraday_for(code)})
            return

        if parsed.path == "/api/intraday_kline":
            qs = urllib.parse.parse_qs(parsed.query)
            code = qs.get("code", [""])[0].strip()
            market = qs.get("market", ["tse"])[0].strip()
            interval_min = int(qs.get("interval", ["5"])[0].strip() or "5")
            today_only = qs.get("today_only", ["0"])[0].strip() == "1"
            if not code or not all(ch.isalnum() or ch in {"*", "-", "_", "^", "="} for ch in code):
                self._send_json({"error": "Invalid stock code"}, status=400)
                return
            mk_cache_key = (code, market, interval_min, today_only)
            mk_cache_ttl = 4.0 if is_market_open_tw() else 15.0
            with BridgeHandler._resp_cache_lock:
                mk_hit = BridgeHandler._kline_m_bytes_cache.get(mk_cache_key)
                if mk_hit and (time.monotonic() - mk_hit[0]) < mk_cache_ttl:
                    self._send_json_bytes(mk_hit[1])
                    return
            try:
                sys.path.insert(0, str(ROOT_DIR / "scripts"))
                from fetch_twse_data import fetch_yahoo_intraday_kline

                is_fut = "*" in code or market == "fut" or code.upper().startswith("FITX")
                is_fut_full = _is_fut_full_session(code) if is_fut else False
                if is_fut:
                    bars = fetch_taifex_intraday_kline(
                        interval_min=interval_min,
                        today_only=today_only,
                        include_night=is_fut_full,
                    )
                    # 補齊期貨夜盤／日盤缺漏分K（例如 TAIFEX 夜盤尚未更新或電腦較晚開機時，以鉅亨 TWF:TXF:FUTURES 1分K補齊）
                    try:
                        cnyes_fut_bars = _fetch_cnyes_fut_intraday_kline(
                            interval_min=interval_min,
                            include_night=is_fut_full,
                        )
                        if cnyes_fut_bars:
                            by_fd = {b["date"]: b for b in bars}
                            for cb in cnyes_fut_bars:
                                if cb["date"] not in by_fd:
                                    by_fd[cb["date"]] = cb
                            bars = [by_fd[k] for k in sorted(by_fd.keys())]
                            for idx, b in enumerate(bars):
                                b["prevClose"] = bars[idx - 1]["close"] if idx > 0 else b["open"]
                    except Exception:
                        pass
                else:
                    spot_sym = "TXF-S" if code.upper() in {"TAIEX", "^TWII"} else ("GTF-S" if code.upper() in {"TPEX", "^TWOII"} else None)
                    try:
                        bars = [] if spot_sym == "GTF-S" else fetch_yahoo_intraday_kline(
                            code=code, market=market, interval_min=interval_min, today_only=today_only
                        )
                    except Exception:
                        bars = []
                    if spot_sym:
                        spot_bars = fetch_taifex_intraday_kline(interval_min=interval_min, spot_symbol=spot_sym, today_only=today_only)
                        if spot_bars:
                            by_d = {b["date"]: b for b in bars}
                            for sb in spot_bars:
                                by_d[sb["date"]] = sb
                            bars = [by_d[k] for k in sorted(by_d.keys())]
                            for idx, b in enumerate(bars):
                                b["prevClose"] = bars[idx - 1]["close"] if idx > 0 else b["open"]
                # 將本機 XQ DDE 即時記錄的今日分時合併補齊至最新分鐘，消除 Yahoo 延遲造成的漏 K 棒
                ticks = self.store.intraday_for(code)
                if ticks:
                    tz_tw = dt.timezone(dt.timedelta(hours=8))
                    now_tw = dt.datetime.now(tz_tw)
                    hhmm_now = now_tw.hour * 100 + now_tw.minute
                    trade_date = _last_trading_date_str(is_fut=is_fut, include_night=is_fut_full)
                    trade_date_obj = dt.datetime.strptime(trade_date, "%Y/%m/%d").date()
                    prev_trade_date_obj = dt.datetime.strptime(_prev_weekday_str(trade_date_obj), "%Y/%m/%d").date()
                    prev_trade_date = prev_trade_date_obj.strftime("%Y/%m/%d")
                    prev_night_next_date = (prev_trade_date_obj + dt.timedelta(days=1)).strftime("%Y/%m/%d")
                    m_step = max(1, int(interval_min or 5))
                    live_buckets: dict[str, dict[str, Any]] = {}
                    for t in ticks:
                        hhmm = str(t.get("time", ""))[:5]
                        if ":" not in hhmm:
                            continue
                        hh_i, mm_i = int(hhmm.split(":", 1)[0]), int(hhmm.split(":", 1)[1])
                        tot = hh_i * 60 + mm_i
                        if is_fut:
                            if is_fut_full:
                                if not ((8 * 60 + 45 <= tot <= 13 * 60 + 45) or tot >= 15 * 60 or tot <= 5 * 60):
                                    continue
                            else:
                                if not (8 * 60 + 45 <= tot <= 13 * 60 + 45):
                                    continue
                        else:
                            if not (9 * 60 <= tot <= 13 * 60 + 35):
                                continue
                        slot = _fut_minute_slot(tot, m_step) if is_fut else (9 * 60 + ((max(0, tot - 9 * 60)) // m_step) * m_step)
                        bh, bm = divmod(slot, 60)
                        raw_d = str(t.get("rawDate") or "").strip()[:10]
                        if is_fut and hh_i >= 15:
                            # 期貨夜盤 (15:00~23:59) 一律使用真實日曆日期，避免 XQ 結算交易日 (如週一 12/21) 造成時間軸跳日斷層
                            tick_date = now_tw.strftime("%Y/%m/%d") if hhmm_now >= 1430 else prev_trade_date
                        elif is_fut and hh_i < 6:
                            tick_date = now_tw.strftime("%Y/%m/%d") if hhmm_now < 1430 else prev_night_next_date
                        elif len(raw_d) == 10 and "/" in raw_d:
                            tick_date = raw_d
                        else:
                            tick_date = trade_date
                        if not is_fut and tick_date == now_tw.strftime("%Y/%m/%d") and tot > (now_tw.hour * 60 + now_tw.minute + 1):
                            continue
                        key = f"{tick_date} {bh:02d}:{bm:02d}"
                        p = float(t.get("price") or t.get("close") or 0)
                        v = int(t.get("volume") or 0)
                        if key not in live_buckets:
                            live_buckets[key] = {
                                "date": key,
                                "shortDate": f"{tick_date[5:]} {bh:02d}:{bm:02d}",
                                "open": p, "high": p, "low": p, "close": p, "volume": v,
                                "session": ("day" if "08:45" <= hhmm <= "13:45" else "night") if is_fut else "day",
                            }
                        else:
                            bk = live_buckets[key]
                            bk["high"] = max(bk["high"], p)
                            bk["low"] = min(bk["low"], p)
                            bk["close"] = p
                            bk["volume"] += v
                    if live_buckets:
                        by_date = {b["date"]: b for b in bars}
                        for k, lb in live_buckets.items():
                            if k in by_date:
                                ex = by_date[k]
                                ex["high"] = max(ex["high"], lb["high"])
                                ex["low"] = min(ex["low"], lb["low"])
                                ex["close"] = lb["close"]
                                ex["volume"] = max(ex["volume"], lb["volume"])
                            else:
                                by_date[k] = lb
                        bars = [by_date[k] for k in sorted(by_date.keys())]
                        for idx, b in enumerate(bars):
                            b["prevClose"] = bars[idx - 1]["close"] if idx > 0 else b["open"]
                # 統一進站 K 棒檢核：剔除異常 OHLC、負量與盤外錯位分鐘棒
                bars, _rej_bars = validate_kline_bars(
                    code=code,
                    bars=bars,
                    market="fut" if is_fut else market,
                    is_intraday=True,
                    source="intraday_kline",
                )
                # 自動偵測分K遺漏並即時補齊（涵蓋現貨／指數／期貨）
                gap_before = _detect_minute_kline_gaps(bars, interval_min, is_fut, is_fut_full, market == "global")
                healed_count = 0
                if gap_before["hasGap"] and market != "global":
                    try:
                        patch_m = (
                            _fetch_cnyes_fut_intraday_kline(interval_min=interval_min, include_night=is_fut_full)
                            if is_fut
                            else _fetch_cnyes_intraday_kline_generic(code=code, market=market, interval_min=interval_min)
                        )
                        if patch_m:
                            by_md = {b["date"]: b for b in bars}
                            for pb in patch_m:
                                if pb["date"] not in by_md:
                                    by_md[pb["date"]] = pb
                                    healed_count += 1
                            if healed_count > 0:
                                bars = [by_md[k] for k in sorted(by_md.keys())]
                                for idx, b in enumerate(bars):
                                    b["prevClose"] = bars[idx - 1]["close"] if idx > 0 else b["open"]
                    except Exception:
                        pass
                gap_after = _detect_minute_kline_gaps(bars, interval_min, is_fut, is_fut_full, market == "global")
                gap_meta = {
                    "detected": bool(gap_before["hasGap"]),
                    "healed": healed_count,
                    "remaining": int(gap_after["missing"]),
                    "reason": gap_before["reason"],
                }
                body_bytes = json.dumps({"code": code, "interval": interval_min, "bars": bars, "gatewayVerified": True, "gapCheck": gap_meta}, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
                should_cache_mk = bool(bars) and not gap_after["hasGap"]
                if should_cache_mk and not is_fut and market != "global":
                    now_tw_ck = dt.datetime.now(dt.timezone(dt.timedelta(hours=8)))
                    now_tot_ck = now_tw_ck.hour * 60 + now_tw_ck.minute
                    if now_tw_ck.weekday() < 5 and (9 * 60 + interval_min) <= now_tot_ck <= (13 * 60 + 30):
                        last_d = str(bars[-1].get("date") or "")
                        today_prefix = now_tw_ck.strftime("%Y/%m/%d")
                        if not last_d.startswith(today_prefix):
                            should_cache_mk = False
                        elif len(last_d) >= 16 and ":" in last_d[11:16]:
                            lh, lm = int(last_d[11:13]), int(last_d[14:16])
                            if (now_tot_ck - (lh * 60 + lm)) > (interval_min + 2):
                                should_cache_mk = False
                if should_cache_mk:
                    mk_max_entries = 12 if (sys.platform != "win32" or os.environ.get("RENDER")) else 48
                    with BridgeHandler._resp_cache_lock:
                        while len(BridgeHandler._kline_m_bytes_cache) >= mk_max_entries:
                            oldest_k = min(BridgeHandler._kline_m_bytes_cache, key=lambda k: BridgeHandler._kline_m_bytes_cache[k][0])
                            BridgeHandler._kline_m_bytes_cache.pop(oldest_k, None)
                        BridgeHandler._kline_m_bytes_cache[mk_cache_key] = (time.monotonic(), body_bytes)
                self._send_json_bytes(body_bytes)
            except Exception as err:  # noqa: BLE001
                self._send_json({"code": code, "interval": interval_min, "bars": [], "error": str(err)})
            return

        if parsed.path == "/api/directory":
            dir_file = ROOT_DIR / "data" / "market_directory.json"
            if dir_file.exists():
                self._send_json(json.loads(dir_file.read_text(encoding="utf-8")))
            else:
                self._send_json({"count": 0, "stocks": []})
            return

        if parsed.path == "/api/xq_groups":
            try:
                import xml.etree.ElementTree as ET

                xml_candidates = list(Path(r"C:\SysJust\XQLite\User").glob(r"*\Data\SymbolList.xml")) + list(
                    Path(r"C:\SysJust\XQ\User").glob(r"*\Data\SymbolList.xml")
                )
                if not xml_candidates:
                    self._send_json({"ok": False, "error": "找不到 XQ SymbolList.xml", "groups": []})
                    return
                xml_path = max(xml_candidates, key=lambda p: p.stat().st_mtime)
                raw = xml_path.read_bytes().decode("big5", errors="replace")
                raw = raw.replace("encoding='big5'", "encoding='utf-8'").replace('encoding="big5"', 'encoding="utf-8"')
                root = ET.fromstring(raw)

                qs_xq = urllib.parse.parse_qs(parsed.query)
                force_xq = qs_xq.get("force", ["0"])[0].strip() == "1"
                # Load unified market directory (TWSE + TPEx)
                dir_map = load_market_directory(ttl_sec=0.0 if force_xq else 300.0)
                if force_xq:
                    try:
                        fetch_full_market_snapshot(force=True)
                    except Exception:
                        pass
                live_snap = self.store.snapshot().get("quotes", {})
                sym_list_el = root.find(".//SymbolList")
                default_idx = sym_list_el.attrib.get("DefaultIdx", "4") if sym_list_el is not None else "4"

                # Pass 1: parse all XQ groups and collect unique (code, market) pairs
                parsed_groups: list[dict[str, Any]] = []
                all_symbols: list[tuple[str, str]] = []
                seen_syms: set[str] = set()
                for lst in root.findall(".//List"):
                    g_name = lst.attrib.get("Name", "").strip()
                    g_sort = lst.attrib.get("SortIdx", "")
                    val_str = lst.attrib.get("Value", "")
                    tokens = [t.strip() for t in val_str.split(",") if t.strip()]
                    rows = []
                    for tok in tokens:
                        if tok.endswith(":"):
                            rows.append({"kind": "header", "label": tok[:-1]})
                            continue
                        if "." not in tok:
                            continue
                        sym_code, suffix = tok.rsplit(".", 1)
                        if suffix.upper() not in {"TW", "TWO", "TF"}:
                            continue
                        if sym_code == "TSE":
                            code, name, mkt = "TAIEX", "加權指數", "idx"
                        elif sym_code == "OTC":
                            code, name, mkt = "TPEx", "櫃買指數", "idx"
                        elif suffix.upper() == "TF" or sym_code.startswith("FITX"):
                            code, name, mkt = sym_code, ("台指期近全" if "FITXN" in sym_code else sym_code), "fut"
                        else:
                            code = sym_code
                            d_info = dir_map.get(code, {})
                            name = d_info.get("name", code)
                            mkt = resolve_symbol_market(code, d_info.get("market", "otc" if suffix.upper() == "TWO" else "tse"))
                        if code not in seen_syms:
                            seen_syms.add(code)
                            all_symbols.append((code, mkt))
                        rows.append({
                            "kind": "item",
                            "code": code,
                            "xqCode": tok,
                            "name": name,
                            "market": mkt,
                        })
                    if any(r["kind"] == "item" for r in rows):
                        parsed_groups.append({
                            "id": lst.attrib.get("ID", g_name),
                            "name": g_name,
                            "sortIdx": g_sort,
                            "isDefault": g_sort == default_idx or "熱門股" in g_name,
                            "items": rows,
                        })

                # Pass 2: resolve synchronized quotes via Single Source of Truth
                # Prioritize MIS real-time batch for the active/default group + indices,
                # while all 2,370+ TWSE/TPEx stocks across every group come from full-market snapshot.
                req_gidx_raw = qs_xq.get("group_idx", [""])[0].strip()
                priority_codes: set[str] = {"TAIEX", "TPEx"}
                if parsed_groups:
                    if req_gidx_raw.isdigit() and int(req_gidx_raw) < len(parsed_groups):
                        prio_grp = parsed_groups[int(req_gidx_raw)]
                    else:
                        prio_grp = next((g for g in parsed_groups if g.get("isDefault")), parsed_groups[0])
                    for r in prio_grp.get("items", []):
                        if r.get("kind") == "item" and r.get("code"):
                            priority_codes.add(r["code"])

                unified_quotes = get_unified_quotes_for_symbols(
                    all_symbols,
                    live_dde_quotes=live_snap,
                    include_mis_batch=True,
                    mis_priority_codes=priority_codes,
                )

                groups = []
                for g in parsed_groups:
                    enriched_rows = []
                    for r in g["items"]:
                        if r["kind"] != "item":
                            enriched_rows.append(r)
                            continue
                        q = unified_quotes.get(r["code"])
                        enriched_rows.append({
                            **r,
                            "price": q.get("price") if q else None,
                            "prevClose": q.get("prevClose") if q else None,
                            "volume": q.get("volume") if q else None,
                            "quoteSource": q.get("source") if q else None,
                        })
                    groups.append({**g, "items": enriched_rows})

                self._send_json({
                    "ok": True,
                    "source": str(xml_path),
                    "snapshotStats": get_snapshot_stats(),
                    "groups": groups,
                })
            except Exception as err:  # noqa: BLE001
                self._send_json({"ok": False, "error": str(err), "groups": []})
            return

        if parsed.path == "/api/xq_group_quotes":
            # 超輕量即時報價端點：僅針對目前檢視的單一報價組合標的（免重讀 XML、免回傳全 47 組 2MB 資料）
            # 優先使用記憶體內 XQ DDE，其餘以並行鉅亨網即時批次 (ttl=2s) + TAIFEX 期貨即時補齊
            try:
                qs_q = urllib.parse.parse_qs(parsed.query)
                codes_raw = qs_q.get("codes", [""])[0].strip()
                vis_raw = qs_q.get("visible", [""])[0].strip()
                pairs: list[tuple[str, str]] = []
                seen_c: set[str] = set()
                for tok in codes_raw.split(","):
                    tok = tok.strip()
                    if not tok:
                        continue
                    if ":" in tok:
                        c, m = tok.split(":", 1)
                    else:
                        c, m = tok, ""
                    c = c.strip()
                    if not c or c in seen_c:
                        continue
                    seen_c.add(c)
                    pairs.append((c, m.strip() or resolve_symbol_market(c, "")))
                    if len(pairs) >= 320:
                        break

                if vis_raw:
                    vis_items: list[dict[str, str]] = []
                    for vtok in vis_raw.split(","):
                        vtok = vtok.strip()
                        if not vtok:
                            continue
                        vc, vm = vtok.split(":", 1) if ":" in vtok else (vtok, "")
                        vc = vc.strip()
                        if vc:
                            vis_items.append({"code": vc, "market": vm.strip() or resolve_symbol_market(vc, "")})
                    if vis_items:
                        self.store.set_visible_stocks(vis_items)

                live_snap = self.store.snapshot().get("quotes", {})
                in_premarket = is_premarket_tw_cash()
                tw_today_pm = dt.datetime.now(dt.timezone(dt.timedelta(hours=8))).strftime("%Y/%m/%d")
                vis_code_set = {x["code"] for x in vis_items} if vis_raw and "vis_items" in locals() else set()
                out_quotes: dict[str, dict[str, Any]] = {}
                need_fut: list[str] = []
                need_cnyes: list[tuple[str, str]] = []
                for c, m in pairs:
                    lq = live_snap.get(c)
                    is_live_dde = bool(lq and lq.get("source") == "xq_dde" and lq.get("price") is not None and (not in_premarket or m in {"fut", "idx"} or str(lq.get("date") or "") >= tw_today_pm))
                    is_live_pm_mis = bool(in_premarket and lq and lq.get("preMarket") and lq.get("source") == "twse_mis" and lq.get("price") is not None)
                    if is_live_dde or is_live_pm_mis:
                        out_quotes[c] = lq
                    elif m == "fut":
                        need_fut.append(c)
                    else:
                        need_cnyes.append((c, m))

                if need_fut:
                    try:
                        from data_gateway import fetch_taifex_live_futures
                        tf_map = fetch_taifex_live_futures(need_fut, ttl_sec=2.0)
                        for c in need_fut:
                            if c in tf_map:
                                out_quotes[c] = tf_map[c]
                            else:
                                need_cnyes.append((c, "fut"))
                    except Exception:
                        for c in need_fut:
                            need_cnyes.append((c, "fut"))

                # 盤前試搓時段 (08:30~08:59)：鉅亨僅有昨日收盤價，改優先以官方 TWSE/TPEx MIS 取得真實盤前試搓價(pz)
                if in_premarket and need_cnyes:
                    pm_cash = [(c, m) for c, m in need_cnyes if m in {"tse", "otc"}]
                    if vis_code_set:
                        pm_cash.sort(key=lambda pair: (0 if pair[0] in vis_code_set else 1))
                    pm_targets = pm_cash[:60]
                    if pm_targets:
                        try:
                            pm_map = fetch_mis_batch_quotes(pm_targets, chunk_size=25, max_workers=3)
                            if pm_map:
                                out_quotes.update(pm_map)
                                with self.store.lock:
                                    for pm_c, pm_q in pm_map.items():
                                        if pm_q and pm_q.get("price") is not None:
                                            ex_q = self.store.quotes.get(pm_c)
                                            if not (ex_q and ex_q.get("source") == "xq_dde" and str(ex_q.get("date") or "") >= tw_today_pm):
                                                self.store.quotes[pm_c] = pm_q
                        except Exception:
                            pass
                    need_cnyes = [(c, m) for c, m in need_cnyes if c not in out_quotes]

                if need_cnyes:
                    try:
                        from data_gateway import fetch_cnyes_live_batch
                        c_map = fetch_cnyes_live_batch(need_cnyes, ttl_sec=2.0)
                        out_quotes.update(c_map)
                    except Exception:
                        pass

                # 僅針對仍缺值的少數標的回退 MIS（避免全量撞限流）
                still_missing = [(c, m) for c, m in need_cnyes if c not in out_quotes and m != "fut"][:40]
                if still_missing:
                    try:
                        m_map = fetch_mis_batch_quotes(still_missing, chunk_size=20, max_workers=2)
                        out_quotes.update(m_map)
                    except Exception:
                        pass

                self._send_json({
                    "ok": True,
                    "count": len(out_quotes),
                    "marketOpen": is_market_open_tw(),
                    "quotes": out_quotes,
                })
            except Exception as err:  # noqa: BLE001
                self._send_json({"ok": False, "error": str(err), "quotes": {}})
            return

        if parsed.path == "/api/global_quotes":
            qs = urllib.parse.parse_qs(parsed.query)
            cat = qs.get("cat", [""])[0].strip() or None
            force = qs.get("force", ["0"])[0].strip() == "1"
            try:
                sys.path.insert(0, str(ROOT_DIR / "scripts"))
                from fetch_twse_data import fetch_global_quotes

                cache_key = cat or "all"
                now_ts = time.monotonic()
                cache_map = getattr(BridgeHandler, "_global_quotes_cache", {})
                cached = cache_map.get(cache_key)
                if cached and not force and (now_ts - cached[0]) < 12:
                    self._send_json(cached[1])
                    return

                out = fetch_global_quotes(cat)
                cache_map[cache_key] = (now_ts, out)
                BridgeHandler._global_quotes_cache = cache_map
                self._send_json(out)
            except Exception as err:  # noqa: BLE001
                self._send_json({"ok": False, "error": str(err), "categories": {}})
            return

        if parsed.path == "/api/special_quotes":
            qs = urllib.parse.parse_qs(parsed.query)
            force = qs.get("force", ["0"])[0].strip() == "1"
            try:
                sys.path.insert(0, str(ROOT_DIR / "scripts"))
                from fetch_twse_data import fetch_special_market_quotes

                now_ts = time.monotonic()
                market_open = is_market_open_tw()
                ttl_sec = 45.0 if market_open else 300.0
                cache = getattr(BridgeHandler, "_special_quotes_cache", None)
                if cache and not force and (now_ts - cache[0]) < ttl_sec:
                    self._send_json(cache[1])
                    return

                dde_snap = self.store.snapshot().get("quotes", {})
                out = fetch_special_market_quotes(
                    mis_batch_fetcher=fetch_mis_batch_quotes,
                    dde_quotes=dde_snap,
                    force_base=False,
                )
                # 當日已有即時/當日收盤快取時，若上游暫時異常降級為舊交易日資料，絕不覆蓋退回昨日（10 分鐘內保護）
                today_tw = dt.datetime.now(dt.timezone(dt.timedelta(hours=8))).strftime("%Y/%m/%d")
                if (
                    str(out.get("quoteDate") or "") < today_tw
                    and cache
                    and str(cache[1].get("quoteDate") or "") >= today_tw
                    and (now_ts - cache[0]) < 600.0
                ):
                    self._send_json(cache[1])
                    return

                if out.get("ok"):
                    BridgeHandler._special_quotes_cache = (now_ts, out)
                self._send_json(out)
            except Exception as err:  # noqa: BLE001
                self._send_json({"ok": False, "error": str(err), "byVol": [], "byGain": [], "byLoss": []})
            return

        if parsed.path == "/api/subscribe":
            qs = urllib.parse.parse_qs(parsed.query)
            code = qs.get("code", [""])[0].strip()
            market = qs.get("market", ["tse"])[0].strip()
            name = qs.get("name", [""])[0].strip()
            if not code or not all(ch.isalnum() or ch in "*&._-^=" for ch in code):
                self._send_json({"error": "Invalid stock code"}, status=400)
                return
            entry = self.store.ensure_subscribed(code, market, name)
            self._send_json({"ok": True, "subscribed": entry})
            return

        if parsed.path == "/api/historical":
            qs = urllib.parse.parse_qs(parsed.query)
            code = qs.get("code", [""])[0].strip()
            market = resolve_symbol_market(code, qs.get("market", [""])[0].strip())
            name = qs.get("name", [""])[0].strip()
            if not code or not all(ch.isalnum() or ch in "*&._-^=" for ch in code):
                self._send_json({"error": "Invalid stock code"}, status=400)
                return
            self.store.ensure_subscribed(code, market, name)

            safe_code = "".join(ch if (ch.isalnum() or ch in "._-") else "_" for ch in code)
            data_file = ROOT_DIR / "data" / f"{safe_code}.json"
            cache_file = ON_DEMAND_CACHE_DIR / f"{safe_code}.json"
            cu = code.upper()
            is_global = market == "global" or (
                cu not in {"TAIEX", "TPEX", "^TWII"}
                and not ("*" in cu or cu.startswith("FITX"))
                and (cu.startswith("^") or "=" in cu or "-USD" in cu or bool(re.fullmatch(r"[A-Z]{1,5}(?:\.[A-Z])?", cu)))
            )
            is_fut = not is_global and (market == "fut" or "*" in code or cu.startswith("FITX"))
            is_idx = not is_global and not is_fut and (market == "idx" or cu in {"TAIEX", "TPEX", "^TWII"})
            expected_date = _prev_weekday_str(dt.date.today()) if is_global else _expected_latest_daily_date_str()
            expected_hist_ver = "global_v1" if is_global else ("max_fut_v3" if is_fut else ("idx_vol_v4" if is_idx else "max_adj_v3"))
            mem_key = (code, expected_hist_ver, expected_date)
            with BridgeHandler._resp_cache_lock:
                mem_hit = BridgeHandler._hist_payload_cache.get(mem_key)
                if mem_hit and (time.monotonic() - mem_hit[0]) < 300.0:
                    merged_hit = _merge_today_live_bar(mem_hit[1], code, market, self.store)
                    self._send_json(merged_hit)
                    return

            stale_fallback = None
            with self._get_fetch_lock(code):
                for fp in (cache_file, data_file):
                    if fp.exists():
                        try:
                            raw_bytes = fp.read_bytes()
                            p_obj = json.loads(raw_bytes.decode("utf-8"))
                            kd = p_obj.get("klineData", [])
                            if p_obj.get("meta", {}).get("historyVersion") == expected_hist_ver and kd:
                                if not is_global and not is_fut and market != "idx":
                                    cleaned_kd = [
                                        b for b in kd
                                        if not ((float(b.get("volume") or 0) <= 0) and b.get("open") == b.get("high") == b.get("low") == b.get("close"))
                                    ]
                                    if len(cleaned_kd) != len(kd) and cleaned_kd:
                                        for idx_b in range(1, len(cleaned_kd)):
                                            cleaned_kd[idx_b]["prevClose"] = cleaned_kd[idx_b - 1]["close"]
                                            if "adjClose" in cleaned_kd[idx_b - 1]:
                                                cleaned_kd[idx_b]["adjPrevClose"] = cleaned_kd[idx_b - 1]["adjClose"]
                                        p_obj["klineData"] = cleaned_kd
                                        kd = cleaned_kd
                                        try:
                                            fp.write_text(json.dumps(p_obj, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
                                        except Exception:
                                            pass
                                if str(kd[-1].get("date", "")) >= expected_date:
                                    p_obj = _detect_and_heal_daily_gaps(p_obj, code, market, expected_date, is_fut, is_global)
                                    hist_max_entries = 8 if (sys.platform != "win32" or os.environ.get("RENDER")) else 32
                                    with BridgeHandler._resp_cache_lock:
                                        while len(BridgeHandler._hist_payload_cache) >= hist_max_entries:
                                            oldest_k = min(BridgeHandler._hist_payload_cache, key=lambda k: BridgeHandler._hist_payload_cache[k][0])
                                            BridgeHandler._hist_payload_cache.pop(oldest_k, None)
                                        BridgeHandler._hist_payload_cache[mem_key] = (time.monotonic(), p_obj)
                                    merged_obj = _merge_today_live_bar(p_obj, code, market, self.store)
                                    self._send_json(merged_obj)
                                    return
                                if stale_fallback is None:
                                    stale_fallback = p_obj
                        except Exception:  # noqa: BLE001
                            pass

                try:
                    sys.path.insert(0, str(ROOT_DIR / "scripts"))
                    from fetch_twse_data import fetch_single_stock

                    payload = fetch_single_stock(
                        code=code,
                        market=market,
                        name=name,
                        cache_dir=ON_DEMAND_CACHE_DIR,
                    )
                    if payload.get("klineData"):
                        clean_kd, _rej_kd = validate_kline_bars(
                            code=code,
                            bars=payload["klineData"],
                            market=market,
                            is_intraday=False,
                            source="historical",
                        )
                        if clean_kd:
                            payload["klineData"] = clean_kd
                    if payload.get("klineData"):
                        payload = _detect_and_heal_daily_gaps(payload, code, market, expected_date, is_fut, is_global)
                        hist_max_entries = 8 if (sys.platform != "win32" or os.environ.get("RENDER")) else 32
                        with BridgeHandler._resp_cache_lock:
                            while len(BridgeHandler._hist_payload_cache) >= hist_max_entries:
                                oldest_k = min(BridgeHandler._hist_payload_cache, key=lambda k: BridgeHandler._hist_payload_cache[k][0])
                                BridgeHandler._hist_payload_cache.pop(oldest_k, None)
                            BridgeHandler._hist_payload_cache[mem_key] = (time.monotonic(), payload)
                    merged_payload = _merge_today_live_bar(payload, code, market, self.store)
                    self._send_json(merged_payload)
                except Exception as err:  # noqa: BLE001
                    if stale_fallback is not None:
                        stale_healed = _detect_and_heal_daily_gaps(stale_fallback, code, market, expected_date, is_fut, is_global)
                        merged_stale = _merge_today_live_bar(stale_healed, code, market, self.store)
                        self._send_json(merged_stale)
                    else:
                        self._send_json({"error": f"Failed to fetch {code}: {err}"}, status=502)
            return

        if parsed.path == "/api/stream":
            self.send_response(200)
            self._send_cors_headers()
            self.send_header("Content-Type", "text/event-stream; charset=utf-8")
            self.send_header("Cache-Control", "no-cache, no-transform")
            self.send_header("X-Accel-Buffering", "no")
            self.send_header("Connection", "keep-alive")
            self.end_headers()

            cond = threading.Condition()
            with self.store.lock:
                self.store.subscribers.add(cond)
            try:
                self.wfile.write((":" + " " * 2048 + "\n\n").encode("utf-8"))
                self.wfile.flush()
                while True:
                    payload = json.dumps(self.store.snapshot(), ensure_ascii=False)
                    self.wfile.write(f"data: {payload}\n\n".encode("utf-8"))
                    self.wfile.flush()
                    with cond:
                        cond.wait(timeout=5.0)
            except (BrokenPipeError, ConnectionResetError, OSError):
                pass
            finally:
                with self.store.lock:
                    self.store.subscribers.discard(cond)
            return

        self._send_json({"error": "Not found"}, status=404)


def main() -> None:
    ON_DEMAND_CACHE_DIR.mkdir(parents=True, exist_ok=True)
    default_port = int(os.environ.get("PORT", "8765") or "8765")
    parser = argparse.ArgumentParser(description="XQ Direct DDE + TWSE MIS Local/Cloud Bridge")
    parser.add_argument("--host", default="0.0.0.0")
    parser.add_argument("--port", type=int, default=default_port)
    parser.add_argument("--services", default="XQLite,XQ", help="Comma-separated DDE service names")
    parser.add_argument("--topic", default="Quote")
    parser.add_argument("--interval", type=float, default=1.0, help="Polling interval in seconds")
    parser.add_argument("--no-mis-fallback", action="store_true", help="Disable TWSE MIS fallback")
    parser.add_argument("--dde-worker", action="store_true", help="Run isolated DDEML worker process")
    args = parser.parse_args()

    services = [s.strip() for s in args.services.split(",") if s.strip()]
    if args.dde_worker:
        run_dde_worker(services, args.topic, args.interval)
        return

    cfg = json.loads(CONFIG_PATH.read_text(encoding="utf-8"))
    stocks = cfg["stocks"]

    store = LiveQuoteStore(
        stocks=stocks,
        dde_services=services,
        dde_topic=args.topic,
        enable_mis_fallback=not args.no_mis_fallback,
    )
    stop_event = threading.Event()
    poller = threading.Thread(
        target=poll_dde_and_mis,
        args=(store, stop_event, args.interval),
        daemon=True,
    )
    poller.start()

    def _prewarm_caches() -> None:
        # Render 免費雲端僅有 512MB RAM：停用開機全市場與期貨分K預熱，改為按需載入避免 OOM 重啟循環
        if sys.platform != "win32" or os.environ.get("RENDER"):
            return
        stop_event.wait(1.0)
        if stop_event.is_set():
            return
        try:
            fetch_full_market_snapshot()
        except Exception:
            pass
        try:
            fetch_taifex_historical_1m()
        except Exception:
            pass
        try:
            sys.path.insert(0, str(ROOT_DIR / "scripts"))
            from fetch_twse_data import fetch_quarterly_margins, fetch_valuation_cached

            fetch_valuation_cached("2330", "tse")
            fetch_quarterly_margins({"2330"}, "tse")
        except Exception:
            pass

    threading.Thread(target=_prewarm_caches, daemon=True).start()

    def _idle_memory_reclaimer() -> None:
        # 雲端環境閒置滿 60 分鐘無使用者連線時，自動釋放記憶體快取並 GC，降低休眠前 RAM 佔用
        if sys.platform == "win32" and not os.environ.get("RENDER"):
            return
        reclaimed_for_idle = False
        while not stop_event.wait(300.0):
            idle_sec = time.monotonic() - BridgeHandler._last_user_activity_ts
            if idle_sec >= 3600.0:
                if not reclaimed_for_idle:
                    BridgeHandler._reclaim_idle_memory()
                    reclaimed_for_idle = True
            else:
                reclaimed_for_idle = False

    threading.Thread(target=_idle_memory_reclaimer, daemon=True).start()

    BridgeHandler.store = store
    server = ThreadingHTTPServer((args.host, args.port), BridgeHandler)
    print(f"XQ Bridge listening on http://{args.host}:{args.port}")
    print(f"DDE targets: services={services}, topic={args.topic}, MIS fallback={not args.no_mis_fallback}")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nStopping XQ Bridge...")
    finally:
        stop_event.set()
        server.server_close()


if __name__ == "__main__":
    main()
