# -*- coding: utf-8 -*-
"""Локальный HTTP-API Cutfox. Слушает только 127.0.0.1; окно программы (WebView2) ходит сюда."""
import json, mimetypes, os, re, shutil, sys, threading, time, traceback, urllib.error, urllib.parse, urllib.request, uuid
from http.server import ThreadingHTTPServer, BaseHTTPRequestHandler

from . import __version__
from . import paths as P
from . import core as C
from . import edit as E
from . import inserts as SR
from . import jobs as J
from . import publish as PUB
from . import accounts as AC
from . import fx as FX
from . import render as R

STREAMS = {}
from .profiles import PROFILES  # noqa: E402
GET, POST = {}, {}
WINDOW = {"focus": None}


def route(table, path):
    def deco(fn):
        table[path] = fn
        return fn
    return deco


# ---------------------------------------------------------------- помощники
def src_path(name):
    return E.src_path(name)


def text(name, value=None):
    p = P.text_file(name)
    if value is None:
        return open(p, encoding="utf-8-sig").read() if os.path.exists(p) else ""
    with open(p, "w", encoding="utf-8") as f:
        f.write(value)


def thumb_meta(base):
    tj = os.path.join(P.THUMBS, base + ".json")
    if os.path.exists(tj):
        try:
            with open(tj, encoding="utf-8") as fh:
                return json.load(fh)
        except ValueError:
            return None
    return None


_META = {}


def _media_meta(p):
    """Длительность и «распознано» без перечитывания огромного проекта каждые 8 секунд."""
    pp = C.project_path(p)
    try:
        mt = os.path.getmtime(pp)
    except OSError:
        return None
    m = _META.get(pp)
    if not m or m[0] != mt:
        pr = C.load_project(p)
        m = (mt, {"info": pr["info"], "recognized": pr.get("recognized"), "words": bool(pr.get("words"))} if pr else None)
        _META[pp] = m
    return m[1]


def list_media():
    out = []
    for d in (P.MEDIA, P.DONE):
        if not os.path.isdir(d):
            continue
        for f in os.listdir(d):
            p = os.path.join(d, f)
            if not (os.path.isfile(p) and f.lower().endswith(C.VIDEO_EXT)) or f.endswith(".part"):
                continue
            pr = _media_meta(p)
            base = os.path.splitext(f)[0]
            th = thumb_meta(base)
            out.append({"name": f, "thumb": P.virt(os.path.join(P.THUMBS, base + ".jpg")) if th else None,
                        "cols": th["cols"] if th else 1, "dur": pr["info"]["dur"] if pr else None,
                        "recognized": bool(pr and (pr.get("recognized") or pr.get("words"))), "src": P.virt(p),
                        "mtime": os.path.getmtime(p), "size": os.path.getsize(p), "proxy": E.has_proxy(f)})
    out.sort(key=lambda c: -c["mtime"])
    return out


def source_payload(src):
    pr = C.load_project(src_path(src))
    if not pr or "rms" not in pr:
        return {"ready": False, "name": src}
    th = None
    try:
        th = E.thumbs(src)
    except Exception:
        pass
    return {"ready": True, "name": src, "info": pr["info"], "rms": pr.get("rms") or [], "hop": pr.get("hop", 0.05),
            "words": pr.get("words") or [], "rec": pr.get("rec") or [], "thumbs": th, "file": P.virt(src_path(src)),
            "proxy": P.virt(E.proxy_path(src)) if E.has_proxy(src) else None}


def start_proxy(src):
    """Лёгкая копия в фоне (если исходник тяжёлый и её ещё нет)."""
    try:
        if E.needs_proxy(src):
            return J.new_job("прокси", src, lambda line, prog: E.make_proxy(src, line, prog))
    except Exception:
        pass
    return None


_PEAKS = {}


def peaks(vpath):
    """Волна звука для дорожек A: максимум громкости каждые 0.02 с (0…1)."""
    import numpy as np
    path = P.resolve(vpath)
    key = (path, os.path.getmtime(path))
    if key in _PEAKS:
        return _PEAKS[key]
    r = C.run([C.FFMPEG, "-v", "error", "-i", path, "-vn", "-ac", "1", "-ar", "2000", "-t", "1800", "-f", "s16le", "-"], capture_output=True, timeout=120)
    a = np.frombuffer(r.stdout, dtype=np.int16)
    hop = 40
    n = len(a) // hop
    pk = (np.abs(a[:n * hop].reshape(n, hop).astype(np.int32)).max(axis=1) / 32768.0) if n else np.zeros(0)
    out = {"peaks": [round(float(x), 3) for x in pk], "hop": hop / 2000, "dur": round(len(a) / 2000, 3)}
    _PEAKS[key] = out
    return out


TPL_KEYS = ["субтитры", "зумы", "раскладка", "оформление", "тишина", "звук"]


def load_templates():
    try:
        with open(P.TEMPLATES, encoding="utf-8") as f:
            return json.load(f)
    except (FileNotFoundError, ValueError):
        return {}


def save_templates(t):
    with open(P.TEMPLATES, "w", encoding="utf-8") as f:
        json.dump(t, f, ensure_ascii=False, indent=1)


_FONT_CACHE = {}


def fonts_list():
    """Шрифты программы и пользователя; имена читаются из файлов один раз (кэш по времени изменения)."""
    out = []
    for d in (P.FONTS, P.USER_FONTS):
        if os.path.isdir(d):
            for f in sorted(os.listdir(d)):
                if f.lower().endswith((".ttf", ".otf")):
                    path = os.path.join(d, f)
                    key = (path, os.path.getmtime(path))
                    if key not in _FONT_CACHE:
                        try:
                            from fontTools.ttLib import TTFont
                            _FONT_CACHE[key] = TTFont(path, lazy=True)["name"].getDebugName(1)
                        except Exception:
                            _FONT_CACHE[key] = None
                    if _FONT_CACHE[key]:
                        out.append({"family": _FONT_CACHE[key], "file": P.virt(path)})
    out.sort(key=lambda x: (not x["file"].startswith("data/"), x["family"].lower()))
    return out


# ---------------------------------------------------------------- GET
@route(GET, "/api/state")
def g_state(h, q):
    S = C.load_settings()
    return {"version": __version__, "clips": list_media(), "settings": S, "defaults": C.DEFAULTS,
            "hashtags": text("hashtags.txt"), "dictionary": text("dictionary.txt"), "jobs": J.recent(),
            "paths": {"work": P.WORK, "data": P.DATA}, "fonts": fonts_list(),
            "fx": FX.catalog(), "trans": {"punch": FX.PUNCH, "xfade": list(FX.XFADE.keys())},
            "text_in": FX.TEXT_IN, "text_out": FX.TEXT_OUT, "voices": list(R.VOICES.keys()), "filters": list(R.FILTERS.keys()),
            "formats": list(R.FORMATS.keys()), "profiles": PROFILES}


@route(GET, "/api/edits")
def g_edits(h, q):
    return {"edits": E.list_edits()}


@route(GET, "/api/edit")
def g_edit(h, q):
    e = E.load_edit(q["id"])
    vid = E.out_video(e)
    names = {c["src"] for c in e["clips"]} | {x["src"] for x in e.get("inserts") or [] if x.get("kind") == "clip"}
    for n in names:
        start_proxy(n)
    return {"edit": e, "sources": {n: source_payload(n) for n in names},
            "video": P.virt(vid) if os.path.exists(vid) else None}


@route(GET, "/api/source")
def g_source(h, q):
    return source_payload(q["src"])


@route(POST, "/api/insert/preview")
def p_insert_preview(h, d):
    try:
        return {"url": SR.preview_url(d["item"])}
    except Exception as ex:
        return {"error": str(ex)}, 400


@route(GET, "/api/peaks")
def g_peaks(h, q):
    try:
        return peaks(q["file"])
    except Exception as ex:
        return {"error": str(ex)}


@route(GET, "/api/templates")
def g_templates(h, q):
    return {"names": sorted(load_templates().keys())}


@route(GET, "/api/search")
def g_search(h, q):
    if q.get("kind") == "local":
        return {"results": SR.local_list(), "errors": []}
    return SR.search(q.get("kind", "sound"), q.get("q", "").strip(), C.load_settings())


@route(GET, "/api/job")
def g_job(h, q):
    j = J.JOBS.get(q.get("id"))
    return J.public(j) if j else {"state": "нет"}


@route(GET, "/api/first")
def g_first(h, q):
    from . import migrate, mcfont
    S = C.load_settings()
    return {"first": not os.path.exists(P.SETTINGS) or S["общее"].get("первый_запуск", True), "old": migrate.old_dir(),
            "minecraft": bool(mcfont.find_jars()), "mcfont": mcfont.available(), "work": P.WORK,
            "models": [m for m in os.listdir(P.MODELS)] if os.path.isdir(P.MODELS) else []}


@route(GET, "/api/update")
def g_update(h, q):
    from . import updater
    try:
        return updater.check()
    except Exception as ex:
        return {"newer": False, "error": str(ex), "current": __version__}


# ---------------------------------------------------------------- POST
@route(POST, "/api/settings")
def p_settings(h, d):
    old = C.load_settings()
    C.save_settings(C.deep_merge(C.DEFAULTS, d))
    restart = (old["общее"].get("папка") or "") != (d.get("общее", {}).get("папка") or "")
    return {"ok": True, "restart": restart}


@route(POST, "/api/text")
def p_text(h, d):
    if d["file"] not in ("hashtags.txt", "dictionary.txt"):
        return {"error": "нельзя"}, 400
    text(d["file"], d["text"])
    return {"ok": True}


@route(POST, "/api/link")
def p_link(h, d):
    url = d["url"].strip()
    return J.new_job("ссылка", url, lambda line, prog: os.path.basename(C.download_link(url, line) or ""))


def _channel_login(url):
    """twitch.tv/ник или twitch.tv/ник/videos — ссылка на канал, а не на запись."""
    m = re.match(r"(?:https?://)?(?:www\.|m\.)?twitch\.tv/([A-Za-z0-9_]{2,25})/?(?:videos/?)?(?:[?#].*)?$", url.strip())
    if m and m.group(1).lower() not in ("videos", "directory", "p", "settings", "search"):
        return m.group(1).lower()
    return None


def _stream_err(ex):
    t = str(ex)
    if "subscriber" in t.lower() or "only available" in t.lower():
        return "Эта запись только для подписчиков канала — открыть её нельзя"
    if "does not exist" in t.lower() or "404" in t:
        return "Запись не найдена — возможно, её удалили или ссылка неправильная"
    if "offline" in t.lower():
        return "Канал сейчас не в эфире. Вставь ссылку на запись (twitch.tv/videos/…) или на сам канал — покажу его записи"
    return t


@route(POST, "/api/stream/list")
def p_stream_list(h, d):
    """Последние записи канала Twitch (для ссылки на канал)."""
    login = _channel_login(d.get("url", "")) or (d.get("login") or "").lower()
    if not login:
        return {"error": "это не ссылка на канал Twitch"}, 400
    cmd = C.YTDLP + ["--flat-playlist", "-J", "--playlist-end", "30", f"https://www.twitch.tv/{login}/videos?filter=archives&sort=time"]
    r = C.run(cmd, capture_output=True, text=True, encoding="utf-8", errors="replace", env=C.UTF8_ENV, timeout=60)
    try:
        data = json.loads(r.stdout or "{}")
    except ValueError:
        data = {}
    out = []
    for e in data.get("entries") or []:
        vid = str(e.get("id") or "").lstrip("v")
        if not vid:
            continue
        th = e.get("thumbnail") or ((e.get("thumbnails") or [{}])[-1]).get("url") or ""
        out.append({"url": f"https://www.twitch.tv/videos/{vid}", "title": e.get("title") or vid, "duration": e.get("duration"),
                    "thumb": th.replace("%{width}", "320").replace("%{height}", "180"), "timestamp": e.get("timestamp")})
    if not out:
        err = (r.stderr or "").strip().splitlines()[-1] if (r.stderr or "").strip() else ""
        return {"error": f"У канала {login} не нашлось записей" + (f" ({err})" if err else "") + ". Возможно, записи скрыты или только для подписчиков."}, 400
    return {"login": login, "videos": out}


_OPEN = {}


@route(POST, "/api/stream/open")
def p_stream_open(h, d):
    url = d["url"].strip()
    if _channel_login(url) and "/videos/" not in url:
        return p_stream_list(h, {"url": url})
    if url in _OPEN and _OPEN[url] in STREAMS and time.time() - STREAMS[_OPEN[url]]["t"] < 3 * 3600:
        tok = _OPEN[url]; st = STREAMS[tok]
        return dict(st["reply"], token=tok)
    try:
        info = C.stream_info(url)
    except Exception as ex:
        return {"error": _stream_err(ex)}, 400
    fmts = [f for f in info.get("formats") or [] if f.get("url") and f.get("vcodec") != "none"]
    if not fmts:
        return {"error": "в этой ссылке не нашлось видео"}, 400
    def score(f):
        hh = f.get("height") or 0
        # для просмотра: со звуком, ~480p, лучше обычный mp4 (сразу в плеер), чем HLS
        return (0 if (f.get("acodec") not in (None, "none")) else 1, abs(hh - 480) if hh else 9999)
    f = sorted(fmts, key=score)[0]
    tok = uuid.uuid4().hex[:10]
    hls = "m3u8" in (f.get("protocol") or "")
    reply = {"title": info.get("title"), "duration": info.get("duration"), "hls": hls,
             "src": f"/api/hls/{tok}/index.m3u8", "direct": f"/api/hls/{tok}/index.m3u8?direct=1" if hls else f["url"],
             "heights": sorted({x.get("height") for x in fmts if x.get("height")}),
             "uploader": info.get("uploader") or info.get("channel"), "live": info.get("is_live")}
    STREAMS[tok] = {"url": url, "play": f["url"], "hls": hls, "headers": f.get("http_headers") or {}, "t": time.time(),
                    "hosts": {urllib.parse.urlparse(f["url"]).hostname}, "title": info.get("title") or "stream", "reply": reply,
                    "info": {"id": info.get("id"), "timestamp": info.get("timestamp"), "duration": info.get("duration"),
                             "channel": info.get("uploader_id") or info.get("uploader") or info.get("channel")}}
    _OPEN[url] = tok
    return dict(reply, token=tok)


@route(POST, "/api/stream/moments")
def p_moments(h, d):
    from . import moments as MO
    st = STREAMS[d["token"]]
    opts = {k: d.get(k) for k in ("chat", "loud", "words", "clips", "max")}
    opts["marks"] = d.get("marks", True)
    opts["keywords"] = [k for k in re.split(r"[,\n]", d.get("keywords") or "") if k.strip()]
    opts["channel"] = (C.load_settings()["общее"].get("канал") or st["info"].get("channel") or "").lower()
    return J.new_job("моменты", st["title"], lambda line, prog: MO.find(st["url"], st["info"], opts, C.load_settings(), line, prog))


@route(POST, "/api/stream/cut")
def p_stream_cut(h, d):
    st = STREAMS[d["token"]]
    a, b = float(d["start"]), float(d["end"])
    def fn(line, prog):
        path = C.download_section(st["url"], a, b, st["title"], line, int(d.get("height", 1080)))
        return os.path.basename(path) if path else None
    return J.new_job("кусок стрима", st["title"], fn)


@route(POST, "/api/autocut")
def p_autocut(h, d):
    from . import autocut as AC
    if d.get("token") and d["token"] in STREAMS:
        d["url"] = STREAMS[d["token"]]["url"]
    if not (d.get("url") or d.get("src")):
        return {"error": "вставь ссылку на запись или выбери видео"}, 400
    S = C.load_settings(); A = S.setdefault("автонарезка", {})
    for k, kk in (("count", "сколько"), ("length", "длина"), ("render", "собирать"), ("chat", "чат"), ("loud", "громкость"), ("words", "слова"), ("clips", "клипы"), ("marks", "метки")):
        if k in d:
            A[kk] = d[k]
    C.save_settings(S)
    ref = d.get("url") or d.get("src")
    return J.new_job("автонарезка", ref, lambda line, prog: AC.run(d, line, prog))


@route(POST, "/api/camera/find")
def p_camera_find(h, d):
    from . import autocut as AC
    src = d["src"]
    def fn(line, prog):
        r = AC.find_camera(src, C.load_settings(), line)
        return {"found": bool(r), "rect": r and r["rect"], "settings": C.load_settings()}
    return J.new_job("камера", src, fn)


@route(POST, "/api/edit/new")
def p_edit_new(h, d):
    src = d.get("src")
    if src:
        pr = C.load_project(src_path(src))
        if not pr or "rms" not in pr:
            def fn(line, prog):
                S = C.load_settings()
                E.src_project(src, S, line); E.thumbs(src)
                if S["раскладка"].get("искать_камеру", True):
                    try:
                        from . import autocut as AC
                        line("Ищу камеру на кадре…"); AC.find_camera(src, S, line)
                    except Exception as ex:
                        line(f"Камера: {ex}")
                eid = E.new_edit(src)["id"]
                start_proxy(src)
                return eid
            return J.new_job("новый монтаж", src, fn)
    e = E.new_edit(src, d.get("name"))
    return {"state": "готово", "result": e["id"], "kind": "новый монтаж"}


@route(POST, "/api/edit/save")
def p_edit_save(h, d):
    E.save_edit(d["edit"]); return {"ok": True}


@route(POST, "/api/edit/delete")
def p_edit_delete(h, d):
    E.delete_edit(d["id"]); return {"ok": True}


@route(POST, "/api/source/prepare")
def p_source_prepare(h, d):
    src = d["src"]
    def fn(line, prog):
        E.src_project(src, C.load_settings(), line); E.thumbs(src)
        start_proxy(src)
        return src
    return J.new_job("подготовка", src, fn)


@route(POST, "/api/source/delete")
def p_source_delete(h, d):
    p = src_path(d["src"])
    os.makedirs(P.TRASH, exist_ok=True)
    shutil.move(p, os.path.join(P.TRASH, os.path.basename(p)))
    return {"ok": True}


@route(POST, "/api/edit/auto")
def p_edit_auto(h, d):
    eid, what = d["id"], d["what"]
    def fn(line, prog):
        S = C.load_settings(); e = E.load_edit(eid)
        if what == "silence":
            n = E.auto_silence(e, S); msg = f"Вырезано тишины: {n:.1f} с"
        else:
            n = E.auto_zooms(e, S); msg = f"Зумов: {n}"
        E.save_edit(e); line(msg)
        return {"edit": e, "msg": msg}
    return J.new_job("авто", eid, fn)


@route(POST, "/api/edit/recognize")
def p_edit_recognize(h, d):
    eid = d["id"]
    return J.new_job("субтитры", eid, lambda line, prog: (E.recognize(E.load_edit(eid), C.load_settings(), line, prog), "ok")[1])


@route(POST, "/api/edit/render")
def p_edit_render(h, d):
    eid = d["id"]
    def fn(line, prog):
        S = C.load_settings(); e = E.load_edit(eid)
        if S["субтитры"]["включить"]:
            E.recognize(e, S, line, lambda p: prog(p * 0.3))
        line("Собираю видео…")
        dst = E.out_video(e)
        if d.get("io"):
            e["io_export"] = True
        E.render(e, dst, S, lambda p: prog(0.3 + p * 0.7), line)
        cap = e.get("caption") or E.caption(e, S)
        with open(dst[:-4] + ".txt", "w", encoding="utf-8") as f:
            f.write(cap)
        return {"video": P.virt(dst), "caption": cap}
    return J.new_job("сборка", eid, fn)


@route(POST, "/api/edit/frame")
def p_edit_frame(h, d):
    """Точный кадр через настоящую сборку (эффекты, 3D, текст — как в готовом видео)."""
    e = d.get("edit") or E.load_edit(d["id"])
    E.normalize(e)
    dst = os.path.join(P.PREVIEW, f"frame_{e['id']}.jpg")
    os.makedirs(P.PREVIEW, exist_ok=True)
    E.render(e, dst, C.load_settings(), frame_at=float(d.get("t", 0)))
    return {"file": P.virt(dst), "v": time.time()}


@route(POST, "/api/profile/apply")
def p_profile_apply(h, d):
    from . import profiles as PR
    S = PR.apply_settings(C.load_settings(), d["id"]); C.save_settings(S)
    out = {"settings": S}
    if d.get("edit"):
        e = PR.apply_edit(E.load_edit(d["edit"]), d["id"]); E.save_edit(e); out["edit"] = e
    return out


@route(POST, "/api/edit/beats")
def p_edit_beats(h, d):
    e = E.load_edit(d["id"]); n = E.beat_zooms(e, C.load_settings(), float(d.get("amount", 0.08)))
    E.save_edit(e); return {"edit": e, "n": n}


# ---------------------------------------------------------------- заказчики и загрузка
@route(GET, "/api/clients")
def g_clients(h, q):
    return {"clients": AC.clients(), "keys": AC.keys_public(), "platforms": AC.PLATFORMS}


@route(POST, "/api/client/add")
def p_client_add(h, d):
    try:
        c = AC.add_client(d.get("url", ""), bool(d.get("me")))
    except ValueError as ex:
        return {"error": str(ex)}, 400
    return {"client": c}


@route(POST, "/api/client/delete")
def p_client_delete(h, d):
    AC.delete_client(d["id"]); return {"ok": True}


@route(POST, "/api/client/check")
def p_client_check(h, d):
    return {"client": AC.check(d["id"])}


@route(POST, "/api/client/disconnect")
def p_client_disconnect(h, d):
    AC.disconnect(d["id"], d["platform"]); return {"client": AC.check(d["id"])}


@route(POST, "/api/client/connect")
def p_client_connect(h, d):
    pl, cid = d["platform"], d["id"]
    try:
        if pl == "youtube":
            return AC.yt_start(cid)
        if pl == "tiktok":
            return AC.tt_start(cid, d.get("mode", "qr"), PORT[0])
        if pl == "instagram":
            return AC.ig_start(cid)
    except (ValueError, AC.ApiError) as ex:
        return {"error": str(ex)}, 400
    return {"error": "нет такой площадки"}, 400


@route(GET, "/api/client/pending")
def g_client_pending(h, q):
    return AC.pending(q.get("state", ""))


@route(POST, "/api/client/code")
def p_client_code(h, d):
    try:
        p = AC.finish_code(d.get("text", ""))
    except (ValueError, AC.ApiError) as ex:
        return {"error": str(ex)}, 400
    return {"ok": True, "client": AC._public(AC.get(p["client"]))}


@route(POST, "/api/client/keys")
def p_client_keys(h, d):
    return {"keys": AC.set_keys(d["platform"], d.get("values") or {})}


@route(GET, "/api/client/history")
def g_client_history(h, q):
    return {"history": AC.history(q.get("id"))}


@route(POST, "/api/client/upload")
def p_client_upload(h, d):
    e = E.load_edit(d["edit"]); vid = E.out_video(e)
    if not os.path.exists(vid):
        return {"error": "сначала собери видео (🎬 Экспорт)"}, 400
    meta = d.get("meta") or {}
    meta.setdefault("caption", e.get("caption") or E.caption(e, C.load_settings()))
    cid = d["client"]; targets = d.get("targets") or []
    c = AC.get(cid)
    return J.new_job("загрузка", c["name"] if c else cid, lambda line, prog: AC.upload(cid, vid, targets, meta, line, prog))


@route(POST, "/api/edit/caption")
def p_edit_caption(h, d):
    return {"caption": E.caption(E.load_edit(d["id"]), C.load_settings())}


@route(POST, "/api/words")
def p_words(h, d):
    pr = C.load_project(src_path(d["src"]))
    pr["words"] = sorted(d["words"], key=lambda w: w["s"])
    C.save_project(src_path(d["src"]), pr)
    return {"ok": True}


@route(POST, "/api/templates/save")
def p_tpl_save(h, d):
    t = load_templates(); S = C.load_settings()
    t[d["name"]] = {k: S[k] for k in TPL_KEYS if k in S}
    save_templates(t); return {"ok": True}


@route(POST, "/api/templates/apply")
def p_tpl_apply(h, d):
    t = load_templates(); S = C.load_settings()
    for k, v in t.get(d["name"], {}).items():
        S[k] = C.deep_merge(S.get(k, {}), v) if isinstance(v, dict) else v
    C.save_settings(S); return {"ok": True}


@route(POST, "/api/templates/delete")
def p_tpl_delete(h, d):
    t = load_templates(); t.pop(d["name"], None); save_templates(t); return {"ok": True}


@route(POST, "/api/edit/publish")
def p_publish(h, d):
    e = E.load_edit(d["id"]); vid = E.out_video(e)
    if not os.path.exists(vid):
        return {"error": "сначала собери видео"}, 400
    cap = d.get("caption") or e.get("caption") or E.caption(e, C.load_settings())
    return {"ok": True, "text": PUB.publish(d.get("target", "tiktok"), vid, cap, e["name"])}


@route(POST, "/api/insert/fetch")
def p_insert_fetch(h, d):
    item = d["item"]
    if item.get("local"):
        return {"state": "готово", "result": SR.describe(P.resolve(item["local"]), {"type": item["type"], "title": item["title"]})}
    return J.new_job("вставка", item.get("title") or item["type"], lambda line, prog: SR.fetch(item, line))


@route(POST, "/api/open")
def p_open(h, d):
    folder = {"exports": P.EXPORTS, "media": P.MEDIA, "work": P.WORK, "data": P.DATA}.get(d.get("folder"), P.WORK)
    if d.get("folder") == "client" and AC.get(d.get("id") or ""):
        folder = AC.folder(AC.get(d["id"]))
    PUB.open_folder(folder); return {"ok": True}


@route(POST, "/api/first/done")
def p_first_done(h, d):
    S = C.load_settings()
    S = C.deep_merge(S, d.get("settings") or {})
    S["общее"]["первый_запуск"] = False
    C.save_settings(S)
    if d.get("hashtags") is not None:
        text("hashtags.txt", d["hashtags"])
    return {"ok": True, "restart": bool((d.get("settings") or {}).get("общее", {}).get("папка"))}


@route(POST, "/api/migrate")
def p_migrate(h, d):
    from . import migrate
    return J.new_job("перенос", "Клипы", lambda line, prog: migrate.run(line))


@route(POST, "/api/mcfont")
def p_mcfont(h, d):
    from . import mcfont
    return J.new_job("шрифт", "minecraft", lambda line, prog: mcfont.build())


@route(POST, "/api/job/cancel")
def p_job_cancel(h, d):
    return {"ok": J.cancel(d["id"])}


@route(POST, "/api/jobs/clear")
def p_jobs_clear(h, d):
    J.clear(); return {"ok": True}


@route(POST, "/api/update/install")
def p_update_install(h, d):
    from . import updater
    def fn(line, prog):
        mode = updater.install(d["url"], prog, d.get("mode") or "full", d.get("version"))
        line("Обновление установлено — Cutfox перезапускается" if mode == "patch" else "Устанавливаю обновление — Cutfox перезапустится")
        if mode != "patch":
            threading.Timer(1.5, lambda: os._exit(0)).start()
        return mode
    return J.new_job("обновление", "cutfox", fn)


@route(POST, "/api/obs-script")
def p_obs_script(h, d):
    """Скрипт для OBS: при старте стрима Cutfox записывает чат (для поиска моментов)."""
    exe = sys.executable if P.FROZEN else "Cutfox.exe"
    ch = (C.load_settings()["общее"].get("канал") or "").strip().lower()
    lua = f'''-- Cutfox: запись чата Twitch во время стрима (для поиска лучших моментов)
obs = obslua
local exe = [[{exe}]]
local function run(args) os.execute('start "" /b "' .. exe .. '" ' .. args) end
local function on_event(e)
  if e == obs.OBS_FRONTEND_EVENT_STREAMING_STARTED then run("--chatlog {ch}")
  elseif e == obs.OBS_FRONTEND_EVENT_STREAMING_STOPPED then run("--chatlog-stop") end
end
function script_description() return "Cutfox: запись чата во время стрима" end
function script_load(s) obs.obs_frontend_add_event_callback(on_event) end
'''
    out = os.path.join(P.WORK, "cutfox-obs.lua")
    with open(out, "w", encoding="utf-8") as f:
        f.write(lua)
    PUB.reveal(out)
    return {"ok": True, "file": out}


@route(POST, "/api/asset/import")
def p_asset_import(h, d):
    p = d.get("path") or ""
    if not os.path.isfile(p):
        return {"error": "файл не найден"}, 400
    dst_dir = os.path.join(P.DATA, "assets"); os.makedirs(dst_dir, exist_ok=True)
    dst = os.path.join(dst_dir, os.path.basename(p))
    shutil.copy2(p, dst)
    return {"file": P.virt(dst)}


@route(POST, "/api/focus")
def p_focus(h, d):
    if WINDOW["focus"]:
        WINDOW["focus"]()
    return {"ok": True}


CALLBACK_PAGE = """<!doctype html><meta charset=utf-8><title>Cutfox</title><body style="background:#120c1c;color:#fff;font:18px system-ui;display:grid;place-items:center;height:100vh;margin:0">
<div style="text-align:center"><div style="font-size:54px">{icon}</div><h2>{title}</h2><p style="opacity:.8">{text}</p></div>"""


def callback(h, q):
    if q.get("error"):
        body = CALLBACK_PAGE.format(icon="✗", title="Доступ не выдан", text=html_escape(q.get("error_description") or q["error"]))
    else:
        try:
            AC.finish_code("http://x/?" + urllib.parse.urlencode({k: v for k, v in q.items() if k in ("code", "state")}))
            body = CALLBACK_PAGE.format(icon="✓", title="Готово!", text="Доступ выдан. Окно можно закрыть и вернуться в Cutfox.")
        except Exception as ex:
            body = CALLBACK_PAGE.format(icon="✗", title="Не получилось", text=html_escape(str(ex)))
    b = body.encode("utf-8")
    h.send_response(200); h.send_header("Content-Type", "text/html; charset=utf-8"); h.send_header("Content-Length", str(len(b)))
    h.end_headers(); h.wfile.write(b)


def html_escape(s):
    import html as _h
    return _h.escape(str(s))


PORT = [0]


# ---------------------------------------------------------------- HTTP
class H(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, *a):
        pass

    def send_json(self, obj, code=200):
        b = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(b)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(b)

    def reply(self, res):
        if isinstance(res, tuple):
            self.send_json(res[0], res[1])
        else:
            self.send_json(res)

    def host_ok(self):
        """Защита от DNS-rebinding: отвечаем только на наш собственный адрес."""
        host = (self.headers.get("Host") or "").lower()
        return host in (f"127.0.0.1:{PORT[0]}", f"localhost:{PORT[0]}")

    def do_GET(self):
        u = urllib.parse.urlparse(self.path)
        q = dict(urllib.parse.parse_qsl(u.query))
        if not self.host_ok():
            return self.send_json({"error": "чужой адрес"}, 403)
        try:
            if u.path.rstrip("/") == "/callback":
                return callback(self, q)
            if u.path in GET:
                return self.reply(GET[u.path](self, q))
            if u.path.startswith("/api/hls/"):
                return self.hls(u.path, q)
            if u.path.startswith("/file/"):
                return self.serve_file(urllib.parse.unquote(u.path[len("/file/"):]))
            if u.path == "/" or not u.path.startswith("/api/"):
                rel = "index.html" if u.path in ("/", "") else u.path.lstrip("/")
                p = os.path.realpath(os.path.join(P.UI, *rel.split("/")))
                if p.startswith(os.path.realpath(P.UI)) and os.path.isfile(p):
                    return self.serve_path(p, cache=False)
            self.send_json({"error": "нет такого"}, 404)
        except (ConnectionError, BrokenPipeError):
            pass
        except Exception as e:
            traceback.print_exc()
            try:
                self.send_json({"error": str(e)}, 500)
            except Exception:
                pass

    def do_POST(self):
        u = urllib.parse.urlparse(self.path)
        q = dict(urllib.parse.parse_qsl(u.query))
        # чужая страница в браузере не может послать этот заголовок без разрешения (CORS) — защита от подделки запросов
        if not self.host_ok() or self.headers.get("X-Cutfox") != "1":
            return self.send_json({"error": "запрос не из Cutfox"}, 403)
        try:
            if u.path in ("/api/upload", "/api/insert/upload"):
                name = os.path.basename(q["name"])
                to_media = u.path == "/api/upload"
                if to_media and not name.lower().endswith(C.VIDEO_EXT):
                    return self.send_json({"error": "это не видео"}, 400)
                d = P.MEDIA if to_media else P.INSERTS
                os.makedirs(d, exist_ok=True)
                n = int(self.headers.get("Content-Length") or 0)
                dst = os.path.join(d, name)
                with open(dst + ".part", "wb") as f:
                    while n > 0:
                        chunk = self.rfile.read(min(1 << 20, n))
                        if not chunk:
                            break
                        f.write(chunk); n -= len(chunk)
                os.replace(dst + ".part", dst)
                return self.send_json({"ok": True, "name": name} if to_media else SR.describe(dst))
            if u.path == "/api/import":
                # файлы, выбранные в окне Windows: копируем в Media
                d = json.loads(self.rfile.read(int(self.headers.get("Content-Length") or 0)) or b"{}")
                names = []
                for p in d.get("paths") or []:
                    if os.path.isfile(p) and p.lower().endswith(C.VIDEO_EXT):
                        dst = os.path.join(P.MEDIA, os.path.basename(p))
                        if os.path.abspath(p) != os.path.abspath(dst):
                            shutil.copy2(p, dst)
                        names.append(os.path.basename(p))
                return self.send_json({"ok": True, "names": names})
            n = int(self.headers.get("Content-Length") or 0)
            d = json.loads(self.rfile.read(n) or b"{}") if n else {}
            if u.path in POST:
                return self.reply(POST[u.path](self, d))
            self.send_json({"error": "нет такого"}, 404)
        except Exception as e:
            traceback.print_exc()
            self.send_json({"error": str(e)}, 500)

    def hls(self, path, q):
        """Плейлист стрима через Cutfox (переписываем адреса), куски видео — напрямую с CDN (direct=1)
        или через Cutfox, если CDN не пускает браузер (CORS). Отдаём потоком, без чтения всего в память."""
        tok = path.split("/")[3]
        st = STREAMS.get(tok)
        if not st:
            return self.send_json({"error": "стрим не открыт"}, 404)
        kind = path.split("/")[4] if len(path.split("/")) > 4 else "index.m3u8"
        url = st["play"] if kind == "index.m3u8" else q.get("u", "")
        direct = q.get("direct") == "1"
        if urllib.parse.urlparse(url).hostname not in st["hosts"]:
            return self.send_json({"error": "чужой адрес"}, 403)
        hdr = dict(st.get("headers") or {})
        if self.headers.get("Range"):
            hdr["Range"] = self.headers["Range"]
        try:
            r = urllib.request.urlopen(urllib.request.Request(url, headers=hdr), timeout=30)
        except urllib.error.HTTPError as e:
            r = e
        except Exception as e:
            return self.send_json({"error": str(e)}, 502)
        ctype = r.headers.get("Content-Type", "")
        is_pl = kind in ("index.m3u8", "p") or ".m3u8" in urllib.parse.urlparse(url).path or "mpegurl" in ctype.lower()
        if st["hls"] and is_pl:
            body = r.read().decode("utf-8", "replace")
            base = r.geturl() if hasattr(r, "geturl") else url
            dq = "&direct=1" if direct else ""
            outl = []
            for line in body.splitlines():
                if line and not line.startswith("#"):
                    ab = urllib.parse.urljoin(base, line.strip())
                    st["hosts"].add(urllib.parse.urlparse(ab).hostname)
                    if ".m3u8" in urllib.parse.urlparse(ab).path:
                        line = f"/api/hls/{tok}/p?u=" + urllib.parse.quote(ab, safe="") + dq
                    else:
                        line = ab if direct else f"/api/hls/{tok}/s?u=" + urllib.parse.quote(ab, safe="")
                elif 'URI="' in line:
                    def fix(m):
                        ab = urllib.parse.urljoin(base, m.group(1)); st["hosts"].add(urllib.parse.urlparse(ab).hostname)
                        return 'URI="/api/hls/' + tok + "/s?u=" + urllib.parse.quote(ab, safe="") + '"'
                    line = re.sub(r'URI="([^"]+)"', fix, line)
                outl.append(line)
            b = "\n".join(outl).encode("utf-8")
            self.send_response(200)
            self.send_header("Content-Type", "application/vnd.apple.mpegurl")
            self.send_header("Content-Length", str(len(b))); self.send_header("Cache-Control", "no-store")
            self.end_headers(); self.wfile.write(b)
            return
        self.send_response(getattr(r, "status", None) or getattr(r, "code", 200))
        for hh in ("Content-Type", "Content-Range", "Accept-Ranges", "Content-Length"):
            if r.headers.get(hh):
                self.send_header(hh, r.headers[hh])
        self.end_headers()
        try:
            while True:
                chunk = r.read(256 * 1024)
                if not chunk:
                    break
                self.wfile.write(chunk)
        except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError):
            pass

    def serve_file(self, vpath):
        p = os.path.realpath(P.resolve(vpath))
        roots = [os.path.realpath(r) for r in P.ROOTS.values()]
        if not any(p.startswith(r + os.sep) for r in roots) or not os.path.isfile(p):
            return self.send_json({"error": "нет файла"}, 404)
        self.serve_path(p)

    def serve_path(self, p, cache=False):
        size = os.path.getsize(p)
        ctype = mimetypes.guess_type(p)[0] or ("font/ttf" if p.endswith(".ttf") else "application/octet-stream")
        if p.endswith(".js"):
            ctype = "text/javascript; charset=utf-8"
        elif p.endswith((".html", ".css")):
            ctype += "; charset=utf-8"
        rng = self.headers.get("Range")
        start, end = 0, size - 1
        if rng and rng.startswith("bytes="):
            a, _, b = rng[6:].partition("-")
            if a:
                start = int(a); end = int(b) if b else size - 1
            else:
                start = size - int(b)
            end = min(end, size - 1)
            self.send_response(206)
            self.send_header("Content-Range", f"bytes {start}-{end}/{size}")
        else:
            self.send_response(200)
        self.send_header("Content-Type", ctype)
        self.send_header("Accept-Ranges", "bytes")
        self.send_header("Content-Length", str(end - start + 1))
        self.send_header("Cache-Control", "no-store" if not cache else "max-age=3600")
        self.end_headers()
        with open(p, "rb") as f:
            f.seek(start)
            left = end - start + 1
            while left > 0:
                chunk = f.read(min(1 << 20, left))
                if not chunk:
                    break
                self.wfile.write(chunk); left -= len(chunk)


def start(port):
    P.ensure()
    PORT[0] = port
    srv = ThreadingHTTPServer(("127.0.0.1", port), H)
    srv.daemon_threads = True
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv
