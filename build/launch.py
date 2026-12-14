# -*- coding: utf-8 -*-
"""Точка входа Cutfox.exe.

Код программы (папка cutfox), интерфейс и шрифты лежат НЕ внутри exe, а обычными файлами:
  * в установке:          <папка программы>\\_internal\\app
  * после обновления:     %LOCALAPPDATA%\\Cutfox\\app\\<версия>
Обновление скачивает только новую папку app (пару мегабайт) — переустанавливать ничего не нужно.
Если обновлённый код не запустился, Cutfox сам вернётся к версии из установки.
"""
import os
import re
import shutil
import sys


def _ver(v):
    return tuple(int(x) for x in re.findall(r"\d+", v or "0")[:3])


def _code_ver(d):
    try:
        with open(os.path.join(d, "cutfox", "__init__.py"), encoding="utf-8") as f:
            m = re.search(r'__version__\s*=\s*"([^"]+)"', f.read())
        return m.group(1) if m else "0"
    except OSError:
        return "0"


def _data():
    base = os.environ.get("LOCALAPPDATA") or os.path.expanduser("~\\AppData\\Local")
    return os.environ.get("CUTFOX_DATA") or os.path.join(base, "Cutfox")


def _bundled():
    if getattr(sys, "frozen", False):
        return os.path.join(sys._MEIPASS, "app")
    return os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def _pick():
    bundled = _bundled()
    root = os.path.join(_data(), "app")
    bver = _code_ver(bundled)
    best, bestv = bundled, _ver(bver)
    try:
        bad = open(os.path.join(root, "bad"), encoding="utf-8").read().split()
    except OSError:
        bad = []
    if os.path.isdir(root):
        for name in os.listdir(root):
            d = os.path.join(root, name)
            if not os.path.isdir(d) or name.endswith(".tmp") or name in bad:
                continue
            v = _code_ver(d)
            if _ver(v) <= _ver(bver):
                shutil.rmtree(d, ignore_errors=True)  # устарело: установлена версия новее
                continue
            if _ver(v) > bestv:
                best, bestv = d, _ver(v)
    return best, bundled


def _mark_bad(d):
    root = os.path.join(_data(), "app")
    try:
        with open(os.path.join(root, "bad"), "a", encoding="utf-8") as f:
            f.write(os.path.basename(d) + "\n")
    except OSError:
        pass


def run():
    d, bundled = _pick()
    sys.path.insert(0, d)
    try:
        from cutfox.app import main
    except Exception:
        if d == bundled:
            raise
        _mark_bad(d)
        sys.path.remove(d)
        for k in [k for k in sys.modules if k == "cutfox" or k.startswith("cutfox.")]:
            del sys.modules[k]
        sys.path.insert(0, bundled)
        from cutfox.app import main
    main()


if __name__ == "__main__":
    import multiprocessing
    multiprocessing.freeze_support()
    run()
