# -*- coding: utf-8 -*-
"""Онлайн-поиск вставок: мем-звуки, GIF и картинки, мем-видео, музыка.

Без ключей работают: Myinstants (мем-звуки), Openverse (звуки, музыка, картинки и GIF
под свободными лицензиями), YouTube-поиск через yt-dlp (мем-видео).
С бесплатным ключом в настройках: GIPHY и Tenor (лучшие мем-GIF).
"""
import html, json, os, re, urllib.parse, urllib.request, hashlib

from . import core as C
from . import paths as P

INS_DIR = P.INSERTS
UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36"


def get(url, timeout=20, headers=None):
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept-Language": "ru,en;q=0.8", **(headers or {})})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.read()


def get_json(url, **kw):
    return json.loads(get(url, **kw).decode("utf-8", "replace"))


# ---------------------------------------------------------------- источники
def myinstants(q):
    out = []
    for lang in ("ru", "en"):
        try:
            page = get(f"https://www.myinstants.com/{lang}/search/?name={urllib.parse.quote(q)}").decode("utf-8", "replace")
        except Exception:
            continue
        # каждая кнопка: play('/media/sounds/xxx.mp3', ...) — название ищем рядом, иначе берём из имени файла
        for m in re.finditer(r"/media/sounds/[^'\"\s]+?\.mp3", page):
            url = "https://www.myinstants.com" + m.group(0)
            if url in [o["url"] for o in out]:
                continue
            near = page[m.end():m.end() + 800]
            t = re.search(r'class="instant-link[^"]*"[^>]*>([^<]+)<', near) or re.search(r'title="(?:Play |Воспроизвести звук )?([^"]+?)(?: sound)?"', near)
            name = html.unescape(t.group(1).strip()) if t else os.path.splitext(os.path.basename(m.group(0)))[0].replace("-", " ").replace("_", " ")
            out.append({"type": "sound", "src": "Myinstants", "title": name[:80], "url": url, "preview": url})
        if out:
            break
    return out[:30]


def openverse_audio(q, category):
    url = "https://api.openverse.org/v1/audio/?" + urllib.parse.urlencode({"q": q, "page_size": 24, "category": category})
    d = get_json(url)
    out = []
    for r in d.get("results", []):
        if not r.get("url"):
            continue
        dur = (r.get("duration") or 0) / 1000
        out.append({"type": "music" if category == "music" else "sound", "src": "Openverse · " + (r.get("source") or ""),
                    "title": (r.get("title") or "")[:80], "url": r["url"], "preview": r["url"], "dur": round(dur, 1),
                    "credit": f"{r.get('creator') or '?'} · {r.get('license', '').upper()} {r.get('license_version') or ''}".strip()})
    return out


def openverse_images(q, gif=True):
    params = {"q": q, "page_size": 30}
    if gif:
        params["extension"] = "gif"
    else:
        params["extension"] = "jpg,png"
    d = get_json("https://api.openverse.org/v1/images/?" + urllib.parse.urlencode(params))
    out = []
    for r in d.get("results", []):
        if r.get("url"):
            out.append({"type": "image", "src": "Openverse", "title": (r.get("title") or "")[:80], "url": r["url"],
                        "thumb": r.get("thumbnail") or r["url"], "credit": f"{r.get('creator') or '?'} · {r.get('license', '').upper()}"})
    return out


def giphy(q, key, stickers=False):
    kind = "stickers" if stickers else "gifs"
    d = get_json(f"https://api.giphy.com/v1/{kind}/search?" + urllib.parse.urlencode({"api_key": key, "q": q, "limit": 30, "lang": "ru"}))
    out = []
    for r in d.get("data", []):
        im = r.get("images", {})
        full = (im.get("original") or {}).get("url") or (im.get("downsized") or {}).get("url")
        if full:
            out.append({"type": "image", "src": "GIPHY" + (" · стикер" if stickers else ""), "title": r.get("title", "")[:80],
                        "url": full, "thumb": (im.get("fixed_width_small") or im.get("fixed_width") or {}).get("url") or full})
    return out


def tenor(q, key):
    d = get_json("https://tenor.googleapis.com/v2/search?" + urllib.parse.urlencode(
        {"q": q, "key": key, "limit": 30, "media_filter": "gif,tinygif", "locale": "ru_RU", "client_key": "aurora_clips"}))
    out = []
    for r in d.get("results", []):
        mf = r.get("media_formats", {})
        full = (mf.get("gif") or {}).get("url")
        if full:
            out.append({"type": "image", "src": "Tenor", "title": (r.get("content_description") or "")[:80], "url": full,
                        "thumb": (mf.get("tinygif") or {}).get("url") or full})
    return out


def youtube_videos(q, max_dur=60):
    cmd = C.YTDLP + ["--flat-playlist", "-J", f"ytsearch20:{q}"]
    r = C.run(cmd, capture_output=True, text=True, encoding="utf-8", errors="replace", env=C.UTF8_ENV, timeout=60)
    d = json.loads(r.stdout or "{}")
    out = []
    for e in d.get("entries") or []:
        dur = e.get("duration") or 0
        if not e.get("id") or (dur and dur > max_dur):
            continue
        thumbs = e.get("thumbnails") or []
        out.append({"type": "video", "src": "YouTube", "title": (e.get("title") or "")[:80],
                    "url": e.get("url") or f"https://www.youtube.com/watch?v={e['id']}", "dur": dur,
                    "thumb": thumbs[-1]["url"] if thumbs else f"https://i.ytimg.com/vi/{e['id']}/hqdefault.jpg"})
    return out


def tenor_web(q):
    """Tenor без ключа: страница поиска отдаёт ссылки на GIF прямо в HTML."""
    slug = re.sub(r"\s+", "-", q.strip().lower())
    page = get(f"https://tenor.com/search/{urllib.parse.quote(slug)}-gifs").decode("utf-8", "replace")
    out, seen = [], set()
    for m in re.finditer(r"https://media\d*\.tenor\.com/(?:m/)?([A-Za-z0-9_\-]+?)AAAA[A-Za-z]/([A-Za-z0-9_\-%.]+?)\.gif", page):
        base, name = m.group(1), m.group(2)
        if base in seen:
            continue
        seen.add(base)
        out.append({"type": "image", "src": "Tenor", "title": urllib.parse.unquote(name).replace("-", " ")[:80],
                    "url": f"https://media.tenor.com/{base}AAAAC/{name}.gif", "thumb": f"https://media.tenor.com/{base}AAAAM/{name}.gif"})
    return out[:30]


def giphy_web(q, stickers=False):
    """GIPHY без ключа: id гифок со страницы поиска."""
    slug = re.sub(r"\s+", "-", q.strip().lower())
    url = f"https://giphy.com/search/{urllib.parse.quote(slug)}" + ("-stickers" if stickers else "")
    page = get(url).decode("utf-8", "replace")
    out, seen = [], set()
    for m in re.finditer(r"https://media\d*\.giphy\.com/media/(?:v1\.[^/\"]+/)?([A-Za-z0-9]{6,})/[a-z0-9_]+\.gif", page):
        gid = m.group(1)
        if gid in seen:
            continue
        seen.add(gid)
        out.append({"type": "image", "src": "GIPHY" + (" · стикер" if stickers else ""), "title": q,
                    "url": f"https://media.giphy.com/media/{gid}/giphy.gif", "thumb": f"https://media.giphy.com/media/{gid}/200w.gif"})
    return out[:30]


def imgflip(q):
    d = get_json("https://api.imgflip.com/get_memes")
    ql = q.lower().split()
    out = []
    for m in d.get("data", {}).get("memes", []):
        name = m.get("name", "")
        if not ql or any(w in name.lower() for w in ql):
            out.append({"type": "image", "src": "Imgflip (мем-шаблон)", "title": name, "url": m["url"], "thumb": m["url"]})
    return out[:20]


def youtube_audio(q, kind):
    """Звуки и музыка с YouTube без ключей (через yt-dlp)."""
    query = q + (" sound effect" if kind == "sound" else " music")
    lim = 25 if kind == "sound" else 600
    cmd = C.YTDLP + ["--flat-playlist", "-J", f"ytsearch20:{query}"]
    r = C.run(cmd, capture_output=True, text=True, encoding="utf-8", errors="replace", env=C.UTF8_ENV, timeout=60)
    d = json.loads(r.stdout or "{}")
    out = []
    for e in d.get("entries") or []:
        dur = e.get("duration") or 0
        if not e.get("id") or (dur and dur > lim) or (kind == "music" and dur and dur < 40):
            continue
        out.append({"type": kind, "src": "YouTube", "title": (e.get("title") or "")[:80], "dur": dur, "yt": True,
                    "url": e.get("url") or f"https://www.youtube.com/watch?v={e['id']}",
                    "thumb": f"https://i.ytimg.com/vi/{e['id']}/mqdefault.jpg"})
    return out


def search(kind, q, S):
    """kind: video (видео-мемы и футажи), gif, sticker, photo, sound, music. image — старое имя для gif."""
    keys = S.get("ключи", {})
    res, errors = [], []
    def tryit(name, fn):
        try:
            res.extend(fn())
        except Exception as e:
            errors.append(f"{name}: {e}")
    if kind == "sound":
        tryit("Myinstants", lambda: myinstants(q))
        tryit("YouTube", lambda: youtube_audio(q, "sound"))
    elif kind in ("image", "gif"):
        if keys.get("giphy"):
            tryit("GIPHY", lambda: giphy(q, keys["giphy"]))
        else:
            tryit("GIPHY", lambda: giphy_web(q))
        if keys.get("tenor"):
            tryit("Tenor", lambda: tenor(q, keys["tenor"]))
        else:
            tryit("Tenor", lambda: tenor_web(q))
    elif kind == "sticker":
        if keys.get("giphy"):
            tryit("GIPHY", lambda: giphy(q, keys["giphy"], True))
        else:
            tryit("GIPHY", lambda: giphy_web(q, True))
    elif kind == "photo":
        tryit("Мем-шаблоны", lambda: imgflip(q))
        tryit("Openverse", lambda: openverse_images(q, gif=False))
    elif kind == "video":
        tryit("YouTube", lambda: youtube_videos(q))
    elif kind == "music":
        tryit("YouTube", lambda: youtube_audio(q, "music"))
    if res:
        errors = []  # если что-то нашлось — ошибки отдельных сайтов не показываем
    return {"results": res, "errors": errors}


_PREV = {}


def preview_url(item):
    """Прямая ссылка, чтобы посмотреть/послушать результат прямо в Cutfox, не уходя на YouTube."""
    url = item.get("url") or ""
    if not ("youtube.com" in url or "youtu.be" in url):
        return item.get("preview") or url
    key = (url, item.get("type"))
    if key in _PREV:
        return _PREV[key]
    fmt = "bestaudio[ext=m4a]/bestaudio" if item.get("type") in ("sound", "music") else "18/best[height<=480][ext=mp4][acodec!=none]/best[height<=480]"
    r = C.run(C.YTDLP + ["--no-playlist", "-f", fmt, "-g", url], capture_output=True, text=True, encoding="utf-8", errors="replace",
              env=C.UTF8_ENV, timeout=60)
    lines = [x for x in (r.stdout or "").splitlines() if x.startswith("http")]
    if not lines:
        raise RuntimeError((r.stderr or "").strip().splitlines()[-1] if (r.stderr or "").strip() else "не получилось открыть видео")
    _PREV[key] = lines[0]
    return lines[0]


# ---------------------------------------------------------------- скачивание
def fetch(item, on_line=None):
    """Скачивает результат поиска в «вставки», возвращает описание файла."""
    os.makedirs(INS_DIR, exist_ok=True)
    url = item["url"]
    h = hashlib.md5(url.encode()).hexdigest()[:10]
    base = re.sub(r'[\\/:*?"<>|]+', " ", item.get("title") or item["type"]).strip()[:40] or item["type"]
    if item.get("yt") and item["type"] in ("sound", "music"):
        existing = [f for f in os.listdir(INS_DIR) if h in f]
        if existing:
            return describe(os.path.join(INS_DIR, existing[0]), item)
        loc = ["--ffmpeg-location", C.BIN] if os.path.isdir(C.BIN) else []
        out = os.path.join(INS_DIR, f"{base} [{h}].%(ext)s")
        cmd = C.YTDLP + ["--no-playlist", "-f", "bestaudio[ext=m4a]/bestaudio", "-x", "--audio-format", "m4a",
               "--print", "after_move:filepath"] + loc + (["--download-sections", "*0-25"] if item["type"] == "sound" else []) + ["-o", out, url]
        r = C.run(cmd, capture_output=True, text=True, encoding="utf-8", errors="replace", env=C.UTF8_ENV)
        cand = [f for f in os.listdir(INS_DIR) if h in f]
        if not cand:
            raise RuntimeError("звук не скачался" + (": " + r.stderr.strip().splitlines()[-1] if r.stderr.strip() else ""))
        return describe(os.path.join(INS_DIR, cand[0]), item)
    if item["type"] == "video":
        existing = [f for f in os.listdir(INS_DIR) if h in f]
        if existing:
            path = os.path.join(INS_DIR, existing[0])
        else:
            loc = ["--ffmpeg-location", C.BIN] if os.path.isdir(C.BIN) else []
            out = os.path.join(INS_DIR, f"{base} [{h}].%(ext)s")
            cmd = C.YTDLP + ["--no-playlist", "--newline", "--print", "after_move:filepath"] + loc + [
                "-f", "best[height<=720][ext=mp4]/best[height<=720]/best", "--match-filter", "duration<=90",
                "--download-sections", "*0-60", "--merge-output-format", "mp4", "-o", out, url]
            r = C.run(cmd, capture_output=True, text=True, encoding="utf-8", errors="replace", env=C.UTF8_ENV)
            path = None
            for line in (r.stdout or "").splitlines():
                if os.path.isabs(line.strip()) and os.path.exists(line.strip()):
                    path = line.strip()
            if not path:
                cand = [f for f in os.listdir(INS_DIR) if h in f]
                if not cand:
                    raise RuntimeError("видео не скачалось" + (": " + r.stderr.strip().splitlines()[-1] if r.stderr.strip() else ""))
                path = os.path.join(INS_DIR, cand[0])
    else:
        ext = os.path.splitext(urllib.parse.urlparse(url).path)[1].lower()
        if ext not in (".mp3", ".wav", ".ogg", ".m4a", ".gif", ".png", ".jpg", ".jpeg", ".webp", ".mp4", ".webm", ".flac"):
            ext = ".mp3" if item["type"] in ("sound", "music") else ".gif"
        path = os.path.join(INS_DIR, f"{base} [{h}]{ext}")
        if not os.path.exists(path):
            data = get(url, timeout=60)
            with open(path, "wb") as f:
                f.write(data)
    return describe(path, item)


def describe(path, item=None):
    info = media_info(path)
    kind = (item or {}).get("type") or guess_kind(path, info)
    return {"file": P.virt(path), "kind": kind, "title": (item or {}).get("title") or os.path.basename(path),
            "dur": info["dur"], "audio": info["audio"], "w": info["w"], "h": info["h"], "credit": (item or {}).get("credit")}


def guess_kind(path, info):
    ext = os.path.splitext(path)[1].lower()
    if ext in (".mp3", ".wav", ".ogg", ".m4a", ".flac"):
        return "sound"
    if ext in (".gif", ".png", ".jpg", ".jpeg", ".webp"):
        return "image"
    return "video"


def media_info(path):
    out = C.run([C.FFPROBE, "-v", "error", "-show_entries", "stream=codec_type,width,height:format=duration", "-of", "json", path],
                capture_output=True, text=True, encoding="utf-8").stdout
    try:
        d = json.loads(out)
    except ValueError:
        d = {}
    v = next((s for s in d.get("streams", []) if s.get("codec_type") == "video"), {})
    try:
        dur = float(d.get("format", {}).get("duration") or 0)
    except ValueError:
        dur = 0
    return {"dur": round(dur, 2), "audio": any(s.get("codec_type") == "audio" for s in d.get("streams", [])),
            "w": v.get("width"), "h": v.get("height")}


def local_list():
    if not os.path.isdir(INS_DIR):
        return []
    out = []
    for f in sorted(os.listdir(INS_DIR), key=lambda f: -os.path.getmtime(os.path.join(INS_DIR, f))):
        p = os.path.join(INS_DIR, f)
        if os.path.isfile(p) and not f.endswith(".part"):
            k = guess_kind(p, None)
            out.append({"type": k, "src": "Мои файлы", "title": f, "local": P.virt(p)})
    return out
