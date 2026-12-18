# -*- coding: utf-8 -*-
"""Заказчики и загрузка клипов на их аккаунты (YouTube, TikTok, Instagram).

Заказчик = ссылка на его Twitch. Доступ к площадкам он даёт сам, один раз, без пароля:
  YouTube   — код на google.com/device (OAuth для устройств);
  TikTok    — QR в приложении TikTok или ссылка входа (OAuth, PKCE);
  Instagram — ссылка входа (Instagram Login), код возвращается на страницу авторизации Cutfox.
«Редактор» в YouTube Studio через API не работает — поэтому нужен именно такой доступ.
Токены шифруются Windows (DPAPI) и лежат только на этом компьютере. Ключи приложений — тоже.
Если доступа к площадке нет — клип сохраняется на компьютер в папку заказчика.
"""
import base64, hashlib, html, json, os, re, secrets, threading, time, urllib.error, urllib.parse, urllib.request, uuid

from . import paths as P
from . import jobs as J

STORE = os.path.join(P.DATA, "accounts.json")
UA = "Cutfox/0.4 (+https://github.com/oxxcchannel-spec/cutfox)"
AUTH_PAGE = "https://oxxcchannel-spec.github.io/cutfox/auth/"
IG_API = "https://graph.instagram.com/v25.0"
YT_SCOPES = "https://www.googleapis.com/auth/youtube.upload https://www.googleapis.com/auth/youtube.readonly"
TT_SCOPES = "user.info.basic,video.upload,video.publish"
IG_SCOPES = "instagram_business_basic,instagram_business_content_publish"
PLATFORMS = {"youtube": "YouTube Shorts", "tiktok": "TikTok", "instagram": "Instagram Reels"}
_lock = threading.RLock()
PENDING = {}  # state → {client, platform, status, msg, …}


# ---------------------------------------------------------------- шифрование (DPAPI)
def _dpapi(data, protect):
    import ctypes
    from ctypes import wintypes

    class BLOB(ctypes.Structure):
        _fields_ = [("cbData", wintypes.DWORD), ("pbData", ctypes.POINTER(ctypes.c_char))]
    buf = ctypes.create_string_buffer(data, len(data))
    bin_ = BLOB(len(data), ctypes.cast(buf, ctypes.POINTER(ctypes.c_char)))
    bout = BLOB()
    fn = ctypes.windll.crypt32.CryptProtectData if protect else ctypes.windll.crypt32.CryptUnprotectData
    if not fn(ctypes.byref(bin_), None, None, None, None, 0x01, ctypes.byref(bout)):
        raise OSError("DPAPI не сработал")
    try:
        return ctypes.string_at(bout.pbData, bout.cbData)
    finally:
        ctypes.windll.kernel32.LocalFree(bout.pbData)


def seal(obj):
    raw = json.dumps(obj).encode("utf-8")
    if os.name == "nt":
        return "dp:" + base64.b64encode(_dpapi(raw, True)).decode()
    return "b64:" + base64.b64encode(raw).decode()  # не Windows (разработка/тесты)


def unseal(s):
    if not s:
        return {}
    kind, _, b = s.partition(":")
    raw = base64.b64decode(b)
    if kind == "dp":
        raw = _dpapi(raw, False)
    return json.loads(raw.decode("utf-8"))


# ---------------------------------------------------------------- хранилище
def _load():
    try:
        with open(STORE, encoding="utf-8") as f:
            return json.load(f)
    except (OSError, ValueError):
        return {"clients": [], "keys": "", "history": []}


def _save(d):
    os.makedirs(os.path.dirname(STORE), exist_ok=True)
    tmp = STORE + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(d, f, ensure_ascii=False, indent=1)
    os.replace(tmp, STORE)


def keys():
    return unseal(_load().get("keys"))


def set_keys(platform, values):
    with _lock:
        d = _load(); k = unseal(d.get("keys"))
        cur = k.get(platform, {})
        for kk, v in (values or {}).items():
            if v is None:
                continue
            v = str(v).strip()
            if v and not set(v) <= {"•"}:
                cur[kk] = v
            elif v == "":
                cur.pop(kk, None)
        k[platform] = cur
        d["keys"] = seal(k); _save(d)
    return keys_public()


def keys_public():
    k = keys()
    out = {}
    for p in PLATFORMS:
        c = k.get(p, {})
        out[p] = {"id": c.get("id", ""), "secret": "••••••" if c.get("secret") else "", "ready": bool(c.get("id") and c.get("secret"))}
    out["auth_page"] = k.get("auth_page", {}).get("url", AUTH_PAGE)
    return out


def _public(c):
    out = {k: v for k, v in c.items() if k != "tok"}
    out["platforms"] = {p: {k: v for k, v in (c.get("platforms") or {}).get(p, {}).items() if k != "tok"} for p in PLATFORMS}
    return out


def clients():
    d = _load()
    return [_public(c) for c in d["clients"]]


def get(cid):
    for c in _load()["clients"]:
        if c["id"] == cid:
            return c
    return None


def _update(cid, fn):
    with _lock:
        d = _load()
        for c in d["clients"]:
            if c["id"] == cid:
                fn(c); _save(d); return c
    return None


# ---------------------------------------------------------------- HTTP
class ApiError(Exception):
    def __init__(self, msg, code=0, body=None):
        super().__init__(msg); self.code = code; self.body = body or {}


def http(method, url, data=None, headers=None, form=False, timeout=60, raw=None):
    h = {"User-Agent": UA}
    h.update(headers or {})
    body = None
    if raw is not None:
        body = raw
    elif data is not None:
        if form:
            body = urllib.parse.urlencode(data).encode(); h.setdefault("Content-Type", "application/x-www-form-urlencoded")
        else:
            body = json.dumps(data).encode(); h.setdefault("Content-Type", "application/json; charset=UTF-8")
    req = urllib.request.Request(url, data=body, headers=h, method=method)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            txt = r.read().decode("utf-8", "replace")
            return r.status, (json.loads(txt) if txt.strip().startswith(("{", "[")) else {"_text": txt}), dict(r.headers)
    except urllib.error.HTTPError as e:
        txt = e.read().decode("utf-8", "replace")
        try:
            js = json.loads(txt)
        except ValueError:
            js = {"_text": txt[:500]}
        if e.code == 308:  # YouTube: кусок принят, продолжаем
            return 308, js, dict(e.headers)
        raise ApiError(_errtext(js) or f"HTTP {e.code}", e.code, js)


def _errtext(js):
    if not isinstance(js, dict):
        return ""
    e = js.get("error")
    if isinstance(e, dict):
        return e.get("message") or e.get("code") or json.dumps(e, ensure_ascii=False)[:200]
    return js.get("error_description") or (e if isinstance(e, str) and e not in ("", "ok") else "") or js.get("message", "")


# ---------------------------------------------------------------- заказчики
def twitch_login(url):
    url = (url or "").strip()
    m = re.search(r"twitch\.tv/([A-Za-z0-9_]{2,25})", url)
    if m and m.group(1).lower() not in ("videos", "directory", "p", "settings"):
        return m.group(1).lower()
    if re.fullmatch(r"@?[A-Za-z0-9_]{2,25}", url):
        return url.lstrip("@").lower()
    return None


def twitch_profile(login):
    """Имя и аватар с открытой страницы канала (мета-теги), без API и ключей."""
    out = {"name": login, "avatar": ""}
    try:
        req = urllib.request.Request(f"https://www.twitch.tv/{login}", headers={"User-Agent": "Mozilla/5.0 " + UA})
        with urllib.request.urlopen(req, timeout=15) as r:
            page = r.read(400_000).decode("utf-8", "replace")
        m = re.search(r'<meta[^>]+property="og:image"[^>]+content="([^"]+)"', page)
        if m and "static-cdn.jtvnw.net" in m.group(1):
            out["avatar"] = html.unescape(m.group(1))
        m = re.search(r'<meta[^>]+property="og:title"[^>]+content="([^"]+)"', page)
        if m:
            nm = html.unescape(m.group(1)).split(" - ")[0].strip()
            if nm and nm.lower() != "twitch":
                out["name"] = nm
    except Exception:
        pass
    return out


def add_client(url, me=False):
    login = twitch_login(url)
    if not login:
        raise ValueError("Не похоже на ссылку Twitch. Пример: https://twitch.tv/finioxx")
    with _lock:
        d = _load()
        for c in d["clients"]:
            if c["twitch"] == login:
                if me:
                    for x in d["clients"]:
                        x["me"] = x is c
                    _save(d)
                return _public(c)
    prof = twitch_profile(login)
    c = {"id": uuid.uuid4().hex[:10], "twitch": login, "name": prof["name"], "avatar": prof["avatar"], "me": bool(me),
         "created": time.time(), "platforms": {}}
    with _lock:
        d = _load()
        if me:
            for x in d["clients"]:
                x["me"] = False
        if not d["clients"]:
            c["me"] = True  # первый заказчик — обычно ты сам
        d["clients"].append(c); _save(d)
    return _public(c)


def delete_client(cid):
    with _lock:
        d = _load(); d["clients"] = [c for c in d["clients"] if c["id"] != cid]; _save(d)


def folder(c):
    from . import core as C
    safe = re.sub(r'[\\/:*?"<>|]+', " ", c.get("name") or c.get("twitch") or "заказчик").strip()
    return C.OUT_DIR if c.get("me") else os.path.join(C.OUT_DIR, "Заказчики", safe)


def _set_platform(cid, platform, info, tok=None):
    def fn(c):
        pl = c.setdefault("platforms", {}).setdefault(platform, {})
        if tok is not None:
            pl["tok"] = seal(tok)
        pl.update(info)
    return _update(cid, fn)


def _tok(c, platform):
    return unseal(((c.get("platforms") or {}).get(platform) or {}).get("tok"))


def _save_tok(cid, platform, tok):
    _update(cid, lambda c: c["platforms"][platform].__setitem__("tok", seal(tok)))


# ---------------------------------------------------------------- YouTube (код на google.com/device)
def yt_start(cid):
    k = keys().get("youtube", {})
    if not (k.get("id") and k.get("secret")):
        raise ValueError("Сначала вставь ключи YouTube в «Заказчики → Ключи»")
    _, r, _ = http("POST", "https://oauth2.googleapis.com/device/code", {"client_id": k["id"], "scope": YT_SCOPES}, form=True)
    state = secrets.token_urlsafe(12)
    url = r.get("verification_url") or r.get("verification_uri") or "https://www.google.com/device"
    PENDING[state] = {"client": cid, "platform": "youtube", "status": "wait", "msg": "Жду, пока заказчик введёт код…", "t": time.time()}
    invite = (f"Привет! Чтобы я загружал клипы прямо на твой YouTube-канал, открой {url} и введи код {r['user_code']}\n"
              "Пароль мне не нужен. Доступ только на загрузку видео, отозвать можно в любой момент: myaccount.google.com/permissions")

    def poll():
        iv = int(r.get("interval", 5)); end = time.time() + int(r.get("expires_in", 1800))
        while time.time() < end and PENDING.get(state, {}).get("status") == "wait":
            time.sleep(iv)
            try:
                _, tok, _ = http("POST", "https://oauth2.googleapis.com/token", {"client_id": k["id"], "client_secret": k["secret"],
                                 "device_code": r["device_code"], "grant_type": "urn:ietf:params:oauth:grant-type:device_code"}, form=True)
            except ApiError as e:
                err = (e.body or {}).get("error")
                if err == "authorization_pending":
                    continue
                if err == "slow_down":
                    iv += 5; continue
                PENDING[state].update(status="error", msg="Заказчик отказал в доступе" if err == "access_denied" else f"Ошибка: {e}")
                return
            tok["exp"] = time.time() + int(tok.get("expires_in", 3600)) - 60
            _finish(state, cid, "youtube", tok)
            return
        if PENDING.get(state, {}).get("status") == "wait":
            PENDING[state].update(status="error", msg="Код истёк — создай новый")
    threading.Thread(target=poll, daemon=True).start()
    return {"state": state, "url": url, "code": r["user_code"], "invite": invite, "expires": int(r.get("expires_in", 1800))}


def yt_access(c, force=False):
    tok = _tok(c, "youtube")
    if not tok.get("refresh_token"):
        raise ApiError("нет доступа", 401)
    if force or time.time() > float(tok.get("exp", 0)):
        k = keys().get("youtube", {})
        _, r, _ = http("POST", "https://oauth2.googleapis.com/token", {"client_id": k.get("id"), "client_secret": k.get("secret"),
                       "refresh_token": tok["refresh_token"], "grant_type": "refresh_token"}, form=True)
        tok.update(access_token=r["access_token"], exp=time.time() + int(r.get("expires_in", 3600)) - 60)
        _save_tok(c["id"], "youtube", tok)
    return tok["access_token"]


def yt_me(c):
    at = yt_access(c)
    _, r, _ = http("GET", "https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true", headers={"Authorization": f"Bearer {at}"})
    it = (r.get("items") or [{}])[0]
    sn = it.get("snippet") or {}
    if not it:
        raise ApiError("у аккаунта нет YouTube-канала", 404)
    return {"account": sn.get("title", ""), "pic": ((sn.get("thumbnails") or {}).get("default") or {}).get("url", ""), "uid": it.get("id", "")}


def yt_upload(c, path, meta, prog):
    at = yt_access(c)
    title = (meta.get("title") or "")[:100] or os.path.splitext(os.path.basename(path))[0][:90]
    if meta.get("shorts_tag", True) and "#shorts" not in title.lower() and len(title) < 92:
        title += " #shorts"
    status = {"privacyStatus": meta.get("privacy", "public"), "selfDeclaredMadeForKids": False}
    if meta.get("publish_at"):
        status["privacyStatus"] = "private"; status["publishAt"] = meta["publish_at"]
    body = {"snippet": {"title": title, "description": meta.get("caption", "")[:4900], "tags": meta.get("tags") or [], "categoryId": meta.get("category", "20")},
            "status": status}
    size = os.path.getsize(path)
    _, _, hd = http("POST", "https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status", body,
                    headers={"Authorization": f"Bearer {at}", "X-Upload-Content-Type": "video/mp4", "X-Upload-Content-Length": str(size)})
    loc = hd.get("Location") or hd.get("location")
    if not loc:
        raise ApiError("YouTube не дал адрес загрузки")
    chunk = 8 * 256 * 1024 * 4  # 8 МБ, кратно 256 КБ
    sent = 0; res = {}
    with open(path, "rb") as f:
        while sent < size:
            J.check()
            data = f.read(chunk)
            end = sent + len(data) - 1
            code, res, h2 = http("PUT", loc, raw=data, headers={"Authorization": f"Bearer {at}", "Content-Type": "video/mp4",
                                                              "Content-Range": f"bytes {sent}-{end}/{size}"}, timeout=300)
            if code == 308:
                rng = h2.get("Range") or h2.get("range") or ""
                sent = int(rng.split("-")[-1]) + 1 if rng else end + 1
                f.seek(sent)
            else:
                sent = size
            prog(sent / size)
    vid = res.get("id")
    return {"url": f"https://youtube.com/shorts/{vid}" if vid else "", "id": vid,
            "note": "Пока приложение Cutfox не прошло проверку YouTube, видео будет скрытым (private)." if res.get("status", {}).get("privacyStatus") == "private" and status["privacyStatus"] != "private" else ""}


# ---------------------------------------------------------------- TikTok (QR или ссылка входа)
def _pkce():
    v = secrets.token_urlsafe(48)[:64]
    return v, hashlib.sha256(v.encode()).hexdigest()  # TikTok для десктопа: SHA256 в hex


def tt_start(cid, mode="qr", port=None):
    k = keys().get("tiktok", {})
    if not (k.get("id") and k.get("secret")):
        raise ValueError("Сначала вставь ключи TikTok в «Заказчики → Ключи»")
    state = secrets.token_urlsafe(12)
    PENDING[state] = {"client": cid, "platform": "tiktok", "status": "wait", "msg": "Жду подтверждения в TikTok…", "t": time.time()}
    if mode == "qr":
        _, r, _ = http("POST", "https://open.tiktokapis.com/v2/oauth/get_qrcode/", {"client_key": k["id"], "scope": TT_SCOPES, "state": state}, form=True)
        if not r.get("scan_qrcode_url"):
            raise ApiError(_errtext(r) or "TikTok не дал QR-код")
        ticket = secrets.token_urlsafe(16)
        u = urllib.parse.urlparse(r["scan_qrcode_url"]); q = dict(urllib.parse.parse_qsl(u.query)); q["client_ticket"] = ticket
        scan = urllib.parse.urlunparse(u._replace(query=urllib.parse.urlencode(q)))
        qr = qr_png(scan, f"tiktok_{state}.png")

        def poll():
            end = time.time() + 600
            while time.time() < end and PENDING.get(state, {}).get("status") == "wait":
                time.sleep(3)
                try:
                    _, st, _ = http("POST", "https://open.tiktokapis.com/v2/oauth/check_qrcode/",
                                    {"client_key": k["id"], "client_secret": k["secret"], "token": r["token"]}, form=True)
                except ApiError as e:
                    PENDING[state].update(status="error", msg=str(e)); return
                if st.get("client_ticket") and st["client_ticket"] != ticket:
                    continue
                s = st.get("status")
                if s == "scanned":
                    PENDING[state]["msg"] = "QR отсканирован — жду подтверждения…"
                elif s == "expired":
                    PENDING[state].update(status="error", msg="QR истёк — создай новый"); return
                elif s == "confirmed":
                    code = dict(urllib.parse.parse_qsl(urllib.parse.urlparse(st.get("redirect_uri", "")).query)).get("code") or st.get("code")
                    redir = (st.get("redirect_uri") or "").split("?")[0]
                    try:
                        _tt_exchange(state, cid, code, redir, None)
                    except Exception as e:
                        PENDING[state].update(status="error", msg=str(e))
                    return
        threading.Thread(target=poll, daemon=True).start()
        return {"state": state, "qr": qr, "url": scan,
                "invite": "Привет! Чтобы я загружал клипы прямо в твой TikTok, отсканируй этот QR-код в приложении TikTok (поиск → значок сканера) и нажми «Разрешить». Пароль мне не нужен."}
    verifier, challenge = _pkce()
    redir = f"http://127.0.0.1:{port}/callback/"
    PENDING[state].update(verifier=verifier, redirect=redir)
    url = ("https://www.tiktok.com/v2/auth/authorize/?" + urllib.parse.urlencode({
        "client_key": k["id"], "scope": TT_SCOPES, "response_type": "code", "redirect_uri": redir, "state": state,
        "code_challenge": challenge, "code_challenge_method": "S256"}))
    return {"state": state, "url": url,
            "invite": "Привет! Открой ссылку, войди в TikTok и нажми «Разрешить». Если потом откроется пустая страница с ошибкой — скопируй её адрес из адресной строки целиком и пришли мне.\n" + url}


def _tt_exchange(state, cid, code, redir, verifier):
    k = keys().get("tiktok", {})
    data = {"client_key": k["id"], "client_secret": k["secret"], "code": code, "grant_type": "authorization_code", "redirect_uri": redir}
    if verifier:
        data["code_verifier"] = verifier
    _, tok, _ = http("POST", "https://open.tiktokapis.com/v2/oauth/token/", data, form=True)
    if not tok.get("access_token"):
        raise ApiError(_errtext(tok) or "TikTok не выдал доступ")
    tok["exp"] = time.time() + int(tok.get("expires_in", 86400)) - 120
    tok["rexp"] = time.time() + int(tok.get("refresh_expires_in", 31536000)) - 3600
    _finish(state, cid, "tiktok", tok)


def tt_access(c):
    tok = _tok(c, "tiktok")
    if not tok.get("refresh_token"):
        raise ApiError("нет доступа", 401)
    if time.time() > float(tok.get("exp", 0)):
        k = keys().get("tiktok", {})
        _, r, _ = http("POST", "https://open.tiktokapis.com/v2/oauth/token/", {"client_key": k.get("id"), "client_secret": k.get("secret"),
                       "grant_type": "refresh_token", "refresh_token": tok["refresh_token"]}, form=True)
        if not r.get("access_token"):
            raise ApiError(_errtext(r) or "доступ TikTok истёк", 401)
        tok.update(r); tok["exp"] = time.time() + int(r.get("expires_in", 86400)) - 120
        _save_tok(c["id"], "tiktok", tok)
    return tok["access_token"]


def tt_me(c):
    at = tt_access(c)
    _, r, _ = http("GET", "https://open.tiktokapis.com/v2/user/info/?fields=open_id,display_name,avatar_url", headers={"Authorization": f"Bearer {at}"})
    u = (r.get("data") or {}).get("user") or {}
    return {"account": u.get("display_name", ""), "pic": u.get("avatar_url", ""), "uid": u.get("open_id", "")}


def tt_upload(c, path, meta, prog):
    at = tt_access(c)
    hdr = {"Authorization": f"Bearer {at}"}
    size = os.path.getsize(path)
    mb = 1024 * 1024
    if size <= 64 * mb:
        cs, n = size, 1
    else:
        cs = 10 * mb; n = size // cs
    src = {"source": "FILE_UPLOAD", "video_size": size, "chunk_size": cs, "total_chunk_count": n}
    direct = meta.get("tiktok_mode") == "сразу"
    if direct:
        _, ci, _ = http("POST", "https://open.tiktokapis.com/v2/post/publish/creator_info/query/", {}, headers=hdr)
        opts = ((ci.get("data") or {}).get("privacy_level_options")) or ["SELF_ONLY"]
        want = {"public": "PUBLIC_TO_EVERYONE", "unlisted": "MUTUAL_FOLLOW_FRIENDS", "private": "SELF_ONLY"}.get(meta.get("privacy", "public"))
        priv = want if want in opts else opts[0]
        body = {"post_info": {"title": (meta.get("caption") or meta.get("title") or "")[:2200], "privacy_level": priv,
                              "disable_duet": False, "disable_comment": False, "disable_stitch": False, "video_cover_timestamp_ms": 1000},
                "source_info": src}
        _, r, _ = http("POST", "https://open.tiktokapis.com/v2/post/publish/video/init/", body, headers=hdr)
    else:
        _, r, _ = http("POST", "https://open.tiktokapis.com/v2/post/publish/inbox/video/init/", {"source_info": src}, headers=hdr)
    d = r.get("data") or {}
    if not d.get("upload_url"):
        raise ApiError(_errtext(r) or "TikTok не дал адрес загрузки")
    with open(path, "rb") as f:
        for i in range(n):
            J.check()
            a = i * cs; b = size - 1 if i == n - 1 else a + cs - 1
            f.seek(a); data = f.read(b - a + 1)
            http("PUT", d["upload_url"], raw=data, headers={"Content-Type": "video/mp4", "Content-Range": f"bytes {a}-{b}/{size}"}, timeout=300)
            prog((b + 1) / size * 0.9)
    pid = d.get("publish_id"); state = ""
    for _ in range(60):
        J.check(); time.sleep(3)
        _, st, _ = http("POST", "https://open.tiktokapis.com/v2/post/publish/status/fetch/", {"publish_id": pid}, headers=hdr)
        state = (st.get("data") or {}).get("status", "")
        if state in ("SEND_TO_USER_INBOX", "PUBLISH_COMPLETE"):
            break
        if state == "FAILED":
            raise ApiError("TikTok отклонил видео: " + str((st.get("data") or {}).get("fail_reason", "")))
    prog(1.0)
    return {"id": pid, "url": "", "note": "Клип в «Входящих» TikTok у заказчика — ему нужно открыть уведомление и нажать «Опубликовать»."
            if not direct else ("Опубликовано." if state == "PUBLISH_COMPLETE" else "TikTok ещё обрабатывает видео.")}


# ---------------------------------------------------------------- Instagram (ссылка входа)
def ig_redirect():
    return keys_public()["auth_page"]


def ig_start(cid):
    k = keys().get("instagram", {})
    if not (k.get("id") and k.get("secret")):
        raise ValueError("Сначала вставь ключи Instagram в «Заказчики → Ключи»")
    state = secrets.token_urlsafe(12)
    PENDING[state] = {"client": cid, "platform": "instagram", "status": "wait", "msg": "Жду, пока заказчик войдёт в Instagram…", "t": time.time()}
    url = "https://www.instagram.com/oauth/authorize?" + urllib.parse.urlencode({
        "client_id": k["id"], "redirect_uri": ig_redirect(), "response_type": "code", "scope": IG_SCOPES, "state": state})
    return {"state": state, "url": url,
            "invite": "Привет! Чтобы я загружал рилсы прямо в твой Instagram, открой ссылку, войди и нажми «Разрешить». "
                      "Потом на странице Cutfox будет код — пришли его мне. Нужен профессиональный аккаунт (автор или бизнес).\n" + url}


def _ig_exchange(state, cid, code):
    k = keys().get("instagram", {})
    _, r, _ = http("POST", "https://api.instagram.com/oauth/access_token", {"client_id": k["id"], "client_secret": k["secret"],
                   "grant_type": "authorization_code", "redirect_uri": ig_redirect(), "code": code.split("#")[0]}, form=True)
    short = r.get("access_token")
    if not short:
        raise ApiError(_errtext(r) or "Instagram не выдал доступ")
    _, ll, _ = http("GET", "https://graph.instagram.com/access_token?" + urllib.parse.urlencode(
        {"grant_type": "ig_exchange_token", "client_secret": k["secret"], "access_token": short}))
    tok = {"access_token": ll.get("access_token", short), "exp": time.time() + int(ll.get("expires_in", 3600)) - 3600, "user_id": str(r.get("user_id", ""))}
    _finish(state, cid, "instagram", tok)


def ig_access(c):
    tok = _tok(c, "instagram")
    if not tok.get("access_token"):
        raise ApiError("нет доступа", 401)
    if time.time() > float(tok.get("exp", 0)) - 10 * 86400:  # продлеваем заранее (живёт 60 дней)
        try:
            _, r, _ = http("GET", "https://graph.instagram.com/refresh_access_token?" + urllib.parse.urlencode(
                {"grant_type": "ig_refresh_token", "access_token": tok["access_token"]}))
            if r.get("access_token"):
                tok.update(access_token=r["access_token"], exp=time.time() + int(r.get("expires_in", 5184000)) - 3600)
                _save_tok(c["id"], "instagram", tok)
        except ApiError:
            if time.time() > float(tok.get("exp", 0)):
                raise
    return tok["access_token"]


def ig_me(c):
    at = ig_access(c)
    _, r, _ = http("GET", f"{IG_API}/me?" + urllib.parse.urlencode({"fields": "user_id,username,profile_picture_url", "access_token": at}))
    if r.get("user_id"):
        tok = _tok(c, "instagram"); tok["user_id"] = str(r["user_id"]); _save_tok(c["id"], "instagram", tok)
    return {"account": "@" + r.get("username", ""), "pic": r.get("profile_picture_url", ""), "uid": str(r.get("user_id", ""))}


def ig_upload(c, path, meta, prog):
    at = ig_access(c)
    uid = _tok(c, "instagram").get("user_id") or ig_me(c)["uid"]
    _, r, _ = http("POST", f"{IG_API}/{uid}/media", {"media_type": "REELS", "upload_type": "resumable", "caption": (meta.get("caption") or "")[:2200],
                   "share_to_feed": "true", "access_token": at}, form=True)
    cont, uri = r.get("id"), r.get("uri")
    if not cont:
        raise ApiError(_errtext(r) or "Instagram не создал контейнер")
    uri = uri or f"https://rupload.facebook.com/ig-api-upload/v25.0/{cont}"
    size = os.path.getsize(path)
    with open(path, "rb") as f:
        J.check()
        http("POST", uri, raw=f.read(), headers={"Authorization": f"OAuth {at}", "offset": "0", "file_size": str(size)}, timeout=600)
    prog(0.7)
    for _ in range(100):
        J.check(); time.sleep(4)
        _, st, _ = http("GET", f"{IG_API}/{cont}?" + urllib.parse.urlencode({"fields": "status_code,status", "access_token": at}))
        sc = st.get("status_code")
        if sc == "FINISHED":
            break
        if sc in ("ERROR", "EXPIRED"):
            raise ApiError("Instagram не принял видео: " + str(st.get("status", "")))
    _, pub, _ = http("POST", f"{IG_API}/{uid}/media_publish", {"creation_id": cont, "access_token": at}, form=True)
    prog(1.0)
    mid = pub.get("id", "")
    link = ""
    try:
        _, pl, _ = http("GET", f"{IG_API}/{mid}?" + urllib.parse.urlencode({"fields": "permalink", "access_token": at}))
        link = pl.get("permalink", "")
    except ApiError:
        pass
    return {"id": mid, "url": link, "note": ""}


# ---------------------------------------------------------------- общее: завершение входа, проверка, загрузка
ME = {"youtube": yt_me, "tiktok": tt_me, "instagram": ig_me}
UPLOAD = {"youtube": yt_upload, "tiktok": tt_upload, "instagram": ig_upload}


def _finish(state, cid, platform, tok):
    _set_platform(cid, platform, {"status": "ok", "since": time.time()}, tok)
    c = get(cid)
    try:
        info = ME[platform](c)
        _set_platform(cid, platform, dict(info, checked=time.time(), status="ok", err=""))
        PENDING[state].update(status="ok", msg=f"Доступ получен: {info.get('account') or PLATFORMS[platform]}")
    except Exception as e:
        _set_platform(cid, platform, {"checked": time.time(), "status": "ok", "err": str(e)})
        PENDING[state].update(status="ok", msg=f"Доступ получен ({e})")


def finish_code(text):
    """Код или целая ссылка из адресной строки, которую прислал заказчик (TikTok/Instagram)."""
    text = (text or "").strip()
    q = dict(urllib.parse.parse_qsl(urllib.parse.urlparse(text).query)) if "?" in text else {}
    if not q and "code=" in text:
        q = dict(urllib.parse.parse_qsl(text.split("?", 1)[-1]))
    code, state = q.get("code"), q.get("state")
    if not code:  # просто код: берём последний незавершённый вход Instagram/TikTok
        code = text
    if not state:
        waits = [(v["t"], s) for s, v in PENDING.items() if v["status"] == "wait" and v["platform"] in ("instagram", "tiktok")]
        if not waits:
            raise ValueError("Нет начатого подключения — сначала нажми «Подключить»")
        state = max(waits)[1]
    p = PENDING.get(state)
    if not p:
        raise ValueError("Это подключение уже не ждёт — начни заново")
    if p["platform"] == "instagram":
        _ig_exchange(state, p["client"], code)
    else:
        _tt_exchange(state, p["client"], code, p.get("redirect", ""), p.get("verifier"))
    return p


def pending(state):
    p = PENDING.get(state) or {"status": "error", "msg": "не найдено"}
    return {k: v for k, v in p.items() if k not in ("verifier",)}


def check(cid):
    """Проверяет доступ ко всем подключённым площадкам заказчика. → обновлённый заказчик."""
    c = get(cid)
    if not c:
        raise ValueError("нет такого заказчика")
    for p in list((c.get("platforms") or {}).keys()):
        if p not in ME:
            continue
        try:
            info = ME[p](get(cid))
            _set_platform(cid, p, dict(info, status="ok", err="", checked=time.time()))
        except ApiError as e:
            bad = e.code in (400, 401, 403) or "invalid_grant" in str(e) or "access_token" in str(e).lower()
            _set_platform(cid, p, {"status": "нет" if bad else "ошибка", "err": str(e), "checked": time.time()})
        except Exception as e:
            _set_platform(cid, p, {"status": "ошибка", "err": str(e), "checked": time.time()})
    return _public(get(cid))


def disconnect(cid, platform):
    def fn(c):
        (c.get("platforms") or {}).pop(platform, None)
    _update(cid, fn)


def upload(cid, video, targets, meta, line, prog):
    """Загружает файл на отмеченные площадки заказчика. Без доступа — сохраняет в его папку."""
    import shutil
    c = get(cid)
    if not c:
        raise ValueError("нет такого заказчика")
    res = []
    ok_targets = [p for p in targets if ((c.get("platforms") or {}).get(p) or {}).get("status") == "ok"]
    n = max(1, len(ok_targets))
    for i, p in enumerate(ok_targets):
        line(f"Загружаю в {PLATFORMS[p]} ({c['name']})…")
        try:
            r = UPLOAD[p](get(cid), video, meta, lambda x, i=i: prog((i + x) / n))
            res.append(dict(r, platform=p, ok=True))
            line(f"✓ {PLATFORMS[p]}: готово")
        except J.Cancelled:
            raise
        except Exception as e:
            res.append({"platform": p, "ok": False, "error": str(e)})
            line(f"✗ {PLATFORMS[p]}: {e}")
            if isinstance(e, ApiError) and e.code in (401, 403):
                _set_platform(cid, p, {"status": "нет", "err": str(e), "checked": time.time()})
    saved = None
    if not ok_targets or meta.get("also_save") or not all(r.get("ok") for r in res):
        d = folder(c); os.makedirs(d, exist_ok=True)
        saved = os.path.join(d, os.path.basename(video))
        if os.path.abspath(saved) != os.path.abspath(video):
            shutil.copy2(video, saved)
        cap = meta.get("caption")
        if cap:
            with open(os.path.splitext(saved)[0] + ".txt", "w", encoding="utf-8") as f:
                f.write(cap)
        line(f"💾 Сохранено на компьютер: {saved}")
    with _lock:
        d = _load()
        d.setdefault("history", []).append({"t": time.time(), "client": cid, "video": os.path.basename(video), "res": res,
                                            "saved": P.virt(saved) if saved else None})
        d["history"] = d["history"][-300:]
        _save(d)
    return {"results": res, "saved": P.virt(saved) if saved else None, "folder": folder(c)}


def history(cid=None):
    h = _load().get("history") or []
    return [x for x in h if not cid or x["client"] == cid][-50:][::-1]


# ---------------------------------------------------------------- QR
def qr_png(text, name):
    """QR-код картинкой (кладём в кэш, отдаём интерфейсу)."""
    try:
        import qrcode
    except ImportError:
        return ""
    d = os.path.join(P.CACHE, "qr"); os.makedirs(d, exist_ok=True)
    path = os.path.join(d, name)
    img = qrcode.make(text, box_size=10, border=2)
    img.save(path)
    return P.virt(path)
