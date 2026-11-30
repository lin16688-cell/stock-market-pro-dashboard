#!/usr/bin/env python3
"""Run Cloudflare Quick Tunnel for XQ Bridge and sync public URL to data/tunnel_url.json."""

from __future__ import annotations

import datetime as dt
import json
import re
import subprocess
import sys
import time
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent.parent
CF_EXE = ROOT_DIR / "bridge" / "cloudflared.exe"
LOG_FILE = ROOT_DIR / "bridge" / "tunnel.log"
TUNNEL_JSON = ROOT_DIR / "data" / "tunnel_url.json"
URL_RE = re.compile(r"https://[a-z0-9-]+\.trycloudflare\.com")


def sync_tunnel_url(url: str) -> None:
    try:
        old = ""
        if TUNNEL_JSON.exists():
            old = json.loads(TUNNEL_JSON.read_text(encoding="utf-8")).get("url", "")
        if old == url:
            return
        payload = {
            "url": url,
            "updatedAt": dt.datetime.now(dt.timezone(dt.timedelta(hours=8))).isoformat(timespec="seconds"),
        }
        TUNNEL_JSON.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        flags = getattr(subprocess, "CREATE_NO_WINDOW", 0)
        git_base = ["git", "-c", f"safe.directory={ROOT_DIR.as_posix()}"]
        subprocess.run([*git_base, "add", "data/tunnel_url.json"], cwd=ROOT_DIR, creationflags=flags, check=False)
        subprocess.run(
            [*git_base, "commit", "-m", "chore: update remote mobile tunnel URL"],
            cwd=ROOT_DIR,
            creationflags=flags,
            check=False,
        )
        subprocess.run([*git_base, "push", "origin", "main"], cwd=ROOT_DIR, creationflags=flags, check=False)
    except Exception:
        pass


def main() -> None:
    if not CF_EXE.exists():
        raise FileNotFoundError(f"Missing {CF_EXE}")
    flags = getattr(subprocess, "CREATE_NO_WINDOW", 0)
    cmd = [str(CF_EXE), "tunnel", "--no-autoupdate", "--url", "http://127.0.0.1:8765"]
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
        try:
            with LOG_FILE.open("w", encoding="utf-8") as log_fp:
                if proc.stdout:
                    for line in proc.stdout:
                        log_fp.write(line)
                        log_fp.flush()
                        if not synced:
                            m = URL_RE.search(line)
                            if m:
                                synced = True
                                sync_tunnel_url(m.group(0))
        except Exception:
            pass
        proc.wait()
        time.sleep(3)


if __name__ == "__main__":
    main()
