#!/usr/bin/env python3
"""Run Cloudflare Quick Tunnel for XQ Bridge and sync public URL to data/tunnel_url.json."""

from __future__ import annotations

import datetime as dt
import json
import re
import subprocess
import sys
import threading
import time
import urllib.request
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent.parent
CF_EXE = ROOT_DIR / "bridge" / "cloudflared.exe"
LOG_FILE = ROOT_DIR / "bridge" / "tunnel.log"
SYNC_LOG_FILE = ROOT_DIR / "bridge" / "tunnel_sync.log"
TUNNEL_JSON = ROOT_DIR / "data" / "tunnel_url.json"
URL_RE = re.compile(r"https://[a-z0-9-]+\.trycloudflare\.com")


def _log_sync(msg: str) -> None:
    try:
        ts = dt.datetime.now(dt.timezone(dt.timedelta(hours=8))).isoformat(timespec="seconds")
        with SYNC_LOG_FILE.open("a", encoding="utf-8") as fp:
            fp.write(f"[{ts}] {msg}\n")
    except Exception:
        pass


def _run_git(args: list[str], flags: int) -> subprocess.CompletedProcess[str]:
    git_base = ["git", "-c", f"safe.directory={ROOT_DIR.as_posix()}"]
    return subprocess.run(
        [*git_base, *args],
        cwd=ROOT_DIR,
        creationflags=flags,
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
        check=False,
    )


def _remote_tunnel_url(flags: int) -> str:
    try:
        res = _run_git(["show", "origin/main:data/tunnel_url.json"], flags)
        if res.returncode == 0 and res.stdout.strip():
            return str(json.loads(res.stdout).get("url", ""))
    except Exception:
        pass
    return ""


def sync_tunnel_url(url: str) -> None:
    try:
        flags = getattr(subprocess, "CREATE_NO_WINDOW", 0)
        old_obj: dict[str, str] = {}
        if TUNNEL_JSON.exists():
            try:
                old_obj = json.loads(TUNNEL_JSON.read_text(encoding="utf-8"))
            except Exception:
                old_obj = {}
        old = str(old_obj.get("url", ""))
        if old != url:
            payload: dict[str, str] = {
                "url": url,
                "updatedAt": dt.datetime.now(dt.timezone(dt.timedelta(hours=8))).isoformat(timespec="seconds"),
            }
            if isinstance(old_obj.get("cloudUrl"), str) and old_obj.get("cloudUrl", "").strip():
                payload["cloudUrl"] = old_obj["cloudUrl"].strip()
            TUNNEL_JSON.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
            _run_git(["add", "data/tunnel_url.json"], flags)
            c_res = _run_git(["commit", "-m", "chore: update remote mobile tunnel URL"], flags)
            _log_sync(f"commit rc={c_res.returncode} url={url} err={(c_res.stderr or '').strip()[:160]}")
        elif _remote_tunnel_url(flags) == url:
            return

        # 避免開機當下網路尚未就緒或遠端有新提交導致 push 靜默失敗；
        # 嚴禁因 data/*.json 暫存衝突留下 <<<<<<< 損毀檔：先清理非 tunnel_url 的 data 髒改，失敗則立刻 abort rebase
        for attempt, delay_sec in enumerate([0, 5, 10, 20, 30, 30], start=1):
            if delay_sec:
                time.sleep(delay_sec)
            _run_git(["rebase", "--abort"], flags)
            _run_git(["checkout", "--", "data/2330.json", "data/2317.json", "data/2454.json", "data/TAIEX.json", "data/TPEx.json", "data/FITXN_1.json", "data/mops_cache.json"], flags)
            pull_res = _run_git(["pull", "--rebase", "--autostash", "origin", "main"], flags)
            if pull_res.returncode != 0:
                _run_git(["rebase", "--abort"], flags)
                _log_sync(f"pull rebase conflict aborted attempt={attempt} err={(pull_res.stderr or '').strip()[:180]}")
                continue
            push_res = _run_git(["push", "origin", "main"], flags)
            if push_res.returncode == 0:
                _log_sync(f"push OK attempt={attempt} url={url}")
                return
            _log_sync(
                f"push retry attempt={attempt} pull_rc={pull_res.returncode} push_rc={push_res.returncode} "
                f"err={(push_res.stderr or pull_res.stderr or '').strip()[:200]}"
            )
    except Exception as exc:
        _log_sync(f"sync_tunnel_url exception: {exc!r}")


def _http_ok(url: str, timeout: float = 5.0) -> bool:
    try:
        req = urllib.request.Request(url, headers={"Cache-Control": "no-store"})
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            return 200 <= resp.status < 300
    except Exception:
        return False


def main() -> None:
    if not CF_EXE.exists():
        raise FileNotFoundError(f"Missing {CF_EXE}")
    flags = getattr(subprocess, "CREATE_NO_WINDOW", 0)
    cmd = [str(CF_EXE), "tunnel", "--no-autoupdate", "--url", "http://127.0.0.1:8765"]
    fail_boot_streak = 0
    while True:
        proc = subprocess.Popen(
            cmd,
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
            text=True,
            encoding="utf-8",
            errors="replace",
            creationflags=flags,
        )
        synced = False
        url_verified = False
        current_url = ""
        stop_evt = threading.Event()

        def _verify_and_sync(target_url: str) -> None:
            nonlocal url_verified, fail_boot_streak
            for _ in range(18):
                if stop_evt.is_set() or proc.poll() is not None:
                    return
                if _http_ok(f"{target_url}/api/status", timeout=6.0):
                    url_verified = True
                    fail_boot_streak = 0
                    sync_tunnel_url(target_url)
                    return
                if stop_evt.wait(5):
                    return
            _log_sync(f"tunnel URL failed DNS/HTTPS verification after 90s (skipping git push): {target_url}")

        def _watchdog() -> None:
            fail_streak = 0
            # Give initial tunnel startup + DNS propagation 95s before probing
            if stop_evt.wait(95):
                return
            while not stop_evt.is_set() and proc.poll() is None:
                if current_url:
                    pub_ok = _http_ok(f"{current_url}/api/status", timeout=6.0)
                    if pub_ok:
                        fail_streak = 0
                        if not url_verified:
                            _verify_and_sync(current_url)
                    else:
                        local_ok = _http_ok("http://127.0.0.1:8765/api/status", timeout=3.0)
                        if local_ok:
                            fail_streak += 1
                            _log_sync(f"watchdog probe failed ({fail_streak}/3) for {current_url}")
                            if fail_streak >= 3:
                                _log_sync(f"watchdog restarting dead tunnel {current_url}")
                                try:
                                    proc.terminate()
                                except Exception:
                                    pass
                                return
                if stop_evt.wait(45):
                    return

        wd_thread = threading.Thread(target=_watchdog, daemon=True)
        wd_thread.start()
        reg_err_streak = 0
        try:
            with LOG_FILE.open("w", encoding="utf-8") as log_fp:
                if proc.stdout:
                    for line in proc.stdout:
                        log_fp.write(line)
                        log_fp.flush()
                        if not synced:
                            m = URL_RE.search(line)
                            if m and m.group(0) != "https://api.trycloudflare.com":
                                synced = True
                                current_url = m.group(0)
                                threading.Thread(target=_verify_and_sync, args=(current_url,), daemon=True).start()
                        if "Unauthorized: Tunnel not found" in line:
                            _log_sync(f"fatal tunnel error detected, restarting cloudflared: {line.strip()[:160]}")
                            try:
                                proc.terminate()
                            except Exception:
                                pass
                            break
                        if "Registered tunnel connection" in line:
                            reg_err_streak = 0
                        elif "Register tunnel error" in line or "failed to dial to edge" in line:
                            reg_err_streak += 1
                            if reg_err_streak >= 5:
                                _log_sync(f"repeated register/dial errors ({reg_err_streak}), restarting cloudflared")
                                try:
                                    proc.terminate()
                                except Exception:
                                    pass
                                break
        except Exception:
            pass
        finally:
            stop_evt.set()
            try:
                proc.wait(timeout=5)
            except Exception:
                try:
                    proc.kill()
                except Exception:
                    pass
        if not url_verified:
            fail_boot_streak += 1
            backoff = min(120, 10 * (2 ** min(fail_boot_streak - 1, 4)))
            time.sleep(backoff)
        else:
            time.sleep(5)


if __name__ == "__main__":
    main()
