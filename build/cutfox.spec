# -*- mode: python ; coding: utf-8 -*-
# Сборка: pyinstaller build/cutfox.spec  (из корня репозитория)
#
# Код Cutfox НЕ упаковывается внутрь exe: он лежит файлами в _internal/app, чтобы обновления
# могли подменять его маленьким архивом без переустановки. Поэтому все модули, которые код
# импортирует, перечисляются здесь явно (плюс вся стандартная библиотека — на будущее).
import ast, glob, os, sys
from PyInstaller.utils.hooks import collect_all, collect_submodules

ROOT = os.path.abspath(os.path.join(SPECPATH, ".."))


def code_imports():
    mods = set()
    for f in glob.glob(os.path.join(ROOT, "cutfox", "*.py")):
        for n in ast.walk(ast.parse(open(f, encoding="utf-8").read())):
            if isinstance(n, ast.Import):
                mods.update(a.name for a in n.names)
            elif isinstance(n, ast.ImportFrom) and n.level == 0 and n.module:
                mods.add(n.module)
    return {m for m in mods if not m.startswith("cutfox")}


SKIP_STD = {"tkinter", "turtle", "turtledemo", "idlelib", "test", "lib2to3", "ensurepip", "venv", "pydoc_data",
            "antigravity", "this", "curses", "readline", "_tkinter", "msilib", "nis", "spwd", "crypt", "ossaudiodev",
            "grp", "pwd", "termios", "tty", "pty", "fcntl", "resource", "posix", "syslog", "_curses", "_curses_panel"}
std = [m for m in sorted(sys.stdlib_module_names) if not m.startswith("_") and m not in SKIP_STD]

datas, binaries, hidden = [], [], sorted(code_imports()) + std + ["multiprocessing", "encodings"]
for pkg in ("faster_whisper", "ctranslate2", "onnxruntime", "tokenizers", "webview", "numpy", "fontTools", "huggingface_hub", "qrcode", "PIL"):
    try:
        d, b, h = collect_all(pkg)
        datas += d; binaries += b; hidden += h
    except Exception as e:
        print("skip", pkg, e)
for sub in ("http", "email", "urllib", "xml", "json", "concurrent", "asyncio", "ctypes", "html", "logging", "sqlite3", "zipfile", "importlib"):
    try:
        hidden += collect_submodules(sub)
    except Exception:
        pass

datas += [(os.path.join(ROOT, "cutfox"), os.path.join("app", "cutfox")),
          (os.path.join(ROOT, "ui"), os.path.join("app", "ui")),
          (os.path.join(ROOT, "assets"), os.path.join("app", "assets"))]
if os.path.isdir(os.path.join(ROOT, "build", "bin")):
    datas += [(os.path.join(ROOT, "build", "bin"), "bin")]
if os.path.exists(os.path.join(ROOT, "build", "runtime.txt")):
    datas += [(os.path.join(ROOT, "build", "runtime.txt"), ".")]

a = Analysis([os.path.join(ROOT, "build", "launch.py")], pathex=[], binaries=binaries, datas=datas,
             hiddenimports=hidden, excludes=["cutfox", "matplotlib", "PyQt5", "PyQt6", "PySide2", "PySide6", "IPython",
                                             "tkinter", "pytest"], noarchive=False)
pyz = PYZ(a.pure)
exe = EXE(pyz, a.scripts, [], exclude_binaries=True, name="Cutfox", icon=os.path.join(ROOT, "assets", "icon.ico"),
          console=False, upx=False)
coll = COLLECT(exe, a.binaries, a.datas, strip=False, upx=False, name="Cutfox")
