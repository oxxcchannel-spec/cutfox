# -*- coding: utf-8 -*-
"""Автопоиск лучших моментов в записи стрима.

Сигналы (каждый по желанию):
  чат     — всплески сообщений и смеха в записанном чате (chatlog.py пишет его во время стрима);
  метки   — моменты, отмеченные во время игры (мод Aurora HUD пишет их в marks);
  клипы   — где зрители делали клипы (официальный Twitch API, нужен свой ключ приложения);
  громкость — крики, смех, взрывы (скачивается только звук записи);
  слова   — ключевые слова в речи (распознавание звука записи, долго).
"""
import datetime, glob, json, math, os, re, urllib.parse, urllib.request, wave

from . import core as C
from . import paths as P

CACHE = P.STREAM_CACHE
LAUGH = re.compile(r"(ах){2,}|(ха){2,}|(хе){2,}|лол|lol|kekw|lul|omegalul|ору|орнул|\){3,}|😂|🤣|xd", re.I)
BIN = 5.0


def bins_of(n_sec):
    return [0.0] * (int(n_sec / BIN) + 2)


def smooth(v, r=2):
    out = []
    for i in range(len(v)):
        a, b = max(0, i - r), min(len(v), i + r + 1)
        out.append(sum(v[a:b]) / (b - a))
    return out


def normalize(v):
    nz = sorted(x for x in v if x > 0)
    if not nz:
        return v
    med = nz[len(nz) // 2]
    top = nz[int(len(nz) * 0.98)] if len(nz) > 10 else nz[-1]
    rng = max(1e-6, top - med)
    return [max(0.0, (x - med) / rng) for x in v]


# ---------------------------------------------------------------- чат
def chat_signal(vod_ts, dur, on_line):
    files = glob.glob(os.path.join(P.CHAT, "*.jsonl"))
    b = bins_of(dur); n = 0; samples = {}
    for f in files:
        with open(f, encoding="utf-8") as fh:
            for line in fh:
                try:
                    m = json.loads(line)
                except ValueError:
                    continue
                off = m["t"] - vod_ts
                if 0 <= off < dur:
                    i = int(off / BIN)
                    w = 1.0 + (2.0 if LAUGH.search(m.get("m", "")) else 0.0)
                    b[i] += w; n += 1
                    samples.setdefault(i, []).append(m.get("m", "")[:40])
    on_line(f"Чат: {n} сообщений за время записи")
    return (b, samples) if n else (None, {})


# ---------------------------------------------------------------- метки из игры
MARKS = {  # вид: (вес, значок, на сколько секунд раньше само событие)
    "manual": (6.0, "⭐", 4.0), "kill": (3.0, "⚔", 0.0), "death": (3.0, "💀", 0.0), "totem": (2.5, "🛡", 0.0), "enemy_totem": (2.0, "🛡", 0.0)}


def marks(start_ts, dur):
    """Метки, попавшие в запись: [(секунда записи, вес, подпись)]."""
    out = []
    for f in sorted(glob.glob(os.path.join(P.MARKS, "*.jsonl"))):
        with open(f, encoding="utf-8") as fh:
            for line in fh:
                try:
                    m = json.loads(line); t = float(m["t"])
                except (ValueError, KeyError, TypeError):
                    continue
                w, ic, back = MARKS.get(m.get("kind"), (2.0, "🎮", 0.0))
                off = t - start_ts
                if 0 <= off < dur:
                    out.append((max(0.0, off - back), w, f"{ic} {m.get('text') or 'метка из игры'}"))
    return sorted(out)


_REC = re.compile(r"(20\d\d)-(\d\d)-(\d\d)[ _T](\d\d)[-:.](\d\d)[-:.](\d\d)")


def record_start(path, dur):
    """Когда началась запись с диска. OBS пишет время начала в имя файла; иначе — время файла минус длина."""
    m = _REC.search(os.path.basename(path))
    if m:
        try:
            return datetime.datetime(*map(int, m.groups())).timestamp(), True
        except ValueError:
            pass
    return os.path.getmtime(path) - dur, False


# ---------------------------------------------------------------- клипы (официальный Twitch API)
def helix_clips(vod_id, channel, keys, on_line):
    cid, sec = keys.get("twitch_client_id"), keys.get("twitch_secret")
    if not (cid and sec):
        on_line("Клипы: нужен ключ приложения Twitch (настройки → Вставки и ключи)")
        return []
    tok = json.loads(urllib.request.urlopen(urllib.request.Request(
        "https://id.twitch.tv/oauth2/token", data=urllib.parse.urlencode(
            {"client_id": cid, "client_secret": sec, "grant_type": "client_credentials"}).encode()), timeout=20).read())["access_token"]
    H = {"Client-Id": cid, "Authorization": "Bearer " + tok}
    def get(url):
        return json.loads(urllib.request.urlopen(urllib.request.Request(url, headers=H), timeout=20).read())
    uid = get("https://api.twitch.tv/helix/users?login=" + urllib.parse.quote(channel))["data"][0]["id"]
    out, cursor = [], None
    for _ in range(10):
        d = get(f"https://api.twitch.tv/helix/clips?broadcaster_id={uid}&first=100" + (f"&after={cursor}" if cursor else ""))
        for c in d.get("data", []):
            if str(c.get("video_id")) == str(vod_id) and c.get("vod_offset") is not None:
                out.append({"t": float(c["vod_offset"]), "views": c.get("view_count", 0), "title": c.get("title", "")})
        cursor = (d.get("pagination") or {}).get("cursor")
        if not cursor:
            break
    on_line(f"Клипы: найдено {len(out)} на этой записи")
    return out


# ---------------------------------------------------------------- звук записи
def vod_audio(url, vid, on_line):
    os.makedirs(CACHE, exist_ok=True)
    wav = os.path.join(CACHE, f"{vid}.wav")
    if os.path.exists(wav):
        return wav
    loc = ["--ffmpeg-location", C.BIN] if os.path.isdir(C.BIN) else []
    out = os.path.join(CACHE, f"{vid}.%(ext)s")
    on_line("Скачиваю только звук записи (это быстрее видео)…")
    r = C.run(C.YTDLP + ["--no-playlist", "-f", "Audio_Only/audio_only/bestaudio/worst", "-o", out] + loc + [url],
              capture_output=True, text=True, encoding="utf-8", errors="replace", env=C.UTF8_ENV)
    got = [f for f in glob.glob(os.path.join(CACHE, f"{vid}.*")) if not f.endswith((".wav", ".part"))]
    if not got:
        raise RuntimeError("звук записи не скачался: " + (r.stderr.strip().splitlines()[-1] if r.stderr.strip() else "?"))
    on_line("Готовлю звук…")
    C.run([C.FFMPEG, "-v", "error", "-y", "-i", got[0], "-vn", "-ac", "1", "-ar", "16000", "-c:a", "pcm_s16le", wav], check=True)
    os.remove(got[0])
    return wav


def loud_signal(wav, dur):
    import numpy as np
    b = bins_of(dur)
    with wave.open(wav) as w:
        sr = w.getframerate(); step = int(sr * 0.5)
        while True:
            fr = w.readframes(step * 240)  # по 2 минуты
            if not fr:
                break
            a = np.frombuffer(fr, dtype=np.int16)[::4].astype(np.float32) / 32768.0
            k0 = (w.tell() - len(fr) // 2) / sr
            q = step // 4
            for j in range(0, len(a), q):
                seg = a[j:j + q]
                k = int((k0 + j * 4 / sr) / BIN)
                if k < len(b) and len(seg):
                    b[k] = max(b[k], float(np.sqrt((seg * seg).mean())))
    # громкость относительно соседних минут: важны всплески, а не общий уровень
    out = []
    for i in range(len(b)):
        lo, hi = max(0, i - 12), min(len(b), i + 13)
        loc = sorted(b[lo:hi]); med = loc[len(loc) // 2] or 1e-4
        out.append(max(0.0, b[i] / med - 1.0))
    return out


def words_signal(wav, dur, keywords, S, on_line, on_progress):
    import numpy as np
    with wave.open(wav) as w:
        audio = np.frombuffer(w.readframes(w.getnframes()), dtype=np.int16).astype(np.float32) / 32768.0
    on_line("Распознаю речь всей записи — это долго…")
    words = C.transcribe_array(audio, S, on_line, on_seg=lambda t: on_progress and on_progress(min(0.95, t / max(1, dur))))
    kws = [k.strip().lower() for k in keywords if k.strip()]
    b = bins_of(dur); hits = {}
    for w in words:
        t = w["w"].lower().strip(".,!?…")
        if any(t.startswith(k) for k in kws) or w["w"].endswith("!"):
            i = int(w["s"] / BIN)
            if i < len(b):
                b[i] += 1.0; hits.setdefault(i, []).append(w["w"])
    on_line(f"Слова: {sum(len(v) for v in hits.values())} совпадений")
    return b, hits


# ---------------------------------------------------------------- всё вместе
def find(url, info, opts, S, on_line=C.log, on_progress=None, wav=None):
    """info.timestamp — время начала записи (Unix), по нему ложатся чат и метки из игры."""
    dur = float(info.get("duration") or 0)
    vid = str(info.get("id") or "vod")
    vod_ts = float(info.get("timestamp") or 0)
    if dur <= 0 and (opts.get("loud") or opts.get("words")):
        with wave.open(wav or vod_audio(url, vid, on_line)) as w:
            dur = w.getnframes() / w.getframerate()
    if dur <= 0:
        raise RuntimeError("не знаю длину записи")
    n = len(bins_of(dur))
    total = [0.0] * n
    why = [[] for _ in range(n)]
    weight = {"chat": 1.3, "loud": 1.0, "words": 1.0}
    if opts.get("chat") and url:
        if not vod_ts:
            on_line("Чат: неизвестно время начала записи")
        else:
            sig, samples = chat_signal(vod_ts, dur, on_line)
            if sig:
                sig = normalize(smooth(sig, 1))
                for i, v in enumerate(sig):
                    if v > 0.25:
                        total[i] += v * weight["chat"]; why[i].append("💬 чат оживился" + (": «" + samples.get(i, [""])[0] + "»" if samples.get(i) else ""))
            else:
                on_line("Чат: за время этой записи сообщений не записано (запись чата работает со следующих стримов)")
    marked = {}
    if opts.get("marks", True) and vod_ts:
        got = marks(vod_ts, dur)
        for t, w, text in got:
            i = min(n - 1, int(t / BIN))
            total[i] += w; why[i].append(text); marked.setdefault(i, t)
        if got:
            on_line(f"Метки из игры: {len(got)}")
        elif os.path.isdir(P.MARKS) and os.listdir(P.MARKS):
            on_line("Метки из игры: за время этой записи их нет")
    if (opts.get("loud") or opts.get("words")) and not wav:
        wav = vod_audio(url, vid, on_line)
    if opts.get("loud"):
        sig = normalize(smooth(loud_signal(wav, dur), 0))
        for i, v in enumerate(sig[:n]):
            if v > 0.35:
                total[i] += v * weight["loud"]; why[i].append("🔊 громко")
    if opts.get("words"):
        sig, hits = words_signal(wav, dur, opts.get("keywords") or [], S, on_line, on_progress)
        sig = normalize(smooth(sig, 1))
        for i, v in enumerate(sig[:n]):
            if v > 0.2:
                total[i] += v * weight["words"]; why[i].append("🗣 " + ", ".join(hits.get(i, [])[:3]))
    clips = []
    if opts.get("clips") and url:
        try:
            clips = helix_clips(vid, opts.get("channel") or S["общее"].get("канал") or "", S.get("ключи", {}), on_line)
        except Exception as e:
            on_line(f"Клипы: не получилось ({e})")
        for c in clips:
            i = int(c["t"] / BIN)
            if i < n:
                total[i] += 2.0 + math.log1p(c["views"]); why[i].append(f"🎬 клип «{c['title'][:30]}» ({c['views']} просм.)")
    # пики через минимум 30 секунд
    order = sorted(range(n), key=lambda i: -total[i])
    picked = []
    for i in order:
        if total[i] <= 0 or len(picked) >= int(opts.get("max") or 20):
            break
        if any(abs(i - j) * BIN < float(opts.get("gap") or 30) for j in picked):
            continue
        picked.append(i)
    out = [{"t": round(marked.get(i, i * BIN), 1), "score": round(total[i], 2), "why": list(dict.fromkeys(why[i]))[:4]} for i in picked]
    out.sort(key=lambda m: m["t"])
    on_line(f"Найдено моментов: {len(out)}")
    return out
