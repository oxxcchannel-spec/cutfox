# -*- coding: utf-8 -*-
"""Проверка обновлений через GitHub Releases и установка новой версии."""
import json, os, re, subprocess, sys, tempfile, urllib.request

from . import __version__
from . import paths as P

REPO = "oxxcchannel-spec/cutfox"


def _ver(v):
    return tuple(int(x) for x in re.findall(r"\d+", v or "0")[:3])


def check():
    req = urllib.request.Request(f"https://api.github.com/repos/{REPO}/releases/latest",
                                 headers={"Accept": "application/vnd.github+json", "User-Agent": "Cutfox"})
    with urllib.request.urlopen(req, timeout=10) as r:
        d = json.loads(r.read())
    tag = d.get("tag_name", "")
    asset = next((a for a in d.get("assets", []) if a["name"].lower().endswith(".exe")), None)
    return {"current": __version__, "latest": tag.lstrip("v"), "newer": _ver(tag) > _ver(__version__),
            "notes": (d.get("body") or "")[:2000], "url": asset["browser_download_url"] if asset else d.get("html_url"),
            "size": asset["size"] if asset else None}


def install(url, on_progress=None):
    """Скачивает установщик и запускает его в тихом режиме; программа после этого закрывается."""
    dst = os.path.join(tempfile.gettempdir(), "Cutfox-Setup.exe")
    with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "Cutfox"}), timeout=60) as r, open(dst, "wb") as f:
        total = int(r.headers.get("Content-Length") or 0); done = 0
        while True:
            chunk = r.read(1 << 20)
            if not chunk:
                break
            f.write(chunk); done += len(chunk)
            if on_progress and total:
                on_progress(done / total)
    if os.name == "nt":
        subprocess.Popen([dst, "/SILENT", "/NORESTART", "/CLOSEAPPLICATIONS", "/RESTARTAPPLICATIONS"])
    return dst


def update_ytdlp():
    """yt-dlp часто обновляется под сайты — обновляем встроенный раз в неделю."""
    exe = P.YTDLP[0]
    if not exe.endswith(".exe") or not os.path.exists(exe):
        return
    stamp = os.path.join(P.DATA, "ytdlp_updated")
    import time
    if os.path.exists(stamp) and time.time() - os.path.getmtime(stamp) < 7 * 86400:
        return
    try:
        subprocess.run([exe, "-U"], capture_output=True, timeout=120, creationflags=0x08000000 if os.name == "nt" else 0)
        open(stamp, "w").close()
    except Exception:
        pass
