# -*- coding: utf-8 -*-
"""Монтаж: данные таймлайна, перевод старых монтажей, распознавание, авто-правки. Сборка — render.py.

Монтаж v2 (проекты/<id>.edit.json):
  format  — "9:16" | "1:1" | "4:5" | "16:9"
  tracks  — {"V": [{name, hide, lock}], "A": [{name, mute, solo, lock, vol}]}
  clips   — V1: {id, src, in, out, speed, start, layout, filter, color, fx, trans, vol, mute, kf, …}
  inserts — вставки: image/video/clip (V2…), sound/music (A2…): {id, kind, file|src, in, start, dur, track, x, y, w, kf, …}
  texts   — текст: {id, start, dur, track, text, x, y, size, color, anim, out, kf, …}
  fxl     — слои-эффекты: {id, start, dur, track, fx: [{id, k, …}]}
  zooms, marks [{t, name, color}], io [a, b], caption
Слова (субтитры) хранятся у исходника во времени исходника — правки текста не теряются при перестановке кусков.
"""
import json, os, re, shutil, tempfile, threading, uuid, math, wave

from . import core as C
from . import paths as P
from . import render as R

THUMB_DIR = P.THUMBS
PROJECTS = P.PROJECTS
_lock = threading.Lock()


def uid():
    return uuid.uuid4().hex[:8]


# ---------------------------------------------------------------- исходники
def src_path(name):
    for d in (C.IN_DIR, C.DONE_DIR):
        p = os.path.join(d, os.path.basename(name))
        if os.path.isfile(p):
            return p
    raise FileNotFoundError(name)


def src_project(name, S=None, on_line=C.log):
    """Проект исходника: инфо, громкость, слова. Создаётся без распознавания."""
    p = src_path(name)
    return C.ensure_project(p, S or C.load_settings(), on_line, recognize=False)


def save_src_project(name, pr):
    C.save_project(src_path(name), pr)


def thumbs(name):
    """Полоска кадров исходника: один кадр 160x90 каждые step секунд, сеткой cols x rows."""
    p = src_path(name)
    info = C.probe(p)
    dur = info["dur"]
    step = max(0.5, dur / 240)
    n = int(math.ceil(dur / step))
    cols = min(n, 20)
    rows = int(math.ceil(n / cols))
    os.makedirs(THUMB_DIR, exist_ok=True)
    base = os.path.splitext(os.path.basename(p))[0]
    out = os.path.join(THUMB_DIR, base + ".jpg")
    meta = os.path.join(THUMB_DIR, base + ".json")
    if not (os.path.exists(out) and os.path.getmtime(out) >= os.path.getmtime(p) and os.path.exists(meta)):
        C.run([C.FFMPEG, "-v", "error", "-y", "-skip_frame", "nokey" if step >= 2 else "default", "-i", p,
               "-vf", f"fps=1/{step},scale=160:90:force_original_aspect_ratio=increase,crop=160:90,tile={cols}x{rows}",
               "-frames:v", "1", "-q:v", "5", out], check=True)
        with open(meta, "w", encoding="utf-8") as f:
            json.dump({"step": step, "cols": cols, "rows": rows, "n": n}, f)
    with open(meta, encoding="utf-8") as f:
        m = json.load(f)
    m["file"] = P.virt(out)
    return m


# ---------------------------------------------------------------- прокси: лёгкие копии для плавного просмотра
PROXY_DIR = os.path.join(P.CACHE, "proxy")
_proxy_lock = threading.Lock()


def proxy_path(name):
    return os.path.join(PROXY_DIR, os.path.splitext(os.path.basename(name))[0] + ".mp4")


def has_proxy(name):
    try:
        pp, sp = proxy_path(name), src_path(name)
        return os.path.exists(pp) and os.path.getmtime(pp) >= os.path.getmtime(sp)
    except FileNotFoundError:
        return False


def needs_proxy(name, S=None):
    S = S or C.load_settings()
    if not S["видео"].get("прокси", True) or has_proxy(name):
        return False
    pr = C.load_project(src_path(name))
    info = (pr or {}).get("info") or {}
    return info.get("h", 0) > 720 or info.get("fps", 30) > 31 or info.get("dur", 0) > 1200


def make_proxy(name, on_line=C.log, on_progress=None):
    """540p, ключевой кадр каждые 0.5 с — в окне программы перемотка мгновенная. Сборка берёт оригинал."""
    import subprocess
    from . import jobs as J
    sp = src_path(name); pp = proxy_path(name)
    os.makedirs(PROXY_DIR, exist_ok=True)
    info = C.probe(sp)
    vf = "scale=-2:540" if info["w"] >= info["h"] else "scale=540:-2"
    with _proxy_lock:
        if has_proxy(name):
            return P.virt(pp)
        on_line("Делаю лёгкую копию для плавного просмотра…")
        cmd = [C.FFMPEG, "-v", "error", "-nostats", "-progress", "pipe:1", "-y", "-i", sp, "-vf", vf + ",fps=30", "-c:v", "libx264",
               "-preset", "ultrafast", "-tune", "fastdecode", "-crf", "28", "-g", "15", "-pix_fmt", "yuv420p",
               "-c:a", "aac", "-b:a", "96k", "-ac", "2", "-movflags", "+faststart", pp + ".part.mp4"]
        flags = (0x08000000 | 0x00004000) if os.name == "nt" else 0  # без окна, пониженный приоритет
        p = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, stdin=subprocess.DEVNULL, text=True,
                             encoding="utf-8", errors="replace", creationflags=flags)
        J.track(p)
        try:
            for line in p.stdout:
                if line.startswith("out_time_us=") and on_progress:
                    try:
                        on_progress(min(1.0, int(line.split("=")[1]) / 1e6 / max(info["dur"], 0.1)))
                    except ValueError:
                        pass
            err = p.stderr.read(); p.wait()
        finally:
            J.untrack(p)
        J.check()
        if p.returncode != 0:
            raise RuntimeError("прокси: " + err.strip()[-300:])
        os.replace(pp + ".part.mp4", pp)
    return P.virt(pp)


# ---------------------------------------------------------------- монтажи
def edit_path(eid):
    return os.path.join(PROJECTS, re.sub(r"[^\w\-]+", "_", eid) + ".edit.json")


def list_edits():
    if not os.path.isdir(PROJECTS):
        return []
    out = []
    for f in os.listdir(PROJECTS):
        if f.endswith(".edit.json"):
            try:
                with open(os.path.join(PROJECTS, f), encoding="utf-8") as fh:
                    e = json.load(fh)
                vid = out_video(e)
                out.append({"id": e["id"], "name": e["name"], "clips": len(e["clips"]), "dur": round(duration(e), 2),
                            "mtime": os.path.getmtime(os.path.join(PROJECTS, f)), "done": os.path.exists(vid)})
            except Exception:
                pass
    out.sort(key=lambda e: -e["mtime"])
    return out


def load_edit(eid):
    with open(edit_path(eid), encoding="utf-8") as f:
        return normalize(json.load(f))


DEF_TRACKS = {"V": [{"name": "V1"}, {"name": "V2"}, {"name": "V3"}], "A": [{"name": "A1"}, {"name": "A2"}, {"name": "A3"}]}


def normalize(e):
    """Переводит старый монтаж (куски подряд, без дорожек) в v2 и чинит недостающие поля."""
    for k in ("clips", "inserts", "zooms", "texts", "fxl", "marks"):
        e.setdefault(k, [])
    e.setdefault("format", "9:16")
    if int(e.get("v", 1)) < 2:
        t = 0.0
        for c in e["clips"]:
            c["start"] = round(t, 3); t += clip_len(c)
        for i in e["inserts"]:
            if i.get("kind") == "music":
                i.setdefault("start", 0.0); i["dur"] = round(max(t, 0.1), 3); i["full"] = True; i.setdefault("track", 3)
            elif i.get("kind") == "sound":
                i.setdefault("track", 2)
            else:
                i.setdefault("track", 2)
        for x in e["texts"]:
            x.setdefault("track", 3)
        e["v"] = 2
    e["marks"] = [{"t": float(m), "name": ""} if isinstance(m, (int, float)) else m for m in e["marks"]]
    tr = e.get("tracks") or {}
    e["tracks"] = {"V": tr.get("V") or [dict(x) for x in DEF_TRACKS["V"]], "A": tr.get("A") or [dict(x) for x in DEF_TRACKS["A"]]}
    end = 0.0
    for c in e["clips"]:
        if c.get("start") is None:
            c["start"] = round(end, 3)
        end = max(end, float(c["start"]) + clip_len(c))
        c.setdefault("speed", 1.0)
    e["clips"].sort(key=lambda c: float(c["start"]))
    need_v = max([int(x.get("track", 2)) for x in e["inserts"] if x.get("kind") in R.VIDEO_KINDS]
                 + [int(x.get("track", 3)) for x in e["texts"] + e["fxl"]] + [1])
    need_a = max([int(x.get("track", 2)) for x in e["inserts"] if x.get("kind") in R.AUDIO_KINDS] + [1])
    while len(e["tracks"]["V"]) < need_v:
        e["tracks"]["V"].append({"name": f"V{len(e['tracks']['V']) + 1}"})
    while len(e["tracks"]["A"]) < need_a:
        e["tracks"]["A"].append({"name": f"A{len(e['tracks']['A']) + 1}"})
    return e


def save_edit(e):
    os.makedirs(PROJECTS, exist_ok=True)
    normalize(e)
    with _lock:
        tmp = edit_path(e["id"]) + ".tmp"
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump(e, f, ensure_ascii=False, indent=1)
        os.replace(tmp, edit_path(e["id"]))


def new_edit(src_name=None, name=None, fmt=None):
    eid = uid()
    base = name or (os.path.splitext(src_name)[0] if src_name else "Новый монтаж")
    S = C.load_settings()
    e = {"id": eid, "v": 2, "name": base[:60], "format": fmt or S["общее"].get("формат", "9:16"), "clips": [], "inserts": [],
         "zooms": [], "texts": [], "fxl": [], "marks": [], "caption": None}
    if src_name:
        pr = src_project(src_name)
        lay = S["раскладка"].get("по_умолчанию") or "разделить"
        e["clips"].append({"id": uid(), "src": src_name, "in": 0.0, "out": round(pr["info"]["dur"], 3), "speed": 1.0, "layout": lay, "start": 0.0})
        from . import profiles as PR
        PR.apply_edit(e, S["общее"].get("профиль", "игры"))
    save_edit(e)
    return e


def delete_edit(eid):
    p = edit_path(eid)
    if os.path.exists(p):
        trash = P.TRASH; os.makedirs(trash, exist_ok=True)
        shutil.move(p, os.path.join(trash, os.path.basename(p)))


clip_len = R.clip_len


def duration(e):
    return R.total_len(e)


def clip_starts(e):
    return [float(c.get("start", 0)) for c in e["clips"]]


def pack(e, t0=0.0):
    """Ставит куски V1 встык, начиная с t0 (как «магнит»)."""
    t = t0
    for c in sorted(e["clips"], key=lambda c: float(c.get("start", 0))):
        c["start"] = round(t, 3); t += clip_len(c)
    e["clips"].sort(key=lambda c: c["start"])


def out_video(e):
    safe = re.sub(r'[\\/:*?"<>|]+', " ", e["name"]).strip() or e["id"]
    return os.path.join(C.OUT_DIR, f"{safe}.mp4")


# ---------------------------------------------------------------- слова на таймлайне
timeline_words = R.timeline_words


def used_ranges(e):
    """Какие куски каждого исходника реально стоят на таймлайне (для распознавания)."""
    by = {}
    for c in e["clips"]:
        if c.get("kind") != "freeze":
            by.setdefault(c["src"], []).append([c["in"], c["out"]])
    for k, rs in by.items():
        rs.sort()
        m = []
        for a, b in rs:
            if m and a <= m[-1][1] + 0.3:
                m[-1][1] = max(m[-1][1], b)
            else:
                m.append([a, b])
        by[k] = m
    return by


def subtract(ranges, done):
    out = []
    for a, b in ranges:
        cur = [[a, b]]
        for x, y in done:
            nxt = []
            for p, q in cur:
                if y <= p or x >= q:
                    nxt.append([p, q])
                else:
                    if x > p: nxt.append([p, x])
                    if y < q: nxt.append([y, q])
            cur = nxt
        out += [r for r in cur if r[1] - r[0] > 0.3]
    return out


# ---------------------------------------------------------------- распознавание
def recognize(e, S, on_line=C.log, on_progress=None):
    import numpy as np
    todo = []
    for name, rs in used_ranges(e).items():
        pr = src_project(name, S, on_line)
        if not pr["info"]["audio"]:
            continue
        left = subtract(rs, pr.get("rec") or [])
        if left:
            todo.append((name, pr, left))
    total = sum(b - a for _, _, rs in todo for a, b in rs) or 1
    done_len = 0.0
    if not todo:
        on_line("Все куски уже распознаны")
        return
    C.get_model(S, on_line)
    for name, pr, rs in todo:
        p = src_path(name)
        tmp = tempfile.mkdtemp(prefix="aurora_")
        try:
            wav = os.path.join(tmp, "a.wav")
            C.run([C.FFMPEG, "-v", "error", "-y", "-i", p, "-vn", "-ac", "1", "-ar", "16000", "-c:a", "pcm_s16le", wav], check=True)
            with wave.open(wav) as wf:
                audio = np.frombuffer(wf.readframes(wf.getnframes()), dtype=np.int16).astype(np.float32) / 32768.0
        finally:
            shutil.rmtree(tmp, ignore_errors=True)
        words = [w for w in pr.get("words") or []]
        for a, b in rs:
            pad_a, pad_b = max(0, a - 0.3), min(pr["info"]["dur"], b + 0.3)
            on_line(f"Распознаю {name[:30]}: {a:.0f}–{b:.0f} с")
            new = C.transcribe_array(audio[int(pad_a * 16000):int(pad_b * 16000)], S, on_line,
                                     on_seg=lambda t: on_progress and on_progress(min(0.99, (done_len + t) / total)))
            for w in new:
                w["s"] = round(w["s"] + pad_a, 3); w["e"] = round(w["e"] + pad_a, 3)
            new = [w for w in new if a - 0.05 <= (w["s"] + w["e"]) / 2 <= b + 0.05]
            words = [w for w in words if not (a <= (w["s"] + w["e"]) / 2 <= b)] + new
            done_len += b - a
        words.sort(key=lambda w: w["s"])
        words = C.apply_dictionary(words)
        C.add_loudness(words, pr)
        pr["words"] = words
        pr["rec"] = merge_ranges((pr.get("rec") or []) + [[a, b] for a, b in rs])
        pr["recognized"] = True
        C.save_project(p, pr)
    on_line("Субтитры готовы")


def merge_ranges(rs):
    rs = sorted(rs)
    m = []
    for a, b in rs:
        if m and a <= m[-1][1] + 0.05:
            m[-1][1] = max(m[-1][1], b)
        else:
            m.append([a, b])
    return m


# ---------------------------------------------------------------- авто-правки
def auto_silence(e, S):
    """Режет куски по тишине: вместо одного куска — несколько, паузы удалены, куски встают встык."""
    out = []
    before = duration(e)
    t0 = min([float(c.get("start", 0)) for c in e["clips"]] or [0.0])
    for c in sorted(e["clips"], key=lambda c: float(c.get("start", 0))):
        if c.get("kind") == "freeze" or c.get("reverse"):
            out.append(c); continue
        pr = src_project(c["src"], S)
        spans = C.keep_spans(pr, [c["in"], c["out"]], S)
        for a, b in spans:
            out.append(dict(c, id=uid(), trans=None, **{"in": round(a, 3), "out": round(b, 3)}))
        if out and c.get("trans"):
            out[-1]["trans"] = c["trans"]
    e["clips"] = out
    pack(e, t0)
    end = max([float(c["start"]) + clip_len(c) for c in out] or [0.0])
    for m in e.get("inserts") or []:  # музыка «до конца» — подрезается вместе с видео
        if m.get("kind") == "music" and m.get("full"):
            m["dur"] = round(max(0.1, end - float(m.get("start", 0))), 3)
    return round(before - duration(e), 2)


def auto_zooms(e, S):
    """Зумы на громких местах (по словам, если распознано, иначе по громкости)."""
    Z = S["зумы"]
    k, gap, amp = float(Z["чувствительность"]), float(Z["не_чаще_раз_в_сек"]), float(Z["сила"])
    cands = []
    for c in e["clips"]:
        T = float(c.get("start", 0))
        if c.get("kind") == "freeze":
            continue
        pr = src_project(c["src"], S)
        sp = float(c.get("speed", 1))
        ws = [w for w in pr.get("words") or [] if c["in"] <= w["s"] < c["out"]]
        if ws:
            for w in ws:
                if w.get("l", 0) > k or w["w"].endswith("!"):
                    cands.append((w.get("l", k), T + (w["s"] - c["in"]) / sp, (w["e"] - w["s"]) / sp))
        else:
            rms, hop = pr.get("rms") or [], pr.get("hop", 0.05)
            seg = [v for v in rms[int(c["in"] / hop):int(c["out"] / hop)] if v > 0.003]
            if not seg:
                continue
            med = sorted(seg)[len(seg) // 2]
            i0 = int(c["in"] / hop)
            for i, v in enumerate(rms[i0:int(c["out"] / hop)]):
                if v > med * k * 1.3:
                    cands.append((v / med, T + i * hop / sp, 0.3))
    cands.sort(key=lambda x: -x[0])
    used, zs = [], []
    for sc, t, d in cands:
        if any(abs(t - u) < gap for u in used):
            continue
        used.append(t)
        zs.append({"id": uid(), "start": round(max(0, t - 0.05), 3), "dur": round(max(0.6, d + 0.5), 3), "amount": amp, "shake": False})
    zs.sort(key=lambda z: z["start"])
    # тряска на самых громких
    top = sorted(((sc, t) for sc, t, d in cands), key=lambda x: -x[0])
    nshake = int(Z["тряска_макс"])
    for sc, t in top:
        if nshake <= 0:
            break
        for z in zs:
            if abs(z["start"] + 0.05 - t) < 0.06 and not z["shake"] and sc > k * 1.4:
                z["shake"] = True; nshake -= 1
                break
    keep = [z for z in e.get("zooms") or [] if z.get("manual")]
    e["zooms"] = sorted(keep + zs, key=lambda z: z["start"])
    return len(zs)




def beat_zooms(e, S, amount=0.08):
    """Зумы в такт музыке: ищем удары (резкий рост громкости) в первой музыке монтажа."""
    import numpy as np, wave as _w
    mus = next((m for m in e.get("inserts") or [] if m.get("kind") == "music"), None)
    if not mus:
        return 0
    path = P.resolve(mus["file"])
    tmp = tempfile.mkdtemp(prefix="cutfox_")
    try:
        wav = os.path.join(tmp, "m.wav")
        C.run([C.FFMPEG, "-v", "error", "-y", "-ss", f"{float(mus.get('in') or 0):.3f}", "-i", path, "-t", f"{duration(e):.3f}",
               "-ac", "1", "-ar", "11025", "-c:a", "pcm_s16le", wav], check=True)
        with _w.open(wav) as wf:
            x = np.frombuffer(wf.readframes(wf.getnframes()), dtype=np.int16).astype(np.float32)
    finally:
        shutil.rmtree(tmp, ignore_errors=True)
    hop = 256; n = len(x) // hop
    if n < 10:
        return 0
    env = np.sqrt((x[:n * hop].reshape(n, hop) ** 2).mean(axis=1))
    flux = np.maximum(0, np.diff(env, prepend=env[0]))
    thr = flux.mean() + 1.6 * flux.std()
    beats, last = [], -1.0
    for i, v in enumerate(flux):
        t = float(mus.get("start", 0)) + i * hop / 11025
        if v > thr and t - last > 0.28:
            beats.append(t); last = t
    keep = [z for z in e.get("zooms") or [] if z.get("manual")]
    zs = [{"id": uid(), "start": round(b, 3), "dur": 0.25, "amount": amount, "shake": False, "beat": True} for b in beats]
    e["zooms"] = sorted(keep + zs, key=lambda z: z["start"])
    return len(zs)


def render(e, dst, S=None, on_progress=None, on_line=C.log, frame_at=None):
    return R.render(e, dst, S, on_progress, on_line, src_project=src_project, src_path=src_path, frame_at=frame_at)


def caption(e, S):
    prs = {c["src"]: src_project(c["src"], S) for c in e["clips"]}
    ws = timeline_words(e, prs)
    pr = {"words": ws, "src": e["name"]}
    return C.make_caption(pr, S)
