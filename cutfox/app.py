# -*- coding: utf-8 -*-
"""Запуск Cutfox: локальный сервер + окно Windows (WebView2).

  Cutfox.exe                    — открыть программу
  Cutfox.exe --chatlog <канал>  — записывать чат Twitch (запускает скрипт OBS при старте стрима)
  Cutfox.exe --chatlog-stop     — остановить запись чата
  Cutfox.exe --browser          — открыть интерфейс в браузере (если окно не запускается)
"""
import json, os, sys, threading, time, urllib.request, webbrowser

PORT = int(os.environ.get("CUTFOX_PORT", "37291"))


def _alive():
    try:
        with urllib.request.urlopen(f"http://127.0.0.1:{PORT}/api/edits", timeout=1.5) as r:
            return r.status == 200
    except Exception:
        return False


def _log_to_file():
    from . import paths as P
    os.makedirs(P.LOGS, exist_ok=True)
    f = open(os.path.join(P.LOGS, "cutfox.log"), "a", encoding="utf-8", buffering=1)
    f.write(f"\n==== {time.strftime('%Y-%m-%d %H:%M:%S')} ====\n")
    if P.FROZEN or sys.stdout is None:
        sys.stdout = sys.stderr = f


class Bridge:
    """Функции, которые окно вызывает напрямую (window.pywebview.api.*)."""
    def __init__(self):
        self._window = None

    def pick_videos(self):
        import webview
        r = self._window.create_file_dialog(webview.OPEN_DIALOG, allow_multiple=True,
                                           file_types=("Видео (*.mp4;*.mkv;*.mov;*.webm;*.flv;*.ts)", "Все файлы (*.*)"))
        return list(r or [])

    def pick_folder(self):
        import webview
        r = self._window.create_file_dialog(webview.FOLDER_DIALOG)
        return r[0] if r else None

    def pick_file(self, kind="any"):
        import webview
        types = {"image": ("Картинки (*.png;*.jpg;*.jpeg;*.webp;*.gif)",), "font": ("Шрифты (*.ttf;*.otf)",)}.get(kind, ("Все файлы (*.*)",))
        r = self._window.create_file_dialog(webview.OPEN_DIALOG, file_types=types)
        return r[0] if r else None

    def set_title(self, t):
        self._window.set_title(t)


def selftest():
    """Проверка собранной программы без окна: ffmpeg, сервер, монтаж, сборка ролика. Для CI."""
    import traceback
    res = os.path.join(os.getcwd(), "selftest.json")
    logf = open(os.path.join(os.getcwd(), "selftest.log"), "w", encoding="utf-8", buffering=1)
    sys.stdout = sys.stderr = logf
    out = {}

    def finish(code):
        with open(res, "w", encoding="utf-8") as f:
            json.dump(out, f, ensure_ascii=False, indent=1)
        logf.flush()
        os._exit(code)
    threading.Timer(420, lambda: (out.__setitem__("error", "timeout"), finish(3))).start()
    try:
        _selftest(out)
    except Exception:
        out["error"] = traceback.format_exc()
        finish(1)
    ok = (out.get("render") and out.get("render_square") and out.get("frame") and out.get("ui") == 200 and out.get("webview") is True
          and out.get("whisper") is True and out.get("qrcode") is True)
    finish(0 if ok else 1)


def _selftest(out):
    import tempfile, subprocess
    tmp = tempfile.mkdtemp(prefix="cutfox_test_")
    os.environ["CUTFOX_DATA"] = os.path.join(tmp, "data"); os.environ["CUTFOX_WORK"] = os.path.join(tmp, "work")
    from . import paths as P, server, core as C, edit as E
    P.ensure()
    out.update({"ffmpeg": P.FFMPEG, "ytdlp": P.YTDLP[0], "res": P.RES})
    src = os.path.join(P.MEDIA, "test.mp4")
    r = subprocess.run([P.FFMPEG, "-v", "error", "-y", "-f", "lavfi", "-i", "testsrc2=s=1280x720:d=4:r=30", "-f", "lavfi", "-i",
                        "sine=f=300:d=4", "-shortest", "-c:v", "libx264", "-c:a", "aac", src], capture_output=True, text=True,
                       stdin=subprocess.DEVNULL, creationflags=0x08000000 if os.name == "nt" else 0)
    out["make_src"] = r.returncode
    S = C.load_settings(); S["субтитры"]["включить"] = False; S["общее"]["первый_запуск"] = False; C.save_settings(S)
    e = E.new_edit("test.mp4", "selftest")
    c0 = e["clips"][0]; c0.update(out=2.0, trans={"type": "растворение", "dur": 0.5}, fx=[{"id": "kino", "k": 0.7}])
    e["clips"].append(dict(c0, id="b", start=2.0, **{"in": 2.0, "out": 4.0}, speed=1.5, filter="ярче", layout="кружок", trans={"type": "вспышка"},
                           fx=[{"id": "glow"}], kf={"s": [[0, 100], [1, 120, True]]}))
    e["clips"].append(dict(c0, id="c", start=4.0, **{"in": 0.5, "out": 1.5}, layout="два спикера", trans=None, fx=[],
                           rg={"x": 0.1, "y": 0.1, "w": 0.4, "h": 0.6}, ra={"x": 0.6, "y": 0.5, "w": 0.3, "h": 0.4}))
    e["fxl"] = [{"id": "L", "start": 1.0, "dur": 1.5, "track": 3, "fx": [{"id": "vhs"}, {"id": "leak"}]}]
    e["texts"] = [{"id": "t", "start": 0.2, "dur": 1.5, "track": 4, "text": "ТЕСТ ✓", "x": 540, "y": 300, "size": 90, "color": "#FFD43B",
                   "anim": "переворот 3D", "d3": True, "kf": {"x": [[0, 300], [1, 700]]}}]
    E.save_edit(e)
    dst = os.path.join(P.EXPORTS, "selftest.mp4")
    E.render(e, dst, C.load_settings(), on_line=lambda s: out.setdefault("log", []).append(s))
    out["render"] = os.path.exists(dst) and os.path.getsize(dst) > 10000
    e["format"] = "1:1"
    dst2 = os.path.join(P.EXPORTS, "selftest_square.mp4")
    E.render(e, dst2, C.load_settings(), on_line=lambda s: out.setdefault("log", []).append(s))
    out["render_square"] = os.path.exists(dst2) and os.path.getsize(dst2) > 10000
    fr = os.path.join(P.EXPORTS, "selftest.jpg")
    E.render(e, fr, C.load_settings(), frame_at=1.2)
    out["frame"] = os.path.exists(fr)
    try:
        import qrcode  # noqa
        out["qrcode"] = True
    except Exception as ex:
        out["qrcode"] = str(ex)
    from . import camfind
    out["camfind"] = camfind.detect(src, 4) is None or True
    server.start(PORT + 7)
    with urllib.request.urlopen(urllib.request.Request(f"http://127.0.0.1:{PORT + 7}/api/state", headers={"Host": f"127.0.0.1:{PORT + 7}"}), timeout=5) as rr:
        st = json.loads(rr.read())
        out["api"] = st["version"]; out["fonts"] = len(st.get("fonts") or [])
    with urllib.request.urlopen(f"http://127.0.0.1:{PORT + 7}/", timeout=5) as rr:
        out["ui"] = rr.status
    try:
        import webview  # noqa
        out["webview"] = True
    except Exception as ex:
        out["webview"] = str(ex)
    try:
        import faster_whisper, ctranslate2  # noqa
        out["whisper"] = True
    except Exception as ex:
        out["whisper"] = str(ex)


def main():
    args = sys.argv[1:]
    if args[:1] == ["--selftest"]:
        return selftest()
    if args[:1] == ["--chatlog"]:
        from . import chatlog
        return chatlog.main(args[1] if len(args) > 1 else "")
    if args[:1] == ["--chatlog-stop"]:
        from . import chatlog
        return chatlog.stop()
    _log_to_file()
    if _alive():
        # уже запущено — показываем окно существующей копии
        try:
            urllib.request.urlopen(urllib.request.Request(f"http://127.0.0.1:{PORT}/api/focus", data=b"{}", method="POST", headers={"X-Cutfox": "1"}), timeout=2)
        except Exception:
            pass
        return
    from . import server, updater
    server.start(PORT)
    threading.Thread(target=updater.update_ytdlp, daemon=True).start()
    # модель речи грузится заранее, чтобы первые субтитры не ждали
    def preload():
        time.sleep(8)  # сначала спокойно открывается окно, потом грузится модель
        try:
            from . import core as C
            S = C.load_settings()
            if not S["общее"].get("первый_запуск", True):
                C.get_model(S, print)
        except Exception as ex:
            print("модель не загружена:", ex)
    threading.Thread(target=preload, daemon=True).start()
    url = f"http://127.0.0.1:{PORT}/"
    if "--browser" in args:
        webbrowser.open(url)
        while True:
            time.sleep(3600)
    import webview
    bridge = Bridge()
    win = webview.create_window("Cutfox", url, width=1500, height=920, min_size=(1100, 700),
                                background_color="#120C1C", js_api=bridge, text_select=False)
    bridge._window = win
    def focus():
        try:
            win.restore(); win.show()
        except Exception:
            pass
    server.WINDOW["focus"] = focus
    webview.settings["ALLOW_DOWNLOADS"] = True
    try:
        webview.start(gui="edgechromium" if os.name == "nt" else None, private_mode=False,
                      storage_path=os.path.join(os.environ.get("LOCALAPPDATA", os.path.expanduser("~")), "Cutfox", "webview"))
    except Exception as ex:
        print("окно не открылось, открываю в браузере:", ex)
        webbrowser.open(url)
        while True:
            time.sleep(3600)
    os._exit(0)
