# -*- coding: utf-8 -*-
"""Монтаж: таймлайн из кусков разных исходников, вставки и зумы на таймлайне, сборка.

Монтаж (проекты/<имя>.edit.json):
  clips   — главная дорожка по порядку: {id, src, in, out, speed}
  inserts — вставки с временем таймлайна: {id, kind, file, start, dur, vol, x, y, w, mode, sound}
  zooms   — зумы: {id, start, dur, amount, shake}
  caption — подпись для TikTok
Слова (субтитры) хранятся у исходника (проекты/<исходник>.json) во времени исходника,
поэтому правки текста не теряются при перестановке кусков.
"""
import json, os, re, shutil, subprocess, tempfile, threading, uuid, math, wave

from . import core as C
from . import paths as P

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
        return json.load(f)


def save_edit(e):
    os.makedirs(PROJECTS, exist_ok=True)
    with _lock:
        tmp = edit_path(e["id"]) + ".tmp"
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump(e, f, ensure_ascii=False, indent=1)
        os.replace(tmp, edit_path(e["id"]))


def new_edit(src_name=None, name=None):
    eid = uid()
    base = name or (os.path.splitext(src_name)[0] if src_name else "Новый монтаж")
    e = {"id": eid, "name": base[:60], "clips": [], "inserts": [], "zooms": [], "caption": None}
    if src_name:
        pr = src_project(src_name)
        lay = C.load_settings()["раскладка"].get("по_умолчанию") or "разделить"
        e["clips"].append({"id": uid(), "src": src_name, "in": 0.0, "out": round(pr["info"]["dur"], 3), "speed": 1.0, "layout": lay})
    save_edit(e)
    return e


def delete_edit(eid):
    p = edit_path(eid)
    if os.path.exists(p):
        trash = P.TRASH; os.makedirs(trash, exist_ok=True)
        shutil.move(p, os.path.join(trash, os.path.basename(p)))


def clip_len(c):
    if c.get("kind") == "freeze":
        return float(c.get("hold", 1.0))
    return max(0.0, (c["out"] - c["in"]) / max(0.05, float(c.get("speed", 1))))


def duration(e):
    return sum(clip_len(c) for c in e["clips"])


def clip_starts(e):
    t, out = 0.0, []
    for c in e["clips"]:
        out.append(t); t += clip_len(c)
    return out


def out_video(e):
    safe = re.sub(r'[\\/:*?"<>|]+', " ", e["name"]).strip() or e["id"]
    return os.path.join(C.OUT_DIR, f"{safe}.mp4")


# ---------------------------------------------------------------- слова на таймлайне
def timeline_words(e, prs):
    """Слова всех кусков во времени таймлайна (с учётом обрезки, порядка и скорости)."""
    out = []
    for c, T in zip(e["clips"], clip_starts(e)):
        pr = prs.get(c["src"])
        if not pr or c.get("kind") == "freeze":
            continue
        sp = float(c.get("speed", 1))
        for w in pr.get("words") or []:
            mid = (w["s"] + w["e"]) / 2
            if c["in"] <= mid < c["out"]:
                s = T + (max(w["s"], c["in"]) - c["in"]) / sp
                en = T + (min(w["e"], c["out"]) - c["in"]) / sp
                out.append(dict(w, s=round(s, 3), e=round(en, 3), src=c["src"], so=w["s"]))
    return out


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
    model = C.get_model(S, on_line)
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
    """Режет куски по тишине: вместо одного куска — несколько, паузы удалены."""
    out = []
    for c in e["clips"]:
        if c.get("kind") == "freeze" or c.get("reverse"):
            out.append(c); continue
        pr = src_project(c["src"], S)
        spans = C.keep_spans(pr, [c["in"], c["out"]], S)
        for a, b in spans:
            out.append(dict(c, id=uid(), **{"in": round(a, 3), "out": round(b, 3)}))
    removed = duration(e) - sum(clip_len(c) for c in out)
    e["clips"] = out
    return round(removed, 2)


def auto_zooms(e, S):
    """Зумы на громких местах (по словам, если распознано, иначе по громкости)."""
    Z = S["зумы"]
    k, gap, amp = float(Z["чувствительность"]), float(Z["не_чаще_раз_в_сек"]), float(Z["сила"])
    cands = []
    for c, T in zip(e["clips"], clip_starts(e)):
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


# ---------------------------------------------------------------- сборка
def atempo(speed):
    s, parts = float(speed), []
    while s > 2.0:
        parts.append("atempo=2.0"); s /= 2.0
    while s < 0.5:
        parts.append("atempo=0.5"); s /= 0.5
    if abs(s - 1) > 1e-3:
        parts.append(f"atempo={s:.4f}")
    return ("," + ",".join(parts)) if parts else ""


_enc = None
ENC_NAMES = {"nvenc": "видеокарта NVIDIA (NVENC)", "qsv": "видеокарта Intel (QuickSync)", "amf": "видеокарта AMD (AMF)", "x264": "процессор (x264)"}


def _enc_works(codec):
    r = C.run([C.FFMPEG, "-v", "error", "-f", "lavfi", "-i", "color=c=black:s=1080x1920:d=0.3:r=30", "-c:v", codec,
               "-f", "null", "-"], capture_output=True, timeout=30)
    return r.returncode == 0


def pick_encoder(S, on_line=C.log):
    """Кодер видео: видеокарта (NVIDIA → Intel → AMD), если работает, иначе процессор."""
    global _enc
    mode = S["видео"].get("кодер", "авто")
    if mode == "процессор":
        return "x264"
    if _enc is None:
        _enc = "x264"
        for name, codec in (("nvenc", "h264_nvenc"), ("qsv", "h264_qsv"), ("amf", "h264_amf")):
            try:
                if _enc_works(codec):
                    _enc = name; break
            except Exception:
                pass
        on_line("Кодер видео: " + ENC_NAMES[_enc])
    return _enc


def enc_args(S, on_line=C.log):
    V = S["видео"]; q = V.get("скорость", "быстро")
    e = pick_encoder(S, on_line)
    if e == "nvenc":
        cq = {"быстро": 25, "баланс": 23, "качество": 21}.get(q, 24)
        return ["-c:v", "h264_nvenc", "-preset", {"быстро": "p2", "баланс": "p4", "качество": "p6"}.get(q, "p3"), "-tune", "hq",
                "-rc", "vbr", "-cq", str(cq), "-b:v", "0", "-maxrate", "20M", "-bufsize", "40M", "-pix_fmt", "yuv420p"]
    if e == "qsv":
        gq = {"быстро": 24, "баланс": 22, "качество": 20}.get(q, 23)
        return ["-c:v", "h264_qsv", "-preset", "veryfast" if q == "быстро" else "medium", "-global_quality", str(gq),
                "-look_ahead", "0", "-pix_fmt", "nv12"]
    if e == "amf":
        qp = {"быстро": 24, "баланс": 22, "качество": 20}.get(q, 23)
        return ["-c:v", "h264_amf", "-quality", "speed" if q == "быстро" else "balanced", "-rc", "cqp",
                "-qp_i", str(qp), "-qp_p", str(qp + 2), "-pix_fmt", "yuv420p"]
    preset = {"быстро": "veryfast", "баланс": "faster", "качество": "medium"}.get(q, "veryfast")
    return ["-c:v", "libx264", "-preset", preset, "-crf", str(V.get("качество_crf", 20)), "-pix_fmt", "yuv420p"]


FILTERS = {
    "нет": "",
    "ярче": ",eq=brightness=0.05:contrast=1.15:saturation=1.35",
    "драма": ",eq=contrast=1.35:saturation=0.75:brightness=-0.04,vignette=PI/4",
    "ч/б": ",hue=s=0,eq=contrast=1.2",
    "тёплый": ",colorbalance=rs=0.12:gs=0.03:bs=-0.12,eq=saturation=1.15",
    "холодный": ",colorbalance=rs=-0.1:bs=0.15,eq=saturation=1.05",
    "VHS": ",eq=saturation=1.4:contrast=1.1,rgbashift=rh=4:bh=-4,noise=alls=14:allf=t,gblur=sigma=0.8",
}
VOICES = {
    "нет": "",
    "эхо": ",aecho=0.8:0.75:90|180:0.45|0.25",
    "бурундук": ",asetrate=48000*1.45,aresample=48000,atempo=0.6897",
    "низкий": ",asetrate=48000*0.75,aresample=48000,atempo=1.3333",
    "радио": ",highpass=f=450,lowpass=f=3200,acompressor=threshold=0.1:ratio=6,volume=1.6",
    "рация": ",highpass=f=900,lowpass=f=2400,acrusher=bits=8:mix=0.3,volume=1.8",
}
TRANS = ["нет", "вспышка", "затемнение", "зум", "глитч", "свайп"]


def clen_(c):
    if c.get("kind") == "freeze":
        return float(c.get("hold", 1.0))
    return clip_len(c)


def zoom_expr_for(e, S, T0, L, total):
    """Выражение масштаба для куска, который на таймлайне начинается в T0 (t — время внутри куска)."""
    Z = S["зумы"]
    tt = f"(t+{T0:.3f})"
    parts = [f"{float(Z['плавный_наезд'])}*{tt}/{max(total, 0.1):.3f}"]
    for z in e.get("zooms") or []:
        s, d, a = float(z["start"]), float(z["dur"]), float(z.get("amount", Z["сила"]))
        if s + d + 0.3 < T0 or s > T0 + L:
            continue
        parts.append(f"{a:.3f}*min(clip(({tt}-{s:.3f})/0.12,0,1),clip(({s + d:.3f}-{tt})/0.3,0,1))")
    # переход «зум» на стыках
    for B, tr in boundaries(e):
        if tr.get("type") == "зум" and T0 - 0.4 < B < T0 + L + 0.4:
            parts.append(f"0.35*max(0,1-abs({tt}-{B:.3f})/0.25)")
    return "(1+" + "+".join(parts) + ")"


def shake_for(e, S, T0, L, f):
    A = float(S["зумы"]["сила_тряски"]); tt = f"(t+{T0:.3f})"
    sh = [float(z["start"]) for z in e.get("zooms") or [] if z.get("shake") and T0 - 0.4 < float(z["start"]) < T0 + L]
    if not sh:
        return "0"
    return "(" + "+".join(f"between({tt},{s:.3f},{s + 0.35:.3f})*{A}*sin({tt}*{f})*clip(({s + 0.35:.3f}-{tt})/0.35,0,1)" for s in sh) + ")"


def boundaries(e):
    out, t = [], 0.0
    cl = e["clips"]
    for i, c in enumerate(cl[:-1]):
        t += clen_(c)
        tr = c.get("trans") or {}
        if tr.get("type") and tr["type"] != "нет":
            out.append((t, tr))
    return out


def compose(e, S, c, T0, L, inp, total, BW, BH):
    """Цепочка фильтров одного куска → кадр 1080x1920 [lv{n}]."""
    Lo = S["раскладка"]; g, av = Lo["игра"], Lo["аватар"]
    TOP = int(Lo["высота_игры"]); BOT = 1920 - TOP; AVH = min(BOT, int(Lo["высота_аватара"]))
    lay = c.get("layout") or "разделить"
    flt = FILTERS.get(c.get("filter") or "нет", "")
    Zx = zoom_expr_for(e, S, T0, L, total)
    SX, SY = shake_for(e, S, T0, L, 47), shake_for(e, S, T0, L, 39)
    sp = float(c.get("speed", 1))
    n = c["_n"]
    if c.get("kind") == "freeze":
        pre = f"[{inp}:v]trim=end_frame=1,setpts=PTS-STARTPTS,fps=30,tpad=stop_mode=clone:stop_duration={L:.3f},trim=duration={L:.3f}"
    else:
        rev = ",reverse" if c.get("reverse") else ""
        pre = f"[{inp}:v]trim=duration={(c['out'] - c['in']):.3f}{rev},setpts=(PTS-STARTPTS)/{sp:.4f},fps=30"
    pre += f",scale={BW}:{BH}:force_original_aspect_ratio=decrease,pad={BW}:{BH}:(ow-iw)/2:(oh-ih)/2,setsar=1{flt}"
    def crop(r):
        return f"crop=trunc(iw*{r['w']}/2)*2:trunc(ih*{r['h']}/2)*2:iw*{r['x']}:ih*{r['y']}"
    zoom = (f"scale=w='trunc(1080*{Zx}/2)*2':h='trunc(HH*{Zx}/2)*2':eval=frame,"
            f"crop=1080:HH:'(iw-1080)/2+{SX}':'(ih-HH)/2+{SY}'")
    blur = int(Lo["размытие_фона"]); dark = float(Lo["затемнение_фона"])
    def bg(label_in, h, out):
        # размытие в маленьком размере — в разы быстрее
        return (f"[{label_in}]scale=270:-2,crop=270:'min(ih,{max(2, h // 4)})',scale=270:{max(2, h // 4)},boxblur={max(1, blur // 4)}:2,"
                f"scale=1080:{h},eq=brightness=-{dark}:saturation=1.2[{out}]")
    f = []
    if lay == "игра":
        f.append(pre + f",{crop(g)},scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,"
                 + zoom.replace("HH", "1920") + f"[lv{n}]")
    elif lay == "аватар":
        f.append(pre + f",split[a{n}][b{n}]")
        f.append(f"[a{n}]scale=270:480:force_original_aspect_ratio=increase,crop=270:480,boxblur=10:2,scale=1080:1920,eq=brightness=-{dark}[ab{n}]")
        f.append(f"[b{n}]{crop(av)},scale=-2:1500[af{n}]")
        f.append(f"[ab{n}][af{n}]overlay=(W-w)/2:H-h,crop=1080:1920[lv{n}]")
    elif lay == "кружок":
        D = int(Lo.get("кружок_размер", 430)) // 2 * 2; R = D / 2
        ring = max(0, int(Lo.get("кружок_обводка", 8)))
        cx, cy = circle_xy(Lo, D)
        col = Lo.get("цвет_полоски", "#8A2BE2").lstrip("#")
        f.append(pre + f",split[a{n}][b{n}]")
        f.append(f"[a{n}]{crop(g)},scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920," + zoom.replace("HH", "1920") + f"[cg{n}]")
        f.append(f"[b{n}]{crop(av)},crop='min(iw,ih)':'min(iw,ih)',scale={D}:{D},format=rgba[cc{n}]")
        # маска круга: считается один раз (1 кадр) и повторяется
        f.append(f"color=c=black:s={D}x{D}:r=30:d=0.04,format=gray,geq=lum='255*clip({R - ring}-hypot(X-{R - 0.5},Y-{R - 0.5})+0.5,0,1)',"
                 f"loop=loop=-1:size=1,trim=duration={L:.3f},setpts=N/30/TB[cm{n}]")
        f.append(f"[cc{n}][cm{n}]alphamerge[cr{n}]")
        f.append(f"color=c=0x{col}:s={D}x{D}:r=30:d=0.04,format=rgba,geq=r='r(X,Y)':g='g(X,Y)':b='b(X,Y)':"
                 f"a='255*clip({R}-hypot(X-{R - 0.5},Y-{R - 0.5})+0.5,0,1)',loop=loop=-1:size=1,trim=duration={L:.3f},setpts=N/30/TB[ck{n}]")
        f.append(f"[cg{n}][ck{n}]overlay={cx}:{cy}:shortest=1[cq{n}]")
        f.append(f"[cq{n}][cr{n}]overlay={cx}:{cy}:shortest=1[lv{n}]")
    elif lay == "весь кадр":
        f.append(pre + f",split[a{n}][b{n}]")
        f.append(f"[a{n}]scale=270:480:force_original_aspect_ratio=increase,crop=270:480,boxblur=10:2,scale=1080:1920,eq=brightness=-{dark}[ab{n}]")
        f.append(f"[b{n}]scale=1080:-2," + zoom.replace("HH", "608").replace("1080:608:", "1080:608:") + f"[af{n}]")
        f.append(f"[ab{n}][af{n}]overlay=0:(H-h)/2[lv{n}]")
    else:
        seam = f",drawbox=x=0:y={TOP - 3}:w=1080:h=6:color=0x{Lo['цвет_полоски'].lstrip('#')}@0.9:t=fill" if Lo["полоска"] else ""
        f.append(pre + f",split=3[v1_{n}][v2_{n}][v3_{n}]")
        f.append(f"[v1_{n}]{crop(g)},scale=1080:{TOP}:force_original_aspect_ratio=increase,crop=1080:{TOP}," + zoom.replace("HH", str(TOP)) + f"[g{n}]")
        f.append(bg(f"v2_{n}", BOT, f"bg{n}"))
        f.append(f"[v3_{n}]{crop(av)},scale=-2:{AVH}[av{n}]")
        f.append(f"[bg{n}][av{n}]overlay=(W-w)/2:H-h[bt{n}]")
        f.append(f"[g{n}][bt{n}]vstack{seam}[lv{n}]")
    f[-1] = f[-1].replace(f"[lv{n}]", f"[lvr{n}]")
    f.append(f"[lvr{n}]scale=1080:1920,setsar=1,fps=30,format=yuv420p[lv{n}]")
    return f


def circle_xy(Lo, D):
    where = Lo.get("кружок_где", "слева сверху"); m = 50
    x = {"слева": m, "справа": 1080 - D - m}.get(where.split()[0], (1080 - D) // 2)
    y = 170 if "сверху" in where else 1920 - D - 420
    return x, y


def audio_for(c, inp, L, has_audio):
    n = c["_n"]
    if c.get("kind") == "freeze" or not has_audio or c.get("mute"):
        return [f"anullsrc=r=48000:cl=stereo,atrim=0:{L:.3f}[la{n}]"]
    sp = float(c.get("speed", 1))
    rev = ",areverse" if c.get("reverse") else ""
    voice = VOICES.get(c.get("voice") or "нет", "")
    fi, fo = float(c.get("fadein") or 0.02), float(c.get("fadeout") or 0.02)
    return [f"[{inp}:a]atrim=duration={(c['out'] - c['in']):.3f}{rev},asetpts=PTS-STARTPTS{atempo(sp)},aresample=48000,"
            f"aformat=channel_layouts=stereo{voice},volume={float(c.get('vol', 1)):.3f},"
            f"apad=whole_dur={L:.3f},atrim=0:{L:.3f},afade=t=in:d={fi:.3f},afade=t=out:st={max(0, L - fo):.3f}:d={fo:.3f}[la{n}]"]


def render(e, dst, S=None, on_progress=None, on_line=C.log):
    S = S or C.load_settings()
    if not e["clips"]:
        raise RuntimeError("на таймлайне нет ни одного куска")
    prs, inputs = {}, []
    for c in e["clips"]:
        if c["src"] not in prs:
            prs[c["src"]] = src_project(c["src"], S, on_line)
    total = sum(clen_(c) for c in e["clips"])
    big = max(prs[s]["info"]["h"] for s in prs) > 800
    BW, BH = (1920, 1080) if big else (1280, 720)
    fc, cat, T0 = [], "", 0.0
    for i, c in enumerate(e["clips"]):
        c = dict(c, _n=i)
        L = clen_(c)
        p = src_path(c["src"])
        if c.get("kind") == "freeze":
            inputs += ["-ss", f"{c['in']:.3f}", "-i", p]
        else:
            inputs += ["-ss", f"{c['in']:.3f}", "-t", f"{(c['out'] - c['in']) + 0.1:.3f}", "-i", p]
        fc += compose(e, S, c, T0, L, i, total, BW, BH)
        fc += audio_for(c, i, L, prs[c["src"]]["info"]["audio"])
        cat += f"[lv{i}][la{i}]"
        T0 += L
    fc.append(f"{cat}concat=n={len(e['clips'])}:v=1:a=1[vc0][acat]")
    # переходы на стыках (без нахлёста — длина ролика не меняется)
    cur = "vc0"; k = 0
    fl = [(B, tr) for B, tr in boundaries(e)]
    flash = [f"max(0,1-abs(t-{B:.3f})/0.15)" for B, tr in fl if tr["type"] == "вспышка"]
    dip = [f"max(0,1-abs(t-{B:.3f})/0.2)" for B, tr in fl if tr["type"] == "затемнение"]
    if flash or dip:
        br = "+".join([f"0.7*{x}" for x in flash] + [f"-0.9*{x}" for x in dip])
        fc.append(f"[{cur}]eq=brightness='{br}':eval=frame[vt{k}]"); cur = f"vt{k}"; k += 1
    for B, tr in fl:
        if tr["type"] == "глитч":
            fc.append(f"[{cur}]rgbashift=rh=16:bh=-16:gv=6:enable='between(t,{B - 0.12:.3f},{B + 0.12:.3f})',"
                      f"noise=alls=45:allf=t:enable='between(t,{B - 0.12:.3f},{B + 0.12:.3f})'[vt{k}]"); cur = f"vt{k}"; k += 1
        elif tr["type"] == "свайп":
            fc.append(f"[{cur}]gblur=sigma=30:sigmaV=1:enable='between(t,{B - 0.1:.3f},{B + 0.1:.3f})'[vt{k}]"); cur = f"vt{k}"; k += 1
    fc.append(f"[{cur}]null[base0]")
    TOP = int(S["раскладка"]["высота_игры"])
    # вставки
    extra, amix, ducks = [], [], []
    kin = len(e["clips"]) - 1; nb = 0
    music_label = None
    for ins in e.get("inserts") or []:
        path = P.resolve(ins["file"])
        if not os.path.exists(path):
            continue
        kind = ins["kind"]
        if kind == "music":
            kin += 1
            extra += ["-stream_loop", "-1", "-i", path]
            fo = max(0.0, total - 1.5)
            fc.append(f"[{kin}:a]atrim=0:{total:.3f},asetpts=PTS-STARTPTS,volume={float(ins.get('vol', 0.12)):.3f},"
                      f"afade=t=in:d=0.8,afade=t=out:st={fo:.3f}:d=1.5,aresample=48000,aformat=channel_layouts=stereo[mus]")
            music_label = "mus"
            continue
        T = float(ins["start"]); D = min(float(ins.get("dur") or 2), total - T)
        if D <= 0.05 or T >= total:
            continue
        kin += 1
        ext = os.path.splitext(path)[1].lower()
        if kind == "image":
            extra += (["-ignore_loop", "0"] if ext == ".gif" else ["-loop", "1", "-framerate", "30"]) + ["-t", f"{D:.3f}", "-i", path]
        else:
            extra += ["-t", f"{D:.3f}", "-i", path]
        if kind in ("image", "video"):
            if ins.get("mode") == "full":
                fc.append(f"[{kin}:v]fps=30,split[fa{kin}][fb{kin}];[fa{kin}]scale=270:480:force_original_aspect_ratio=increase,crop=270:480,"
                          f"boxblur=8:2,scale=1080:1920,eq=brightness=-0.25[fbg{kin}];[fb{kin}]scale=1080:-2[ffg{kin}];[fbg{kin}][ffg{kin}]overlay=(W-w)/2:(H-h)/2,"
                          f"format=rgba,setpts=PTS-STARTPTS+{T:.3f}/TB[o{kin}]")
                pos = "x=0:y=0"
            else:
                fade = f",fade=t=in:st=0:d=0.12:alpha=1,fade=t=out:st={max(0, D - 0.15):.3f}:d=0.15:alpha=1"
                fc.append(f"[{kin}:v]fps=30,scale={int(ins.get('w', 600)) // 2 * 2}:-2,format=rgba{fade},setpts=PTS-STARTPTS+{T:.3f}/TB[o{kin}]")
                pos = f"x={int(ins.get('x', 540))}-w/2:y={int(ins.get('y', TOP // 2))}-h/2"
            fc.append(f"[base{nb}][o{kin}]overlay={pos}:enable='between(t,{T:.3f},{T + D:.3f})':eof_action=pass[base{nb + 1}]")
            nb += 1
        if kind == "sound" or (kind == "video" and ins.get("audio") and ins.get("sound", True)):
            ms = int(T * 1000)
            amix.append(f"[{kin}:a]atrim=0:{D:.3f},asetpts=PTS-STARTPTS,volume={float(ins.get('vol', 1.0)):.3f},"
                        f"aresample=48000,aformat=channel_layouts=stereo,adelay={ms}|{ms}[mx{kin}]")
            if kind == "video":
                ducks.append((T, T + D))
    # водяной знак и полоска прогресса
    W = S.get("оформление", {})
    icon = P.resolve(W.get("значок") or "") if W.get("значок") else ""
    if W.get("водяной_знак") and icon and os.path.exists(icon):
        kin += 1
        extra += ["-loop", "1", "-framerate", "30", "-t", f"{total:.3f}", "-i", icon]
        sz = int(W.get("размер_значка", 64))
        wx, wy = watermark_xy(W, TOP)
        fc.append(f"[{kin}:v]scale={sz}:-2,format=rgba,colorchannelmixer=aa={float(W.get('прозрачность', 0.85)):.2f}[wm]")
        fc.append(f"[base{nb}][wm]overlay={wx}:{wy}-h/2:shortest=1[base{nb + 1}]"); nb += 1
    if W.get("прогресс"):
        col = W.get("цвет_прогресса", "#8A2BE2").lstrip("#"); hh = int(W.get("высота_прогресса", 10))
        py = 0 if W.get("прогресс_где", "снизу") == "сверху" else 1920 - hh
        fc.append(f"color=c=0x{col}:s=1080x{hh}:r=30:d={total:.3f}[pb]")
        fc.append(f"[base{nb}][pb]overlay=x='-W+W*t/{max(total, 0.1):.3f}':y={py}:shortest=1[base{nb + 1}]"); nb += 1
    fc.append(f"[base{nb}]ass=subs.ass:fontsdir=fonts,format=yuv420p[vout]")
    # звук
    duck = ""
    if ducks:
        duck = ",volume='if(" + "+".join(f"between(t,{a:.3f},{b:.3f})" for a, b in ducks) + ",0.25,1)':eval=frame"
    norm = ",loudnorm=I=-14:TP=-1.5:LRA=11" if S["звук"]["выровнять_громкость"] else ""
    if music_label and S["звук"].get("музыка_тише_под_голос", True):
        fc.append(f"[acat]anull{duck},asplit[am][sc]")
        fc.append(f"[{music_label}][sc]sidechaincompress=threshold=0.03:ratio=6:attack=30:release=400[musd]")
        amix.append("[musd]anull[mxm]")
    else:
        fc.append(f"[acat]anull{duck}[am]")
        if music_label:
            amix.append(f"[{music_label}]anull[mxm]")
    if amix:
        fc += amix
        labels = "[am]" + "".join("[" + re.findall(r"\[(mx\w+)\]$", x)[0] + "]" for x in amix)
        fc.append(f"{labels}amix=inputs={len(amix) + 1}:normalize=0:duration=first:dropout_transition=0{norm}[aout]")
    else:
        fc.append(f"[am]anull{norm}[aout]")
    tmp = tempfile.mkdtemp(prefix="aurora_")
    try:
        os.makedirs(os.path.join(tmp, "fonts"))
        C.copy_fonts(os.path.join(tmp, "fonts"))
        words = timeline_words(e, prs)
        C.build_ass(words, [(0.0, total)], os.path.join(tmp, "subs.ass"), S, extra_events=text_events(e, S, total, TOP))
        with open(os.path.join(tmp, "graph.txt"), "w", encoding="utf-8") as f:
            f.write(";\n".join(fc))
        os.makedirs(os.path.dirname(dst), exist_ok=True)
        part = dst + ".part.mp4"
        def run_ff(enc):
            thr = str(max(2, os.cpu_count() or 4))
            cmd = [C.FFMPEG, "-v", "error", "-nostats", "-progress", "pipe:1", "-y", "-filter_complex_threads", thr,
                   "-filter_threads", thr] + inputs + extra + [
                   C.fc_script(), "graph.txt", "-map", "[vout]", "-map", "[aout]"] + enc + [
                   "-r", "30", "-c:a", "aac", "-b:a", "160k", "-movflags", "+faststart", "-t", f"{total:.3f}", part]
            p = C.popen(cmd, cwd=tmp, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True,
                        encoding="utf-8", errors="replace")
            for line in p.stdout:
                if line.startswith("out_time_us=") and on_progress:
                    try:
                        on_progress(min(1.0, int(line.split("=")[1]) / 1e6 / max(total, 0.1)))
                    except ValueError:
                        pass
            err = p.stderr.read(); p.wait()
            return p.returncode, err
        enc = enc_args(S, on_line)
        rc, err = run_ff(enc)
        if rc != 0 and enc[1] != "libx264":
            global _enc
            on_line("Видеокарта не справилась — собираю на процессоре")
            _enc = "x264"
            rc, err = run_ff(enc_args(S, on_line))
        if rc != 0:
            raise RuntimeError("ffmpeg: " + err.strip()[-700:])
        os.replace(part, dst)
    finally:
        shutil.rmtree(tmp, ignore_errors=True)
        p_ = dst + ".part.mp4"
        if os.path.exists(p_):
            try:
                os.remove(p_)
            except OSError:
                pass
    return {"len": round(total, 2)}


def watermark_xy(W, TOP):
    where = W.get("где", "слева сверху")
    sz = int(W.get("размер_значка", 64))
    y = {"слева сверху": 70, "справа сверху": 70, "над швом": TOP - 50, "слева снизу": 1700}.get(where, 70)
    x = {"справа сверху": 1080 - 60 - sz - 260}.get(where, 50)
    return x, y


def ass_color(hexrgb, alpha=0):
    h = hexrgb.lstrip("#")
    return f"&H{alpha:02X}{h[4:6]}{h[2:4]}{h[0:2]}".upper()


def text_events(e, S, total, TOP):
    """Текстовые плашки и ник водяного знака — как события ASS."""
    ev = []
    for t in e.get("texts") or []:
        s, d = float(t["start"]), float(t["dur"])
        if s >= total:
            continue
        font = t.get("family") or (S["субтитры"].get("шрифт") if t.get("font", "mc") == "mc" else "Rubik Mono One")
        size = int(t.get("size", 80)); col = ass_color(t.get("color", "#FFFFFF"))
        anim = t.get("anim", "pop")
        a = r"\fscx60\fscy60\t(0,120,\fscx108\fscy108)\t(120,200,\fscx100\fscy100)" if anim == "pop" else (r"\fad(200,200)" if anim == "fade" else "")
        txt = str(t.get("text", "")).replace("\n", r"\N")
        if t.get("bg"):
            box = ass_color(t["bg"], 0x30)
            style = rf"\bord{max(8, size // 5)}\3c{box}\4c{box}\shad0"
            ev.append((s, min(total, s + d), "Box", rf"{{\pos({int(t.get('x', 540))},{int(t.get('y', 300))})\fn{font}\fs{size}\c{col}{style}{a}}}{txt}"))
        else:
            ev.append((s, min(total, s + d), "Sub", rf"{{\pos({int(t.get('x', 540))},{int(t.get('y', 300))})\fn{font}\fs{size}\c{col}\bord{max(3, size // 14)}\shad{max(3, size // 10)}{a}}}{txt}"))
    W = S.get("оформление", {})
    if W.get("водяной_знак") and W.get("ник"):
        wx, wy = watermark_xy(W, TOP)
        sz = int(W.get("размер_значка", 64)) if W.get("значок") else -14
        alpha = int((1 - float(W.get("прозрачность", 0.85))) * 255)
        ev.append((0, total, "Sub", rf"{{\an4\pos({wx + sz + 14},{wy})\fn{S["субтитры"].get("шрифт") or "Montserrat ExtraBold"}\fs{int(W.get('размер_ника', 44))}\c{ass_color('#FFFFFF')}\1a&H{alpha:02X}&\bord3\shad3}}{W['ник']}"))
    return ev


def caption(e, S):
    prs = {c["src"]: src_project(c["src"], S) for c in e["clips"]}
    ws = timeline_words(e, prs)
    pr = {"words": ws, "src": e["name"]}
    return C.make_caption(pr, S)
