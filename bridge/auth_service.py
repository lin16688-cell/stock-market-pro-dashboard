#!/usr/bin/env python3
"""Role-based authentication & user management service with GitHub Private Gist sync.

Roles (descending privilege):
  5. super_admin   - 最高管理權限 (creator account: full access + create/edit/delete users)
  4. core_admin    - 核心管理權限 (full access + edit/delete existing users, CANNOT create new users)
  3. diamond       - 鑽石級       (all trading/analytics features, no admin panel)
  2. gold          - 黃金級       (all features except admin, realtime screener, investment report)
  1. standard_plus - 一般高級     (main chart w/ all indicators, subcharts, AI buy/sell, custom conditions)
"""

from __future__ import annotations

import base64
import datetime as dt
import hashlib
import hmac
import json
import os
import secrets
import threading
import time
import urllib.error
import urllib.request
from pathlib import Path
from typing import Any

TZ_TW = dt.timezone(dt.timedelta(hours=8))

ROLE_META: dict[str, dict[str, Any]] = {
    "super_admin": {
        "level": 5,
        "label": "最高管理權限",
        "shortLabel": "最高管理",
        "canAdmin": True,
        "canCreateUsers": True,
        "canManageUsers": True,
    },
    "core_admin": {
        "level": 4,
        "label": "核心管理權限",
        "shortLabel": "核心管理",
        "canAdmin": True,
        "canCreateUsers": False,
        "canManageUsers": True,
    },
    "diamond": {
        "level": 3,
        "label": "鑽石級",
        "shortLabel": "鑽石級",
        "canAdmin": False,
        "canCreateUsers": False,
        "canManageUsers": False,
    },
    "gold": {
        "level": 2,
        "label": "黃金級",
        "shortLabel": "黃金級",
        "canAdmin": False,
        "canCreateUsers": False,
        "canManageUsers": False,
    },
    "standard_plus": {
        "level": 1,
        "label": "一般高級",
        "shortLabel": "一般高級",
        "canAdmin": False,
        "canCreateUsers": False,
        "canManageUsers": False,
    },
}

GIST_FILENAME = "stock_dashboard_auth_users.json"


def _b64u_encode(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def _b64u_decode(s: str) -> bytes:
    pad = "=" * (-len(s) % 4)
    return base64.urlsafe_b64decode(s + pad)


def hash_password(password: str, salt_hex: str | None = None) -> str:
    salt = bytes.fromhex(salt_hex) if salt_hex else secrets.token_bytes(16)
    dk = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt, 120_000)
    return f"pbkdf2_sha256$120000${salt.hex()}${dk.hex()}"


def verify_password(password: str, stored_hash: str) -> bool:
    try:
        parts = str(stored_hash or "").split("$")
        if len(parts) != 4 or parts[0] != "pbkdf2_sha256":
            return False
        iters = int(parts[1])
        salt = bytes.fromhex(parts[2])
        expected = bytes.fromhex(parts[3])
        actual = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt, iters)
        return hmac.compare_digest(actual, expected)
    except Exception:
        return False


def today_tw_str() -> str:
    return dt.datetime.now(TZ_TW).strftime("%Y-%m-%d")


def _normalize_date_str(val: Any) -> str:
    s = str(val or "").strip().replace("/", "-")
    if not s:
        return ""
    try:
        d = dt.datetime.strptime(s[:10], "%Y-%m-%d").date()
        return d.strftime("%Y-%m-%d")
    except Exception:
        return ""


def check_user_access_window(user: dict[str, Any]) -> tuple[bool, str]:
    if not user.get("enabled", True):
        return False, "此帳號已停用，請聯繫管理員"
    today = today_tw_str()
    start_d = _normalize_date_str(user.get("startDate"))
    end_d = _normalize_date_str(user.get("endDate"))
    if start_d and today < start_d:
        return False, f"授權尚未開始（啟用日：{start_d}）"
    if end_d and today > end_d:
        return False, f"授權已到期（結束日：{end_d}），請聯繫管理員續約"
    return True, ""


def compute_user_status_tag(user: dict[str, Any]) -> str:
    if not user.get("enabled", True):
        return "disabled"
    today = today_tw_str()
    start_d = _normalize_date_str(user.get("startDate"))
    end_d = _normalize_date_str(user.get("endDate"))
    if start_d and today < start_d:
        return "scheduled"
    if end_d and today > end_d:
        return "expired"
    return "active"


def sanitize_user_public(user: dict[str, Any]) -> dict[str, Any]:
    role = str(user.get("role") or "standard_plus")
    if role not in ROLE_META:
        role = "standard_plus"
    meta = ROLE_META[role]
    return {
        "username": str(user.get("username") or ""),
        "displayName": str(user.get("displayName") or user.get("username") or ""),
        "role": role,
        "roleLabel": meta["label"],
        "roleShortLabel": meta["shortLabel"],
        "roleLevel": meta["level"],
        "canAdmin": meta["canAdmin"],
        "canCreateUsers": meta["canCreateUsers"],
        "canManageUsers": meta["canManageUsers"],
        "isCreator": bool(user.get("isCreator")),
        "enabled": bool(user.get("enabled", True)),
        "startDate": _normalize_date_str(user.get("startDate")),
        "endDate": _normalize_date_str(user.get("endDate")),
        "status": compute_user_status_tag(user),
        "note": str(user.get("note") or ""),
        "createdAt": str(user.get("createdAt") or ""),
        "updatedAt": str(user.get("updatedAt") or ""),
        "lastLoginAt": str(user.get("lastLoginAt") or ""),
    }


class AuthService:
    def __init__(self, cache_dir: Path) -> None:
        self.cache_dir = cache_dir
        self.config_path = cache_dir / "auth_config.json"
        self.users_path = cache_dir / "auth_users.json"
        self._lock = threading.RLock()
        self._last_gist_pull_ts = 0.0
        self._cache_store: dict[str, Any] | None = None
        self.cache_dir.mkdir(parents=True, exist_ok=True)

    def _load_runtime_config(self) -> dict[str, str]:
        cfg: dict[str, str] = {}
        if self.config_path.exists():
            try:
                raw = json.loads(self.config_path.read_text(encoding="utf-8"))
                if isinstance(raw, dict):
                    for k in ("gistToken", "gistId", "signingSecret", "creatorUsername"):
                        if raw.get(k):
                            cfg[k] = str(raw[k]).strip()
            except Exception:
                pass
        env_token = os.environ.get("AUTH_GIST_TOKEN", "").strip()
        env_gist = os.environ.get("AUTH_GIST_ID", "").strip()
        env_secret = os.environ.get("AUTH_SIGNING_SECRET", "").strip()
        env_creator = os.environ.get("AUTH_CREATOR_USERNAME", "").strip()
        if env_token:
            cfg["gistToken"] = env_token
        if env_gist:
            cfg["gistId"] = env_gist
        if env_secret:
            cfg["signingSecret"] = env_secret
        if env_creator:
            cfg["creatorUsername"] = env_creator
        if not cfg.get("signingSecret"):
            # Fallback deterministic-or-local secret saved to auth_config.json
            sec = secrets.token_hex(32)
            cfg["signingSecret"] = sec
            self._save_local_config(cfg)
        if not cfg.get("creatorUsername"):
            cfg["creatorUsername"] = "lin16688"
        return cfg

    def _save_local_config(self, cfg: dict[str, str]) -> None:
        try:
            self.cache_dir.mkdir(parents=True, exist_ok=True)
            tmp = self.config_path.with_suffix(".tmp")
            tmp.write_text(json.dumps(cfg, ensure_ascii=False, indent=2), encoding="utf-8")
            tmp.replace(self.config_path)
        except Exception:
            pass

    def _gist_request(self, method: str, url: str, token: str, body_obj: dict[str, Any] | None = None) -> dict[str, Any] | None:
        headers = {
            "Authorization": f"Bearer {token}",
            "Accept": "application/vnd.github+json",
            "User-Agent": "stock-market-pro-dashboard-auth",
            "X-GitHub-Api-Version": "2022-11-28",
        }
        data = None
        if body_obj is not None:
            data = json.dumps(body_obj, ensure_ascii=False).encode("utf-8")
            headers["Content-Type"] = "application/json; charset=utf-8"
        req = urllib.request.Request(url, data=data, headers=headers, method=method)
        try:
            with urllib.request.urlopen(req, timeout=10) as resp:
                return json.loads(resp.read().decode("utf-8"))
        except Exception:
            return None

    def _pull_from_gist(self, cfg: dict[str, str]) -> dict[str, Any] | None:
        token = cfg.get("gistToken", "")
        gist_id = cfg.get("gistId", "")
        if not token or not gist_id:
            return None
        res = self._gist_request("GET", f"https://api.github.com/gists/{gist_id}", token)
        if not isinstance(res, dict):
            return None
        files = res.get("files") or {}
        fobj = files.get(GIST_FILENAME)
        if not isinstance(fobj, dict):
            return None
        content = fobj.get("content")
        if not isinstance(content, str) or not content.strip():
            return None
        try:
            parsed = json.loads(content)
            if isinstance(parsed, dict) and isinstance(parsed.get("users"), list):
                return parsed
        except Exception:
            pass
        return None

    def _push_to_gist(self, cfg: dict[str, str], store: dict[str, Any]) -> bool:
        token = cfg.get("gistToken", "")
        gist_id = cfg.get("gistId", "")
        if not token or not gist_id:
            return False
        payload = {
            "files": {
                GIST_FILENAME: {
                    "content": json.dumps(store, ensure_ascii=False, indent=2),
                }
            }
        }
        res = self._gist_request("PATCH", f"https://api.github.com/gists/{gist_id}", token, payload)
        return isinstance(res, dict) and bool(res.get("id"))

    def _read_local_store(self) -> dict[str, Any] | None:
        if not self.users_path.exists():
            return None
        try:
            parsed = json.loads(self.users_path.read_text(encoding="utf-8"))
            if isinstance(parsed, dict) and isinstance(parsed.get("users"), list):
                return parsed
        except Exception:
            pass
        return None

    def _write_local_store(self, store: dict[str, Any]) -> None:
        try:
            self.cache_dir.mkdir(parents=True, exist_ok=True)
            tmp = self.users_path.with_suffix(".tmp")
            tmp.write_text(json.dumps(store, ensure_ascii=False, indent=2), encoding="utf-8")
            tmp.replace(self.users_path)
        except Exception:
            pass

    def load_store(self, force_remote: bool = False) -> dict[str, Any]:
        with self._lock:
            cfg = self._load_runtime_config()
            now_m = time.monotonic()
            local_store = self._cache_store or self._read_local_store()
            should_pull = force_remote or (now_m - self._last_gist_pull_ts >= 25.0) or (local_store is None)
            if should_pull and cfg.get("gistToken") and cfg.get("gistId"):
                remote = self._pull_from_gist(cfg)
                self._last_gist_pull_ts = now_m
                if remote is not None:
                    local_ver = int((local_store or {}).get("updatedAt") or 0)
                    remote_ver = int(remote.get("updatedAt") or 0)
                    if local_store is None or remote_ver >= local_ver:
                        local_store = remote
                        self._write_local_store(remote)
            if local_store is None:
                now_iso = dt.datetime.now(TZ_TW).isoformat(timespec="seconds")
                creator_u = cfg.get("creatorUsername") or "lin16688"
                local_store = {
                    "version": 1,
                    "updatedAt": int(time.time() * 1000),
                    "users": [
                        {
                            "username": creator_u,
                            "displayName": "最高管理者",
                            "role": "super_admin",
                            "isCreator": True,
                            "enabled": True,
                            "startDate": today_tw_str(),
                            "endDate": "",
                            "note": "系統建立者最高管理帳號",
                            "passwordHash": hash_password(os.environ.get("AUTH_CREATOR_INIT_PASSWORD") or "Admin@2026"),
                            "createdAt": now_iso,
                            "updatedAt": now_iso,
                            "lastLoginAt": "",
                        }
                    ],
                }
                self._write_local_store(local_store)
                self._push_to_gist(cfg, local_store)
            self._cache_store = local_store
            return local_store

    def save_store(self, store: dict[str, Any]) -> bool:
        with self._lock:
            cfg = self._load_runtime_config()
            store["updatedAt"] = int(time.time() * 1000)
            self._cache_store = store
            self._write_local_store(store)
            pushed = self._push_to_gist(cfg, store)
            if pushed:
                self._last_gist_pull_ts = time.monotonic()
            return pushed

    def _find_user(self, store: dict[str, Any], username: str) -> dict[str, Any] | None:
        u_low = str(username or "").strip().lower()
        for u in store.get("users", []):
            if str(u.get("username") or "").strip().lower() == u_low:
                return u
        return None

    def issue_token(self, user: dict[str, Any], remember: bool = True) -> str:
        cfg = self._load_runtime_config()
        secret = cfg["signingSecret"].encode("utf-8")
        now_s = int(time.time())
        ttl = 7 * 86400 if remember else 12 * 3600
        payload = {
            "u": str(user["username"]),
            "r": str(user.get("role") or "standard_plus"),
            "iat": now_s,
            "exp": now_s + ttl,
        }
        p_b64 = _b64u_encode(json.dumps(payload, separators=(",", ":")).encode("utf-8"))
        sig = hmac.new(secret, p_b64.encode("ascii"), hashlib.sha256).digest()
        return f"{p_b64}.{_b64u_encode(sig)}"

    def verify_token(self, token: str, force_remote: bool = False) -> tuple[dict[str, Any] | None, str]:
        tok = str(token or "").strip()
        if not tok or "." not in tok:
            return None, "尚未登入"
        try:
            p_b64, sig_b64 = tok.split(".", 1)
            cfg = self._load_runtime_config()
            secret = cfg["signingSecret"].encode("utf-8")
            expected_sig = hmac.new(secret, p_b64.encode("ascii"), hashlib.sha256).digest()
            actual_sig = _b64u_decode(sig_b64)
            if not hmac.compare_digest(actual_sig, expected_sig):
                return None, "登入憑證無效，請重新登入"
            payload = json.loads(_b64u_decode(p_b64).decode("utf-8"))
            if int(payload.get("exp") or 0) < int(time.time()):
                return None, "登入已過期，請重新登入"
            store = self.load_store(force_remote=force_remote)
            user = self._find_user(store, str(payload.get("u") or ""))
            if not user:
                return None, "此帳號不存在或已被刪除"
            ok_win, err_msg = check_user_access_window(user)
            if not ok_win:
                return None, err_msg
            return user, ""
        except Exception:
            return None, "登入憑證驗證失敗，請重新登入"

    def login(self, username: str, password: str, remember: bool = True) -> dict[str, Any]:
        u_clean = str(username or "").strip()
        p_clean = str(password or "")
        if not u_clean or not p_clean:
            return {"ok": False, "error": "請輸入帳號與密碼"}
        store = self.load_store(force_remote=True)
        user = self._find_user(store, u_clean)
        if not user or not verify_password(p_clean, str(user.get("passwordHash") or "")):
            return {"ok": False, "error": "帳號或密碼錯誤"}
        ok_win, err_msg = check_user_access_window(user)
        if not ok_win:
            return {"ok": False, "error": err_msg}
        user["lastLoginAt"] = dt.datetime.now(TZ_TW).isoformat(timespec="seconds")
        # Save lastLoginAt best-effort
        try:
            self.save_store(store)
        except Exception:
            pass
        token = self.issue_token(user, remember=remember)
        return {
            "ok": True,
            "token": token,
            "user": sanitize_user_public(user),
        }

    def auto_login_local_creator(self) -> dict[str, Any]:
        store = self.load_store(force_remote=False)
        creator = next((u for u in store.get("users", []) if u.get("isCreator")), None)
        if not creator:
            creator = next((u for u in store.get("users", []) if u.get("role") == "super_admin"), None)
        if not creator:
            return {"ok": False, "error": "找不到最高管理者帳號"}
        token = self.issue_token(creator, remember=True)
        return {
            "ok": True,
            "autoLocal": True,
            "token": token,
            "user": sanitize_user_public(creator),
        }

    def change_own_password(self, caller: dict[str, Any], old_pwd: str, new_pwd: str) -> dict[str, Any]:
        if len(new_pwd or "") < 4:
            return {"ok": False, "error": "新密碼長度至少需 4 碼"}
        with self._lock:
            store = self.load_store(force_remote=True)
            user = self._find_user(store, str(caller.get("username") or ""))
            if not user:
                return {"ok": False, "error": "找不到帳號"}
            if not verify_password(old_pwd or "", str(user.get("passwordHash") or "")):
                return {"ok": False, "error": "目前密碼不正確"}
            user["passwordHash"] = hash_password(new_pwd)
            user["updatedAt"] = dt.datetime.now(TZ_TW).isoformat(timespec="seconds")
            synced = self.save_store(store)
            return {"ok": True, "synced": synced}

    def list_users_for_admin(self, caller: dict[str, Any]) -> dict[str, Any]:
        role = str(caller.get("role") or "")
        if role not in {"super_admin", "core_admin"}:
            return {"ok": False, "error": "權限不足", "status": 403}
        store = self.load_store(force_remote=True)
        cfg = self._load_runtime_config()
        users = [sanitize_user_public(u) for u in store.get("users", [])]
        users.sort(key=lambda x: (-int(x["roleLevel"]), 0 if x["isCreator"] else 1, x["username"].lower()))
        return {
            "ok": True,
            "gistSynced": bool(cfg.get("gistToken") and cfg.get("gistId")),
            "caller": sanitize_user_public(caller),
            "users": users,
        }

    def admin_mutate_user(self, caller: dict[str, Any], payload: dict[str, Any]) -> dict[str, Any]:
        caller_role = str(caller.get("role") or "")
        caller_uname = str(caller.get("username") or "").strip().lower()
        if caller_role not in {"super_admin", "core_admin"}:
            return {"ok": False, "error": "權限不足", "status": 403}

        action = str(payload.get("action") or "").strip().lower()
        now_iso = dt.datetime.now(TZ_TW).isoformat(timespec="seconds")

        with self._lock:
            store = self.load_store(force_remote=True)

            if action == "create":
                if caller_role != "super_admin":
                    return {"ok": False, "error": "權限不足：核心管理權限不可創建新的使用者帳號", "status": 403}
                uname = str(payload.get("username") or "").strip()
                if not uname or len(uname) < 2 or len(uname) > 32 or not all(ch.isalnum() or ch in "._-@" for ch in uname):
                    return {"ok": False, "error": "帳號需為 2~32 字元英數或 . _ - @", "status": 400}
                if self._find_user(store, uname):
                    return {"ok": False, "error": f"帳號 {uname} 已存在", "status": 409}
                pwd = str(payload.get("password") or "")
                if len(pwd) < 4:
                    return {"ok": False, "error": "密碼長度至少需 4 碼", "status": 400}
                role = str(payload.get("role") or "standard_plus").strip()
                if role not in ROLE_META:
                    return {"ok": False, "error": "無效的權限等級", "status": 400}
                start_d = _normalize_date_str(payload.get("startDate"))
                end_d = _normalize_date_str(payload.get("endDate"))
                if start_d and end_d and end_d < start_d:
                    return {"ok": False, "error": "授權結束日不可早於啟用日", "status": 400}
                new_u = {
                    "username": uname,
                    "displayName": str(payload.get("displayName") or uname).strip()[:30] or uname,
                    "role": role,
                    "isCreator": False,
                    "enabled": bool(payload.get("enabled", True)),
                    "startDate": start_d,
                    "endDate": end_d,
                    "note": str(payload.get("note") or "").strip()[:120],
                    "passwordHash": hash_password(pwd),
                    "createdAt": now_iso,
                    "updatedAt": now_iso,
                    "lastLoginAt": "",
                }
                store.setdefault("users", []).append(new_u)
                synced = self.save_store(store)
                return {"ok": True, "synced": synced, "user": sanitize_user_public(new_u)}

            if action == "update":
                target_uname = str(payload.get("username") or "").strip()
                target = self._find_user(store, target_uname)
                if not target:
                    return {"ok": False, "error": "找不到指定帳號", "status": 404}
                if target.get("isCreator") and caller_role != "super_admin":
                    return {"ok": False, "error": "不可修改最高管理者（建立者）帳號", "status": 403}
                if "displayName" in payload:
                    dn = str(payload.get("displayName") or "").strip()[:30]
                    if dn:
                        target["displayName"] = dn
                if "role" in payload:
                    new_role = str(payload.get("role") or "").strip()
                    if new_role not in ROLE_META:
                        return {"ok": False, "error": "無效的權限等級", "status": 400}
                    if target.get("isCreator") and new_role != "super_admin":
                        return {"ok": False, "error": "建立者帳號必須維持最高管理權限", "status": 400}
                    if caller_role != "super_admin" and new_role == "super_admin":
                        return {"ok": False, "error": "核心管理權限不可指派最高管理權限", "status": 403}
                    target["role"] = new_role
                if "enabled" in payload:
                    if target.get("isCreator") and not bool(payload.get("enabled")):
                        return {"ok": False, "error": "不可停用建立者帳號", "status": 400}
                    target["enabled"] = bool(payload.get("enabled"))
                if "startDate" in payload:
                    target["startDate"] = _normalize_date_str(payload.get("startDate"))
                if "endDate" in payload:
                    target["endDate"] = _normalize_date_str(payload.get("endDate"))
                if target.get("startDate") and target.get("endDate") and target["endDate"] < target["startDate"]:
                    return {"ok": False, "error": "授權結束日不可早於啟用日", "status": 400}
                if "note" in payload:
                    target["note"] = str(payload.get("note") or "").strip()[:120]
                new_pwd = str(payload.get("newPassword") or "")
                if new_pwd:
                    if len(new_pwd) < 4:
                        return {"ok": False, "error": "新密碼長度至少需 4 碼", "status": 400}
                    target["passwordHash"] = hash_password(new_pwd)
                target["updatedAt"] = now_iso
                synced = self.save_store(store)
                return {"ok": True, "synced": synced, "user": sanitize_user_public(target)}

            if action == "delete":
                target_uname = str(payload.get("username") or "").strip()
                target = self._find_user(store, target_uname)
                if not target:
                    return {"ok": False, "error": "找不到指定帳號", "status": 404}
                if target.get("isCreator"):
                    return {"ok": False, "error": "不可刪除最高管理者（建立者）帳號", "status": 403}
                if str(target.get("username") or "").strip().lower() == caller_uname:
                    return {"ok": False, "error": "不可刪除目前登入中的自己帳號", "status": 400}
                if caller_role != "super_admin" and target.get("role") == "super_admin":
                    return {"ok": False, "error": "核心管理權限不可刪除最高管理帳號", "status": 403}
                store["users"] = [
                    u for u in store.get("users", [])
                    if str(u.get("username") or "").strip().lower() != target_uname.lower()
                ]
                synced = self.save_store(store)
                return {"ok": True, "synced": synced, "deleted": target_uname}

            return {"ok": False, "error": "不支援的操作類型", "status": 400}
