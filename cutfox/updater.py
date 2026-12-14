# -*- coding: utf-8 -*-
"""Обновления через GitHub Releases.

Два вида:
  * «быстрое» — скачивается только новый код и интерфейс (cutfox-app-X.zip, пара мегабайт) и кладётся
    в %LOCALAPPDATA%\\Cutfox\\app\\X. Программа просто перезапускается, ничего не переустанавливается.
  * «полное» — только если поменялся «движок» (Python, библиотеки, ffmpeg): тогда тихо ставится установщик.
"""
import json, os, re, shutil, subprocess, sys, tempfile, time, urllib.request, zipfile

from . import __version__
from . import paths as P

REPO = "oxxcchannel-spec/cutfox"
UA = {"User-Agent": "Cutfox/" + __version__}


def _ver(v):
    return tuple(int(x) for x in re.findall(r"\d+", v or "0")[:3])


def _get(url, timeout=15):
    with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=timeout) as r:
        return r.read()


def check():
    d = json.loads(_get(f"https://api.github.com/repos/{REPO}/releases/latest", 10))
    tag = d.get("tag_name", "")
    assets = {a["name"]: a for a in d.get("assets", [])}
    exe = next((a for n, a in assets.items() if n.lower().endswith(".exe")), None)
    patch = next((a for n, a in assets.items() if n.startswith("cutfox-app-") and n.endswith(".zip")), None)
    info = next((a for n, a in assets.items() if n == "update.json"), None)
    newer = _ver(tag) > _ver(__version__)
    mode, url, size = "full", exe["browser_download_url"] if exe else d.get("html_url"), exe["size"] if exe else None
    if newer and patch and info and P.FROZEN:
        try:
            meta = json.loads(_get(info["browser_download_url"]))
            if meta.get("runtime") and meta["runtime"] == P.runtime_id():
                mode, url, size = "patch", patch["browser_download_url"], patch["size"]
        except Exception:
            pass
    return {"current": __version__, "latest": tag.lstrip("v"), "newer": newer, "mode": mode,
            "notes": (d.get("body") or "")[:2000], "url": url, "size": size}


def _download(url, dst, on_progress=None):
    with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=60) as r, open(dst, "wb") as f:
        total = int(r.headers.get("Content-Length") or 0); done = 0
        while True:
            chunk = r.read(1 << 20)
            if not chunk:
                break
            f.write(chunk); done += len(chunk)
            if on_progress and total:
                on_progress(done / total)


def restart_later(delay=1.5):
    """Закрывает программу и через пару секунд запускает её снова."""
    def go():
        time.sleep(delay)
        if os.name == "nt":
            exe = sys.executable
            subprocess.Popen(f'cmd /c ping -n 3 127.0.0.1 >nul & start "" "{exe}"', shell=True,
                             creationflags=0x00000008 | 0x08000000)  # DETACHED_PROCESS | CREATE_NO_WINDOW
        os._exit(0)
    import threading
    threading.Thread(target=go, daemon=True).start()


def install_patch(url, version, on_progress=None):
    root = os.path.join(P.DATA, "app"); os.makedirs(root, exist_ok=True)
    tmpzip = os.path.join(tempfile.gettempdir(), f"cutfox-app-{version}.zip")
    _download(url, tmpzip, on_progress)
    tmp = os.path.join(root, version + ".tmp")
    shutil.rmtree(tmp, ignore_errors=True)
    with zipfile.ZipFile(tmpzip) as z:
        z.extractall(tmp)
    init = os.path.join(tmp, "cutfox", "__init__.py")
    if not os.path.exists(init) or version not in open(init, encoding="utf-8").read():
        shutil.rmtree(tmp, ignore_errors=True)
        raise RuntimeError("архив обновления повреждён")
    dst = os.path.join(root, version)
    shutil.rmtree(dst, ignore_errors=True)
    os.replace(tmp, dst)
    try:
        bad = os.path.join(root, "bad")
        if os.path.exists(bad):
            keep = [l for l in open(bad, encoding="utf-8").read().split() if l != version]
            open(bad, "w", encoding="utf-8").write("\n".join(keep))
    except OSError:
        pass
    os.remove(tmpzip)
    return dst


def install(url, on_progress=None, mode="full", version=None):
    """Ставит обновление и перезапускает программу."""
    if mode == "patch" and version:
        install_patch(url, version, on_progress)
        restart_later()
        return "patch"
    dst = os.path.join(tempfile.gettempdir(), "Cutfox-Setup.exe")
    _download(url, dst, on_progress)
    if os.name == "nt":
        subprocess.Popen([dst, "/SILENT", "/NORESTART", "/CLOSEAPPLICATIONS", "/RESTARTAPPLICATIONS"])
    return "full"


def update_ytdlp():
    """yt-dlp часто обновляется под сайты — обновляем встроенный раз в неделю (не сразу при запуске)."""
    time.sleep(90)
    exe = P.YTDLP[0]
    if not exe.endswith(".exe") or not os.path.exists(exe):
        return
    stamp = os.path.join(P.DATA, "ytdlp_updated")
    if os.path.exists(stamp) and time.time() - os.path.getmtime(stamp) < 7 * 86400:
        return
    try:
        subprocess.run([exe, "-U"], capture_output=True, timeout=120, creationflags=0x08000000 if os.name == "nt" else 0)
        open(stamp, "w").close()
    except Exception:
        pass
