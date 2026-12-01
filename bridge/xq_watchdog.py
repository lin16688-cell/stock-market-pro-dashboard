#!/usr/bin/env python3
"""Background watchdog that automatically launches start_xq_bridge.bat whenever XQ is running
and port 8765 is not yet listening.
"""

from __future__ import annotations

import ctypes
import socket
import subprocess
import sys
import time
from pathlib import Path

BRIDGE_DIR = Path(__file__).resolve().parent
BAT_PATH = BRIDGE_DIR / "start_xq_bridge.bat"
HOST = "127.0.0.1"
PORT = 8765


def is_port_open(host: str, port: int) -> bool:
    try:
        with socket.create_connection((host, port), timeout=0.6):
            return True
    except OSError:
        return False


def is_xq_running() -> tuple[bool, bool]:
    """Returns (running, is_elevated)."""
    try:
        flags = getattr(subprocess, "CREATE_NO_WINDOW", 0)
        out = subprocess.check_output(
            ["tasklist", "/FI", "IMAGENAME eq daqxqlite.exe", "/FO", "CSV", "/NH"],
            text=True,
            encoding="cp950",
            errors="ignore",
            creationflags=flags,
        )
    except Exception:
        return False, False

    pids: list[int] = []
    for line in out.strip().splitlines():
        parts = [p.strip('"') for p in line.split('","')]
        if len(parts) >= 2 and parts[1].isdigit():
            pids.append(int(parts[1]))
    if not pids:
        return False, False

    # Check if we can open the process with PROCESS_QUERY_LIMITED_INFORMATION
    kernel32 = ctypes.WinDLL("kernel32")
    advapi32 = ctypes.WinDLL("advapi32")
    for pid in pids:
        hproc = kernel32.OpenProcess(0x1000, False, pid)
        if not hproc:
            return True, True
        htok = ctypes.c_void_p()
        if advapi32.OpenProcessToken(hproc, 0x0008, ctypes.byref(htok)):
            elev = ctypes.c_ulong(0)
            ret = ctypes.c_ulong(0)
            ok = advapi32.GetTokenInformation(htok, 20, ctypes.byref(elev), 4, ctypes.byref(ret))
            kernel32.CloseHandle(htok)
            kernel32.CloseHandle(hproc)
            if ok and elev.value:
                return True, True
        else:
            kernel32.CloseHandle(hproc)
            return True, True
    return True, False


def launch_bridge(elevated: bool) -> None:
    if elevated:
        # Request elevation to match elevated XQ process
        ctypes.windll.shell32.ShellExecuteW(
            None, "runas", str(BAT_PATH), None, str(BRIDGE_DIR), 7
        )
    else:
        subprocess.Popen(
            ["cmd", "/c", "start", "/min", "", str(BAT_PATH)],
            cwd=str(BRIDGE_DIR),
            shell=False,
        )


def main() -> None:
    last_launch_ts = 0.0
    while True:
        try:
            xq_up, xq_elevated = is_xq_running()
            if xq_up and not is_port_open(HOST, PORT):
                now = time.monotonic()
                if now - last_launch_ts >= 20.0:
                    last_launch_ts = now
                    launch_bridge(xq_elevated)
        except Exception:
            pass
        time.sleep(3.0)


if __name__ == "__main__":
    if sys.platform == "win32":
        main()
