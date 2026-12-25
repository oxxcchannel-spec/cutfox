# -*- coding: utf-8 -*-
"""Где что лежит.

  RES     — файлы самой программы (интерфейс, шрифты, ffmpeg, yt-dlp). В установленной
            программе — рядом с Cutfox.exe, при запуске из исходников — корень репозитория.
  DATA    — данные пользователя: %LOCALAPPDATA%\\Cutfox (настройки, модели речи, кэш, чат).
  WORK    — рабочая папка с видео: по умолчанию «Видео\\Cutfox» (Media, Exports, Projects, Inserts).

Внутри проектов пути к файлам хранятся «виртуально»: work/…, data/…, res/… — так проект
не ломается, если рабочую папку перенесли.
"""
import json, os, sys

APP = "Cutfox"
FROZEN = getattr(sys, "frozen", False)
RES = getattr(sys, "_MEIPASS", None) or os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
EXE_DIR = os.path.dirname(sys.executable) if FROZEN else RES
# Папка с кодом, интерфейсом и шрифтами. Обновления кладут новую версию в DATA\app\<версия>,
# поэтому интерфейс и шрифты ищутся рядом с текущим кодом, а не в папке установки.
APPDIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def _data_dir():
    if os.name == "nt":
        base = os.environ.get("LOCALAPPDATA") or os.path.expanduser("~\\AppData\\Local")
    else:
        base = os.environ.get("XDG_DATA_HOME") or os.path.expanduser("~/.local/share")
    return os.path.join(base, APP)


DATA = os.environ.get("CUTFOX_DATA") or _data_dir()
SETTINGS = os.path.join(DATA, "settings.json")
TEMPLATES = os.path.join(DATA, "templates.json")
MODELS = os.path.join(DATA, "models")
CACHE = os.path.join(DATA, "cache")
THUMBS = os.path.join(CACHE, "thumbs")
STREAM_CACHE = os.path.join(CACHE, "streams")
PREVIEW = os.path.join(CACHE, "preview")
CHAT = os.path.join(DATA, "chat")
MARKS = os.path.join(DATA, "marks")
USER_FONTS = os.path.join(DATA, "fonts")
LOGS = os.path.join(DATA, "logs")


def _videos_dir():
    if os.name == "nt":
        try:
            import ctypes
            from ctypes import wintypes
            buf = ctypes.create_unicode_buffer(wintypes.MAX_PATH)
            # CSIDL_MYVIDEO = 0x000e
            ctypes.windll.shell32.SHGetFolderPathW(None, 0x000E, None, 0, buf)
            if buf.value:
                return buf.value
        except Exception:
            pass
    return os.path.join(os.path.expanduser("~"), "Videos")


def _work_dir():
    try:
        with open(SETTINGS, encoding="utf-8-sig") as f:
            w = (json.load(f).get("общее") or {}).get("папка")
            if w:
                return w
    except (OSError, ValueError):
        pass
    return os.environ.get("CUTFOX_WORK") or os.path.join(_videos_dir(), APP)


WORK = _work_dir()
MEDIA = os.path.join(WORK, "Media")
EXPORTS = os.path.join(WORK, "Exports")
PROJECTS = os.path.join(WORK, "Projects")
INSERTS = os.path.join(WORK, "Inserts")
TRASH = os.path.join(WORK, ".trash")
DONE = os.path.join(MEDIA, "done")

BIN = os.path.join(RES, "bin")


def _tool(name):
    exe = os.path.join(BIN, name + (".exe" if os.name == "nt" else ""))
    return exe if os.path.exists(exe) else name


FFMPEG = _tool("ffmpeg")
FFPROBE = _tool("ffprobe")
_ytdlp_exe = os.path.join(BIN, "yt-dlp.exe" if os.name == "nt" else "yt-dlp")
YTDLP = [_ytdlp_exe] if os.path.exists(_ytdlp_exe) else [sys.executable, "-m", "yt_dlp"]

UI = os.path.join(APPDIR, "ui")
ASSETS = os.path.join(APPDIR, "assets")
FONTS = os.path.join(ASSETS, "fonts")

ROOTS = {"work": WORK, "data": DATA, "res": APPDIR}


def runtime_id():
    """Версия «движка» (Python, библиотеки, ffmpeg). Обновление без переустановки возможно только при совпадении."""
    try:
        with open(os.path.join(RES, "runtime.txt"), encoding="utf-8") as f:
            return f.read().strip()
    except OSError:
        return "dev"


def ensure():
    for d in (DATA, MODELS, CACHE, THUMBS, STREAM_CACHE, PREVIEW, CHAT, MARKS, USER_FONTS, LOGS,
              WORK, MEDIA, EXPORTS, PROJECTS, INSERTS):
        os.makedirs(d, exist_ok=True)


def virt(path):
    """Абсолютный путь → «work/…», «data/…» или «res/…»."""
    ap = os.path.abspath(path)
    for k in ("work", "data", "res"):
        root = os.path.abspath(ROOTS[k])
        if ap == root or ap.startswith(root + os.sep):
            return k + "/" + os.path.relpath(ap, root).replace("\\", "/")
    return ap.replace("\\", "/")


def resolve(v):
    """«work/…» и т.п. → абсолютный путь. Старые пути («вставки/…») ищутся в рабочей папке."""
    if not v:
        return v
    if os.path.isabs(v):
        return v
    head, _, rest = v.replace("\\", "/").partition("/")
    if head in ROOTS:
        return os.path.join(ROOTS[head], *rest.split("/"))
    return os.path.join(WORK, *v.replace("\\", "/").split("/"))


def text_file(name):
    return os.path.join(DATA, name)
