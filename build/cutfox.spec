# -*- mode: python ; coding: utf-8 -*-
# Сборка: pyinstaller build/cutfox.spec  (из корня репозитория)
import os
from PyInstaller.utils.hooks import collect_all, collect_submodules

ROOT = os.path.abspath(os.path.join(SPECPATH, ".."))
datas, binaries, hidden = [], [], collect_submodules("cutfox")
for pkg in ("faster_whisper", "ctranslate2", "onnxruntime", "tokenizers", "webview"):
    d, b, h = collect_all(pkg)
    datas += d; binaries += b; hidden += h
datas += [(os.path.join(ROOT, "ui"), "ui"), (os.path.join(ROOT, "assets"), "assets")]
if os.path.isdir(os.path.join(ROOT, "build", "bin")):
    datas += [(os.path.join(ROOT, "build", "bin"), "bin")]

a = Analysis([os.path.join(ROOT, "build", "launch.py")], pathex=[ROOT], binaries=binaries, datas=datas,
             hiddenimports=hidden, excludes=["tkinter", "matplotlib", "PyQt5", "PyQt6", "PySide2", "PySide6", "IPython"],
             noarchive=False)
pyz = PYZ(a.pure)
exe = EXE(pyz, a.scripts, [], exclude_binaries=True, name="Cutfox", icon=os.path.join(ROOT, "assets", "icon.ico"),
          console=False, upx=False, version=os.path.join(ROOT, "build", "version.txt") if os.path.exists(os.path.join(ROOT, "build", "version.txt")) else None)
coll = COLLECT(exe, a.binaries, a.datas, strip=False, upx=False, name="Cutfox")
