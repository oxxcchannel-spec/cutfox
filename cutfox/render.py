# -*- coding: utf-8 -*-
"""Сборка монтажа в видео (движок v2).

Таймлайн как в Премьере:
  V1  — главная дорожка: куски исходников ставятся куда угодно, между ними могут быть пустоты (чёрный кадр);
  V2… — вставки поверх: картинки/GIF, мем-видео, куски исходников (картинка в картинке), слои-эффекты, текст;
  A1  — звук кусков V1;  A2… — звуки и музыка.
Порядок наложения — по номеру дорожки. Текст и субтитры всегда сверху (ASS).
Ключевые кадры: item.kf = {свойство: [[t, значение, плавно], …]}, t — от начала элемента.
"""
import copy, os, re, shutil, subprocess, tempfile

from . import core as C
from . import paths as P
from . import fx as FX

FPS = 30
FORMATS = {"9:16": (1080, 1920), "1:1": (1080, 1080), "4:5": (1080, 1350), "16:9": (1920, 1080)}
VIDEO_KINDS = ("image", "video", "clip", "fx")
AUDIO_KINDS = ("sound", "music")


def size(e):
    return FORMATS.get(e.get("format") or "9:16", FORMATS["9:16"])


def geom(S, W, H):
    """Размеры частей кадра для раскладок под формат W×H."""
    Lo = S["раскладка"]
    if H > W * 1.2:  # вертикальные 9:16 и 4:5
        top = int(int(Lo["высота_игры"]) / 1920 * H) // 2 * 2
        avh = min(H - top, int(int(Lo["высота_аватара"]) / 1920 * H))
    else:
        top = int(H * 0.58) // 2 * 2
        avh = int(H * 0.42)
    return {"TOP": top, "BOT": H - top, "AVH": avh // 2 * 2, "land": W > H}


def sub_y(e, S, W, H):
    if e.get("sub_y") is not None:
        return int(e["sub_y"])
    g = geom(S, W, H)
    if H > W * 1.2:
        return g["TOP"] + int(S["субтитры"].get("сдвиг_от_шва", 0))
    return int(H * 0.8)


# ---------------------------------------------------------------- ключевые кадры
def _num(v):
    return f"{float(v):.4f}".rstrip("0").rstrip(".") or "0"


def kf_keys(item, prop):
    k = (item.get("kf") or {}).get(prop) or []
    return sorted(([float(x[0]), float(x[1]), bool(x[2]) if len(x) > 2 else False] for x in k), key=lambda x: x[0])


def kf_expr(keys, tv, default):
    """Кусочно-линейное (или плавное) выражение ffmpeg от переменной времени tv."""
    if not keys:
        return _num(default)
    if len(keys) == 1:
        return _num(keys[0][1])
    expr = _num(keys[-1][1])
    for i in range(len(keys) - 2, -1, -1):
        t0, v0, ease = keys[i]; t1, v1 = keys[i + 1][0], keys[i + 1][1]
        span = max(1e-3, t1 - t0)
        u = f"clip(({tv}-{_num(t0)})/{_num(span)},0,1)"
        if ease:
            u = f"(3*pow({u},2)-2*pow({u},3))"
        expr = f"if(lt({tv},{_num(t1)}),{_num(v0)}+({_num(v1 - v0)})*{u},{expr})"
    return f"if(lt({tv},{_num(keys[0][0])}),{_num(keys[0][1])},{expr})"


def kf_at(keys, t, default):
    if not keys:
        return float(default)
    if t <= keys[0][0]:
        return keys[0][1]
    for i in range(len(keys) - 1):
        t0, v0, ease = keys[i]; t1, v1 = keys[i + 1][0], keys[i + 1][1]
        if t < t1:
            u = (t - t0) / max(1e-3, t1 - t0)
            if ease:
                u = u * u * (3 - 2 * u)
            return v0 + (v1 - v0) * u
    return keys[-1][1]


# ---------------------------------------------------------------- кодер
_enc = None
ENC_NAMES = {"nvenc": "видеокарта NVIDIA (NVENC)", "qsv": "видеокарта Intel (QuickSync)", "amf": "видеокарта AMD (AMF)", "x264": "процессор (x264)"}


def _enc_works(codec):
    r = C.run([C.FFMPEG, "-v", "error", "-f", "lavfi", "-i", "color=c=black:s=1080x1920:d=0.3:r=30", "-c:v", codec,
               "-f", "null", "-"], capture_output=True, timeout=30)
    return r.returncode == 0


def pick_encoder(S, on_line=C.log):
    """Кодер видео: видеокарта (NVIDIA → Intel → AMD), если работает, иначе процессор."""
    global _enc
    if S["видео"].get("кодер", "авто") == "процессор":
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


def enc_args(S, on_line=C.log, force_cpu=False):
    V = S["видео"]; q = V.get("скорость", "быстро")
    e = "x264" if force_cpu else pick_encoder(S, on_line)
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


def reset_encoder():
    global _enc
    _enc = None


# ---------------------------------------------------------------- цвет куска (как Lumetri)
def color_chain(cc):
    if not cc:
        return ""
    f = []
    br, ct, sat = float(cc.get("яркость", 0)), float(cc.get("контраст", 0)), float(cc.get("насыщенность", 0))
    gam = float(cc.get("гамма", 0))
    if br or ct or sat or gam:
        f.append(f"eq=brightness={br * 0.3:.3f}:contrast={1 + ct:.3f}:saturation={1 + sat:.3f}:gamma={1 + gam * 0.5:.3f}")
    temp, tint = float(cc.get("температура", 0)), float(cc.get("оттенок", 0))
    if temp or tint:
        f.append(f"colorbalance=rs={temp * .15:.3f}:bs={-temp * .15:.3f}:gs={tint * .12:.3f}:rm={temp * .08:.3f}:bm={-temp * .08:.3f}")
    if float(cc.get("резкость", 0)):
        f.append(f"unsharp=5:5:{float(cc['резкость']) * 1.5:.2f}")
    if float(cc.get("виньетка", 0)):
        f.append(f"vignette=angle={0.2 + float(cc['виньетка']) * 0.6:.3f}")
    return ("," + ",".join(f)) if f else ""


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
    "улучшить голос": ",highpass=f=80,afftdn=nf=-25,acompressor=threshold=0.125:ratio=3:attack=10:release=200,equalizer=f=3000:t=q:w=1:g=3",
    "шумодав": ",afftdn=nf=-30",
    "эхо": ",aecho=0.8:0.75:90|180:0.45|0.25",
    "бурундук": ",asetrate=48000*1.45,aresample=48000,atempo=0.6897",
    "низкий": ",asetrate=48000*0.75,aresample=48000,atempo=1.3333",
    "робот": ",afftfilt=real='hypot(re,im)*sin(0)':imag='hypot(re,im)*cos(0)':win_size=512:overlap=0.75",
    "радио": ",highpass=f=450,lowpass=f=3200,acompressor=threshold=0.1:ratio=6,volume=1.6",
    "рация": ",highpass=f=900,lowpass=f=2400,acrusher=bits=8:mix=0.3,volume=1.8",
    "зал": ",aecho=0.8:0.6:40|70|110:0.35|0.25|0.15",
}
AFMT = "aresample=48000,aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo"


def atempo(speed):
    s, parts = float(speed), []
    while s > 2.0:
        parts.append("atempo=2.0"); s /= 2.0
    while s < 0.5:
        parts.append("atempo=0.5"); s /= 0.5
    if abs(s - 1) > 1e-3:
        parts.append(f"atempo={s:.4f}")
    return ("," + ",".join(parts)) if parts else ""


# ---------------------------------------------------------------- таймлайн
def clip_len(c):
    if c.get("kind") == "freeze":
        return float(c.get("hold", 1.0))
    return max(0.0, (c["out"] - c["in"]) / max(0.05, float(c.get("speed", 1))))


def vclips(e):
    return sorted(e.get("clips") or [], key=lambda c: float(c.get("start", 0)))


def total_len(e):
    ends = [float(c.get("start", 0)) + clip_len(c) for c in e.get("clips") or []]
    for x in (e.get("inserts") or []):
        if x.get("kind") in VIDEO_KINDS:
            ends.append(float(x["start"]) + float(x.get("dur") or 0))
    for x in (e.get("texts") or []) + (e.get("fxl") or []):
        ends.append(float(x["start"]) + float(x.get("dur") or 0))
    return max(ends) if ends else 0.0


def track_on(e, kind, n):
    """Дорожка не скрыта/не заглушена (с учётом «соло» для звука)."""
    tr = (e.get("tracks") or {}).get(kind) or []
    t = tr[n - 1] if 0 < n <= len(tr) else {}
    if kind == "V":
        return not t.get("hide")
    if t.get("mute"):
        return False
    solo = [i + 1 for i, x in enumerate(tr) if x.get("solo")]
    return not solo or n in solo


def track_vol(e, n):
    tr = (e.get("tracks") or {}).get("A") or []
    return float(tr[n - 1].get("vol", 1)) if 0 < n <= len(tr) else 1.0


def joins(e, eps=1 / 60):
    """Стыки V1: (индекс левого куска, время стыка, переход). Только у кусков встык."""
    cl = vclips(e); out = []
    for i in range(len(cl) - 1):
        a, b = cl[i], cl[i + 1]
        B = float(a["start"]) + clip_len(a)
        if abs(float(b["start"]) - B) < eps:
            out.append((i, B, a.get("trans") or {}))
    return out


def timeline_words(e, prs):
    """Слова всех кусков V1 во времени таймлайна."""
    out = []
    for c in vclips(e):
        pr = prs.get(c["src"])
        if not pr or c.get("kind") == "freeze":
            continue
        T = float(c.get("start", 0)); sp = float(c.get("speed", 1))
        for w in pr.get("words") or []:
            mid = (w["s"] + w["e"]) / 2
            if c["in"] <= mid < c["out"]:
                if c.get("reverse"):
                    continue
                s = T + (max(w["s"], c["in"]) - c["in"]) / sp
                en = T + (min(w["e"], c["out"]) - c["in"]) / sp
                out.append(dict(w, s=round(s, 3), e=round(en, 3), src=c["src"], so=w["s"]))
    return out


# ---------------------------------------------------------------- окно (In–Out, один кадр)
def _shift_kf(kf, d):
    if not kf:
        return kf
    return {p: [[round(k[0] + d, 3)] + list(k[1:]) for k in ks] for p, ks in kf.items()}


def window(e, a, b):
    """Копия монтажа только с отрезком [a, b] таймлайна, время сдвинуто к нулю."""
    e = copy.deepcopy(e)
    cl = []
    for c in vclips(e):
        s, L = float(c["start"]), clip_len(c)
        if s + L <= a or s >= b:
            continue
        sp = float(c.get("speed", 1))
        head, tail = max(0.0, a - s), max(0.0, s + L - b)
        if c.get("kind") == "freeze":
            c["hold"] = round(L - head - tail, 3)
        elif c.get("reverse"):
            c["out"] -= head * sp; c["in"] += tail * sp
        else:
            c["in"] += head * sp; c["out"] -= tail * sp
        c["start"] = round(max(0.0, s - a), 3)
        c["kf"] = _shift_kf(c.get("kf"), -head)
        cl.append(c)
    e["clips"] = cl

    def cut(items, with_in=False):
        out = []
        for x in items or []:
            s, D = float(x["start"]), float(x.get("dur") or 0)
            if x.get("kind") == "music" and x.get("full"):
                D = max(D, b)
            if s + D <= a or s >= b:
                continue
            head, tail = max(0.0, a - s), max(0.0, s + D - b)
            x["start"] = round(max(0.0, s - a), 3); x["dur"] = round(D - head - tail, 3)
            if with_in and head:
                x["in"] = float(x.get("in") or 0) + head * float(x.get("speed", 1))
            x["kf"] = _shift_kf(x.get("kf"), -head)
            if head:
                x["fi"] = 0
            if tail:
                x["fo"] = 0
            out.append(x)
        return out
    e["inserts"] = cut(e.get("inserts"), True)
    e["texts"] = cut(e.get("texts"))
    e["fxl"] = cut(e.get("fxl"))
    zs = []
    for z in e.get("zooms") or []:
        if float(z["start"]) + float(z["dur"]) > a and float(z["start"]) < b:
            z["start"] = round(float(z["start"]) - a, 3); zs.append(z)
    e["zooms"] = zs
    e["_offset"] = a
    return e


# ---------------------------------------------------------------- V1: кусок → кадр W×H
def circle_xy(Lo, D, W, H):
    where = Lo.get("кружок_где", "слева сверху"); m = int(50 * W / 1080)
    x = {"слева": m, "справа": W - D - m}.get(where.split()[0], (W - D) // 2)
    y = int(170 * H / 1920) if "сверху" in where else H - D - int(420 * H / 1920)
    return x, y


def zoom_expr(e, S, c, T0, L, total, lt0):
    """Масштаб кадра куска: плавный наезд + зумы + переход «зум» + ключи масштаба. t — время внутри куска."""
    Z = S["зумы"]
    tt = f"(t+{T0:.3f})"
    parts = [f"{float(Z['плавный_наезд'])}*{tt}/{max(total, 0.1):.3f}"] if float(Z.get("плавный_наезд", 0)) else []
    for z in e.get("zooms") or []:
        s, d, a = float(z["start"]), float(z["dur"]), float(z.get("amount", Z["сила"]))
        if s + d + 0.3 < T0 or s > T0 + L:
            continue
        parts.append(f"{a:.3f}*min(clip(({tt}-{s:.3f})/0.12,0,1),clip(({s + d:.3f}-{tt})/0.3,0,1))")
    for _, B, tr in joins(e):
        if tr.get("type") == "зум" and T0 - 0.4 < B < T0 + L + 0.4:
            parts.append(f"0.35*max(0,1-abs({tt}-{B:.3f})/0.25)")
    base = "(1+" + ("+".join(parts) if parts else "0") + ")"
    sk = kf_keys(c, "s")
    if sk:
        base = f"{base}*({kf_expr(sk, f'(t-{lt0:.3f})', 100)})/100"
    return base


def shake_expr(e, S, T0, L, f, c, axis, lt0):
    A = float(S["зумы"]["сила_тряски"]); tt = f"(t+{T0:.3f})"
    sh = [float(z["start"]) for z in e.get("zooms") or [] if z.get("shake") and T0 - 0.4 < float(z["start"]) < T0 + L]
    parts = [f"between({tt},{s:.3f},{s + 0.35:.3f})*{A}*sin({tt}*{f})*clip(({s + 0.35:.3f}-{tt})/0.35,0,1)" for s in sh]
    pk = kf_keys(c, axis)
    if pk:
        parts.append(f"-({kf_expr(pk, f'(t-{lt0:.3f})', 0)})")
    return "(" + "+".join(parts) + ")" if parts else "0"


def compose(e, S, c, T0, L, inp, total, W, H, BW, BH, ext=(0.0, 0.0), pad=(0.0, 0.0)):
    """Цепочка фильтров одного куска V1 → кадр W×H [lv{n}]. ext — запас для наплыва (секунды таймлайна)."""
    Lo = S["раскладка"]
    g, av = c.get("rg") or Lo["игра"], c.get("ra") or Lo["аватар"]  # своя рамка у куска (двигали прямо на видео) или общая
    G = geom(S, W, H); TOP, BOT, AVH = G["TOP"], G["BOT"], G["AVH"]
    lay = c.get("layout") or "разделить"
    flt = FILTERS.get(c.get("filter") or "нет", "") + color_chain(c.get("color"))
    T0x, Lx = T0 - ext[0], L + ext[0] + ext[1]
    Zx = zoom_expr(e, S, c, T0x, Lx, total, ext[0])
    SX, SY = shake_expr(e, S, T0x, Lx, 47, c, "x", ext[0]), shake_expr(e, S, T0x, Lx, 39, c, "y", ext[0])
    sp = float(c.get("speed", 1))
    n = c["_n"]
    if c.get("kind") == "freeze":
        pre = f"[{inp}:v]trim=end_frame=1,setpts=PTS-STARTPTS,fps={FPS},tpad=stop_mode=clone:stop_duration={Lx:.3f},trim=duration={Lx:.3f}"
    else:
        rev = ",reverse" if c.get("reverse") else ""
        srcd = (c["out"] - c["in"]) + (ext[0] + ext[1] - pad[0] - pad[1]) * sp
        pre = f"[{inp}:v]trim=duration={srcd:.3f}{rev},setpts=(PTS-STARTPTS)/{sp:.4f},fps={FPS}"
        if pad[0] > 0.001 or pad[1] > 0.001:
            pre += f",tpad=start_mode=clone:start_duration={pad[0]:.3f}:stop_mode=clone:stop_duration={pad[1]:.3f}"
    pre += f",scale={BW}:{BH}:force_original_aspect_ratio=decrease,pad={BW}:{BH}:(ow-iw)/2:(oh-ih)/2,setsar=1{flt}"

    def crop(r):
        return f"crop=trunc(iw*{r['w']}/2)*2:trunc(ih*{r['h']}/2)*2:iw*{r['x']}:ih*{r['y']}"

    def zoom(w, h):
        return (f"scale=w='trunc({w}*{Zx}/2)*2':h='trunc({h}*{Zx}/2)*2':eval=frame,"
                f"crop={w}:{h}:'(iw-{w})/2+{SX}':'(ih-{h})/2+{SY}'")

    def cover(r, w, h, z=True):
        return f"{crop(r)},scale={w}:{h}:force_original_aspect_ratio=increase,crop={w}:{h}" + ("," + zoom(w, h) if z else "")
    blur = int(Lo["размытие_фона"]); dark = float(Lo["затемнение_фона"])

    def bgblur(lab, w, h, out):
        return (f"[{lab}]scale={max(2, w // 4) // 2 * 2}:{max(2, h // 4) // 2 * 2}:force_original_aspect_ratio=increase,"
                f"crop={max(2, w // 4) // 2 * 2}:{max(2, h // 4) // 2 * 2},boxblur={max(1, blur // 4)}:2,"
                f"scale={w}:{h},eq=brightness=-{dark}:saturation=1.2[{out}]")
    f = []
    if lay == "игра":
        f.append(pre + f",{cover(g, W, H)}[lv{n}]")
    elif lay == "аватар":
        if G["land"]:
            f.append(pre + f",{cover(av, W, H)}[lv{n}]")
        else:
            f.append(pre + f",split[a{n}][b{n}]")
            f.append(bgblur(f"a{n}", W, H, f"ab{n}"))
            f.append(f"[b{n}]{crop(av)},scale=-2:{int(H * 0.78) // 2 * 2}[af{n}]")
            f.append(f"[ab{n}][af{n}]overlay=(W-w)/2:H-h[lv{n}]")
    elif lay == "кружок":
        D = int(Lo.get("кружок_размер", 430) * min(W, H) / 1080) // 2 * 2; R = D / 2
        ring = max(0, int(Lo.get("кружок_обводка", 8)))
        cx, cy = circle_xy(Lo, D, W, H)
        col = Lo.get("цвет_полоски", "#8A2BE2").lstrip("#")
        f.append(pre + f",split[a{n}][b{n}]")
        f.append(f"[a{n}]{cover(g, W, H)}[cg{n}]")
        f.append(f"[b{n}]{crop(av)},crop='min(iw,ih)':'min(iw,ih)',scale={D}:{D},format=rgba[cc{n}]")
        f.append(f"color=c=black:s={D}x{D}:r={FPS}:d=0.04,format=gray,geq=lum='255*clip({R - ring}-hypot(X-{R - 0.5},Y-{R - 0.5})+0.5,0,1)',"
                 f"loop=loop=-1:size=1,trim=duration={Lx:.3f},setpts=N/{FPS}/TB[cm{n}]")
        f.append(f"[cc{n}][cm{n}]alphamerge[cr{n}]")
        f.append(f"color=c=0x{col}:s={D}x{D}:r={FPS}:d=0.04,format=rgba,geq=r='r(X,Y)':g='g(X,Y)':b='b(X,Y)':"
                 f"a='255*clip({R}-hypot(X-{R - 0.5},Y-{R - 0.5})+0.5,0,1)',loop=loop=-1:size=1,trim=duration={Lx:.3f},setpts=N/{FPS}/TB[ck{n}]")
        f.append(f"[cg{n}][ck{n}]overlay={cx}:{cy}:shortest=1[cq{n}]")
        f.append(f"[cq{n}][cr{n}]overlay={cx}:{cy}:shortest=1[lv{n}]")
    elif lay == "весь кадр":
        ar = BW / BH
        if W / H < ar:
            fw, fh = W, int(W / ar) // 2 * 2
        else:
            fw, fh = int(H * ar) // 2 * 2, H
        f.append(pre + f",split[a{n}][b{n}]")
        f.append(bgblur(f"a{n}", W, H, f"ab{n}"))
        f.append(f"[b{n}]scale={fw}:{fh}," + zoom(fw, fh) + f"[af{n}]")
        f.append(f"[ab{n}][af{n}]overlay=(W-w)/2:(H-h)/2[lv{n}]")
    elif lay == "два спикера":
        if G["land"]:
            hw = W // 2 // 2 * 2
            f.append(pre + f",split[a{n}][b{n}]")
            f.append(f"[a{n}]{cover(g, hw, H)}[l{n}]"); f.append(f"[b{n}]{cover(av, W - hw, H, False)}[r{n}]")
            f.append(f"[l{n}][r{n}]hstack[lv{n}]")
        else:
            f.append(pre + f",split[a{n}][b{n}]")
            f.append(f"[a{n}]{cover(g, W, TOP)}[t{n}]"); f.append(f"[b{n}]{cover(av, W, BOT, False)}[d{n}]")
            f.append(f"[t{n}][d{n}]vstack[lv{n}]")
    elif lay == "камера сверху" and not G["land"]:
        f.append(pre + f",split[a{n}][b{n}]")
        f.append(f"[b{n}]{cover(av, W, BOT, False)}[t{n}]"); f.append(f"[a{n}]{cover(g, W, TOP)}[d{n}]")
        f.append(f"[t{n}][d{n}]vstack[lv{n}]")
    else:  # разделить: игра сверху, камера снизу на размытом фоне (в 16:9 — камера в углу)
        col = Lo.get("цвет_полоски", "#8A2BE2").lstrip("#")
        if G["land"]:
            ph = int(H * 0.34) // 2 * 2
            f.append(pre + f",split[a{n}][b{n}]")
            f.append(f"[a{n}]{cover(g, W, H)}[g{n}]")
            f.append(f"[b{n}]{crop(av)},scale=-2:{ph},pad=iw+8:ih+8:4:4:color=0x{col}[av{n}]")
            f.append(f"[g{n}][av{n}]overlay=W-w-{int(W * .02)}:H-h-{int(H * .04)}[lv{n}]")
        else:
            seam = f",drawbox=x=0:y={TOP - 3}:w={W}:h=6:color=0x{col}@0.9:t=fill" if Lo["полоска"] else ""
            f.append(pre + f",split=3[v1_{n}][v2_{n}][v3_{n}]")
            f.append(f"[v1_{n}]{cover(g, W, TOP)}[g{n}]")
            f.append(bgblur(f"v2_{n}", W, BOT, f"bg{n}"))
            f.append(f"[v3_{n}]{crop(av)},scale=-2:{AVH}[av{n}]")
            f.append(f"[bg{n}][av{n}]overlay=(W-w)/2:H-h[bt{n}]")
            f.append(f"[g{n}][bt{n}]vstack{seam}[lv{n}]")
    f[-1] = f[-1].replace(f"[lv{n}]", f"[lvr{n}]")
    lab = f"lvr{n}"
    rk = kf_keys(c, "r")
    if rk:
        f.append(f"[{lab}]rotate=a='({kf_expr(rk, f'(t-{ext[0]:.3f})', 0)})*PI/180':c=black[lvt{n}]"); lab = f"lvt{n}"
    lab = FX.apply(f, lab, c.get("fx"), W, H, Lx, 0.0)
    f.append(f"[{lab}]scale={W}:{H},setsar=1,fps={FPS},format=yuv420p,settb=1/{FPS}[lv{n}]")
    return f


def audio_for(c, inp, L, has_audio, ext=(0.0, 0.0), pad=(0.0, 0.0)):
    n = c["_n"]; Lx = L + ext[0] + ext[1]
    if c.get("kind") == "freeze" or not has_audio or c.get("mute"):
        return [f"anullsrc=r=48000:cl=stereo,atrim=0:{Lx:.3f},{AFMT}[la{n}]"]
    sp = float(c.get("speed", 1))
    rev = ",areverse" if c.get("reverse") else ""
    voice = VOICES.get(c.get("voice") or "нет", "")
    fi, fo = float(c.get("fadein") or 0.02), float(c.get("fadeout") or 0.02)
    vk = kf_keys(c, "v")
    vol = (f"volume='{float(c.get('vol', 1)):.3f}*({kf_expr(vk, f'(t-{ext[0]:.3f})', 1)})':eval=frame" if vk
           else f"volume={float(c.get('vol', 1)):.3f}")
    srcd = (c["out"] - c["in"]) + (ext[0] + ext[1] - pad[0] - pad[1]) * sp
    delay = int(pad[0] * 1000)
    return [f"[{inp}:a]atrim=duration={srcd:.3f}{rev},asetpts=PTS-STARTPTS{atempo(sp)},{AFMT}{voice},{vol},"
            + (f"adelay={delay}|{delay},asetpts=N/SR/TB," if delay else "")
            + f"apad=whole_dur={Lx:.3f},atrim=0:{Lx:.3f},afade=t=in:d={fi:.3f},afade=t=out:st={max(0, Lx - fo):.3f}:d={fo:.3f}[la{n}]"]


# ---------------------------------------------------------------- вставки поверх
def overlay_item(fc, base, k, ins, kin, W, H, nb):
    """Картинка / мем-видео / кусок исходника поверх. Возвращает новую метку базы."""
    T = float(ins["start"]); D = float(ins["dur"])
    lt = f"(t-{T:.3f})"
    if ins.get("mode") == "full":
        fc.append(f"[{kin}:v]fps={FPS},setpts=PTS-STARTPTS,split[fa{k}][fb{k}];"
                  f"[fa{k}]scale={W // 4}:{H // 4}:force_original_aspect_ratio=increase,crop={W // 4}:{H // 4},boxblur=8:2,scale={W}:{H},eq=brightness=-0.25[fbg{k}];"
                  f"[fb{k}]scale={W}:{H}:force_original_aspect_ratio=decrease[ffg{k}];[fbg{k}][ffg{k}]overlay=(W-w)/2:(H-h)/2,"
                  f"format=rgba,setpts=PTS-STARTPTS+{T:.3f}/TB[o{k}]")
        fc.append(f"[{base}][o{k}]overlay=0:0:enable='between(t,{T:.3f},{T + D:.3f})':eof_action=pass[b{nb}]")
        return f"b{nb}"
    w0 = max(16, int(ins.get("w", 600))) // 2 * 2
    ch = [f"[{kin}:v]fps={FPS},setpts=PTS-STARTPTS"]
    if ins.get("crop"):
        r = ins["crop"]; ch.append(f"crop=trunc(iw*{r['w']}/2)*2:trunc(ih*{r['h']}/2)*2:iw*{r['x']}:ih*{r['y']}")
    key = ins.get("key")
    if key and key.get("on", True):
        ch.append(f"format=rgba,chromakey=0x{str(key.get('color', '#00FF00')).lstrip('#')}:{float(key.get('sim', 0.28)):.3f}:{float(key.get('blend', 0.08)):.3f}")
    shape = ins.get("shape")
    if shape == "круг":
        ch.append(f"crop='min(iw,ih)':'min(iw,ih)',scale={w0}:{w0},format=rgba,"
                  f"geq=r='r(X,Y)':g='g(X,Y)':b='b(X,Y)':a='alpha(X,Y)*clip({w0 / 2}-hypot(X-{w0 / 2 - 0.5},Y-{w0 / 2 - 0.5})+0.5,0,1)'")
    else:
        ch.append(f"scale={w0}:-2")
    ch.append("format=rgba")
    if ins.get("border"):
        b = int(ins["border"]); col = str(ins.get("border_color", "#FFFFFF")).lstrip("#")
        ch.append(f"pad=iw+{2 * b}:ih+{2 * b}:{b}:{b}:color=0x{col}")
    # сначала всё, что требует постоянного размера кадра (поворот, прозрачность), масштаб по ключам — последним
    rk = kf_keys(ins, "r")
    rot = float(ins.get("rot", 0))
    if rk or rot:
        a = f"({kf_expr(rk, lt, rot)})*PI/180" if rk else f"{rot}*PI/180"
        ch.append(f"rotate=a='{a}':c=none:ow='hypot(iw,ih)':oh=ow")
    ok = kf_keys(ins, "o")
    op = float(ins.get("op", 1))
    fi = float(ins.get("fi", 0.12)); fo = float(ins.get("fo", 0.15))
    if fi > 0:
        ch.append(f"fade=t=in:st=0:d={min(fi, D / 2):.3f}:alpha=1")
    if fo > 0:
        ch.append(f"fade=t=out:st={max(0, D - fo):.3f}:d={min(fo, D / 2):.3f}:alpha=1")
    ch.append(f"setpts=PTS-STARTPTS+{T:.3f}/TB")
    if ok:
        ch.append(f"geq=r='r(X,Y)':g='g(X,Y)':b='b(X,Y)':a='alpha(X,Y)*clip({kf_expr(ok, f'(T-{T:.3f})', 1)},0,1)'")
    elif op < 0.999:
        ch.append(f"colorchannelmixer=aa={max(0, op):.3f}")
    sk = kf_keys(ins, "s")
    if sk:
        ch.append(f"scale=w='max(4,trunc(iw*({kf_expr(sk, lt, 100)})/100/2)*2)':h=-2:eval=frame")
    fc.append(",".join(ch) + f"[o{k}]")
    xk, yk = kf_keys(ins, "x"), kf_keys(ins, "y")
    x = kf_expr(xk, lt, ins.get("x", W // 2)) if xk else _num(ins.get("x", W // 2))
    y = kf_expr(yk, lt, ins.get("y", H // 3)) if yk else _num(ins.get("y", H // 3))
    fc.append(f"[{base}][o{k}]overlay=x='{x}-w/2':y='{y}-h/2':enable='between(t,{T:.3f},{T + D:.3f})':eof_action=pass:format=auto[b{nb}]")
    return f"b{nb}"


def fx_layer(fc, base, k, item, W, H, nb):
    T, D = float(item["start"]), float(item["dur"])
    fc.append(f"[{base}]split[ya{k}][yb{k}]")
    fc.append(f"[yb{k}]trim=start={T:.3f}:end={T + D:.3f}[yc{k}]")
    lab = FX.apply(fc, f"yc{k}", item.get("fx"), W, H, D, T)
    fi, fo = float(item.get("fi", 0)), float(item.get("fo", 0))
    fades = ""
    if fi > 0 or fo > 0:
        fades = ",format=yuva420p" + (f",fade=t=in:st={T:.3f}:d={fi:.3f}:alpha=1" if fi > 0 else "") + \
                (f",fade=t=out:st={T + D - fo:.3f}:d={fo:.3f}:alpha=1" if fo > 0 else "")
    fc.append(f"[{lab}]scale={W}:{H}{fades}[yd{k}]")
    fc.append(f"[ya{k}][yd{k}]overlay=0:0:enable='between(t,{T:.3f},{T + D:.3f})':eof_action=pass[b{nb}]")
    return f"b{nb}"


# ---------------------------------------------------------------- текст (ASS)
def ass_color(hexrgb, alpha=0):
    h = str(hexrgb or "#FFFFFF").lstrip("#")
    if len(h) != 6:
        h = "FFFFFF"
    return f"&H{alpha:02X}{h[4:6]}{h[2:4]}{h[0:2]}".upper()


def _esc_ass(s):
    return str(s).replace("\\", "\\\\").replace("{", "(").replace("}", ")").replace("\n", r"\N")


def text_events(e, S, total, W, H):
    """Текстовые элементы → события ASS (с анимациями, 3D и ключевыми кадрами)."""
    ev = []
    for t in sorted(e.get("texts") or [], key=lambda x: int(x.get("track", 3))):
        if not track_on(e, "V", int(t.get("track", 3))):
            continue
        s, d = float(t["start"]), float(t["dur"])
        if s >= total or d <= 0.02:
            continue
        end = min(total, s + d)
        font = t.get("family") or (S["субтитры"].get("шрифт") if t.get("font", "mc") == "mc" else "Rubik Mono One")
        size = int(t.get("size", 80)); col = ass_color(t.get("color", "#FFFFFF"))
        oc = ass_color(t.get("stroke_color", "#000000")); ow = int(t.get("stroke", max(3, size // 14)))
        sh = int(t.get("shadow", max(3, size // 10)))
        layer = 10 + int(t.get("track", 3))
        base = rf"\fn{font}\fs{size}\c{col}\3c{oc}"
        if t.get("bold"):
            base += r"\b1"
        if t.get("italic"):
            base += r"\i1"
        if t.get("bg"):
            box = ass_color(t["bg"], 0x30)
            style = "Box"; base += rf"\bord{max(8, size // 5)}\3c{box}\4c{box}\shad0"
        else:
            style = "Sub"; base += rf"\bord{ow}\shad{sh}"
            if t.get("d3"):  # объём: длинная цветная тень вниз-вправо
                dep = int(t.get("d3_depth", max(4, size // 8)))
                base += rf"\4c{ass_color(t.get('d3_color', '#8A2BE2'))}\xshad{dep}\yshad{dep}\4a&H00&"
        x0, y0 = float(t.get("x", W // 2)), float(t.get("y", int(H * .16)))
        xk, yk, sk, rk, ok = (kf_keys(t, p) for p in ("x", "y", "s", "r", "o"))
        anim, anim_out = t.get("anim", "выпрыгивание"), t.get("out", "нет")
        anim = {"pop": "выпрыгивание", "fade": "наплыв"}.get(anim, anim)
        dur_ms = int((end - s) * 1000)
        a_in = 260
        txt = _esc_ass(t.get("text", ""))
        intro = ""
        if anim == "выпрыгивание":
            intro = r"\fscx60\fscy60\t(0,120,\fscx108\fscy108)\t(120,200,\fscx100\fscy100)"
        elif anim in ("наплыв", "появление"):
            intro = r"\alpha&HFF&\t(0,%d,\alpha&H00&)" % (a_in if anim == "наплыв" else 80)
        elif anim == "увеличение":
            intro = r"\fscx220\fscy220\alpha&HFF&\t(0,%d,\fscx100\fscy100\alpha&H00&)" % a_in
        elif anim == "размытие":
            intro = r"\blur18\alpha&HFF&\t(0,%d,\blur0\alpha&H00&)" % a_in
        elif anim == "переворот 3D":
            intro = r"\frx90\t(0,%d,\frx0)" % (a_in + 120)
        elif anim == "качание 3D":
            intro = r"\fry-35\t(0,400,\fry18)\t(400,700,\fry-8)\t(700,900,\fry0)"
        elif anim == "прыжок":
            intro = r"\fscy40\fscx130\t(0,120,\fscy120\fscx90)\t(120,240,\fscy92\fscx106)\t(240,320,\fscy100\fscx100)"
        out_tags = ""
        if anim_out == "исчезание":
            out_tags = r"\t(%d,%d,\alpha&HFF&)" % (max(0, dur_ms - 250), dur_ms)
        elif anim_out == "уменьшение":
            out_tags = r"\t(%d,%d,\fscx0\fscy0)" % (max(0, dur_ms - 220), dur_ms)
        elif anim_out == "размытие":
            out_tags = r"\t(%d,%d,\blur18\alpha&HFF&)" % (max(0, dur_ms - 250), dur_ms)
        elif anim_out == "переворот 3D":
            out_tags = r"\t(%d,%d,\frx-90)" % (max(0, dur_ms - 300), dur_ms)
        rot = float(t.get("rot", 0))
        rot_tag = rf"\frz{-rot:.1f}" if rot and not rk else ""
        slide = {"выезд слева": (-W * 0.6, 0), "выезд справа": (W * 0.6, 0), "выезд снизу": (0, H * 0.3), "выезд сверху": (0, -H * 0.3)}.get(anim)
        out_slide = {"уезд вверх": (0, -H * 0.3), "уезд вниз": (0, H * 0.3)}.get(anim_out)
        if anim == "печать":
            chars = list(str(t.get("text", "")))
            step = max(25, min(90, int(700 / max(1, len(chars)))))
            txt = "".join((r"{\alpha&HFF&\t(%d,%d,\alpha&H00&)}" % (i * step, i * step + 1)) + _esc_ass(ch) for i, ch in enumerate(chars))
        elif anim == "по словам":
            words = str(t.get("text", "")).split(" ")
            step = max(120, min(400, int(1400 / max(1, len(words)))))
            txt = " ".join((r"{\alpha&HFF&\t(%d,%d,\alpha&H00&)}" % (i * step, i * step + 60)) + _esc_ass(w) for i, w in enumerate(words))
        elif anim == "волна":
            chars = list(str(t.get("text", "")))
            txt = "".join((r"{\fscy70\t(%d,%d,\fscy125)\t(%d,%d,\fscy100)}" % (i * 45, i * 45 + 120, i * 45 + 120, i * 45 + 240)) + _esc_ass(ch) for i, ch in enumerate(chars))
        glow = ""
        if t.get("glow"):  # неоновое свечение: размытая копия под текстом
            gcol = ass_color(t.get("glow_color", t.get("color", "#B46CFF")))
            glow = rf"\bord{max(6, size // 7)}\3c{gcol}\blur{max(6, size // 6)}\shad0\1a&HFF&"

        def emit(a, b, pos, extra=""):
            if b - a < 0.01:
                return
            if glow:
                ev.append((a, b, style, rf"{{{pos}{base}{rot_tag}{glow}{extra}}}" + re.sub(r"\{[^}]*\}", "", txt), layer))
            ev.append((a, b, style, rf"{{{pos}{base}{rot_tag}{extra}}}{txt}", layer + 1))
        if anim in ("дрожь", "глитч"):
            stp = 0.05
            i = 0; tt = s
            while tt < end:
                b = min(end, tt + stp)
                dx = ((i * 7919) % 13 - 6) * (1.2 if anim == "дрожь" else 3)
                dy = ((i * 104729) % 11 - 5) * (1.0 if anim == "дрожь" else 0.6)
                ex = ""
                if anim == "глитч" and i % 3 == 0:
                    ex = rf"\fax{((i % 5) - 2) * 0.15:.2f}\1c{ass_color('#00FFFF') if i % 2 else ass_color('#FF00FF')}"
                emit(tt, b, rf"\an5\pos({x0 + dx:.0f},{y0 + dy:.0f})", ex)
                tt = b; i += 1
            continue
        keyed = xk or yk or sk or rk or ok
        if not keyed:
            if slide:
                pos = rf"\an5\move({x0 + slide[0]:.0f},{y0 + slide[1]:.0f},{x0:.0f},{y0:.0f},0,{a_in + 100})"
            elif out_slide:
                pos = rf"\an5\move({x0:.0f},{y0:.0f},{x0 + out_slide[0]:.0f},{y0 + out_slide[1]:.0f},{max(0, dur_ms - 280)},{dur_ms})"
            else:
                pos = rf"\an5\pos({x0:.0f},{y0:.0f})"
            emit(s, end, pos, intro + out_tags)
            continue
        # ключевые кадры: делим на отрезки между ключами, в каждом — \move и \t
        times = sorted({0.0, end - s} | {k[0] for ks in (xk, yk, sk, rk, ok) for k in ks if 0 < k[0] < end - s})
        for i in range(len(times) - 1):
            a, b = times[i], times[i + 1]
            ms = int((b - a) * 1000)
            xa, xb = kf_at(xk, a, x0), kf_at(xk, b, x0)
            ya, yb = kf_at(yk, a, y0), kf_at(yk, b, y0)
            sa, sb = kf_at(sk, a, 100), kf_at(sk, b, 100)
            ra, rb = kf_at(rk, a, rot), kf_at(rk, b, rot)
            oa, ob = kf_at(ok, a, 1), kf_at(ok, b, 1)
            al = lambda o: f"&H{int((1 - max(0, min(1, o))) * 255):02X}&"
            ex = rf"\fscx{sa:.0f}\fscy{sa:.0f}\frz{-ra:.1f}\alpha{al(oa)}\t(0,{ms},\fscx{sb:.0f}\fscy{sb:.0f}\frz{-rb:.1f}\alpha{al(ob)})"
            if i == 0:
                ex = intro.replace(r"\fscx100\fscy100", rf"\fscx{sa:.0f}\fscy{sa:.0f}") + ex if anim not in ("выпрыгивание", "увеличение", "прыжок") else ex
            emit(s + a, s + b, rf"\an5\move({xa:.0f},{ya:.0f},{xb:.0f},{yb:.0f},0,{ms})", ex)
    return [(a, b, st, txt, ly) for a, b, st, txt, ly in ev]


def brand_events(S, total, W, H, TOP):
    W_ = S.get("оформление", {})
    if not (W_.get("водяной_знак") and W_.get("ник")):
        return []
    wx, wy = watermark_xy(W_, W, H, TOP)
    sz = int(W_.get("размер_значка", 64)) if W_.get("значок") else -14
    alpha = int((1 - float(W_.get("прозрачность", 0.85))) * 255)
    return [(0, total, "Sub", rf"{{\an4\pos({wx + sz + 14},{wy})\fn{S['субтитры'].get('шрифт') or 'Montserrat ExtraBold'}\fs{int(W_.get('размер_ника', 44))}"
                              rf"\c{ass_color('#FFFFFF')}\1a&H{alpha:02X}&\bord3\shad3}}{_esc_ass(W_['ник'])}", 30)]


def watermark_xy(Wd, W, H, TOP):
    where = Wd.get("где", "слева сверху")
    sz = int(Wd.get("размер_значка", 64))
    y = {"слева сверху": int(70 * H / 1920) + 40, "справа сверху": int(70 * H / 1920) + 40, "над швом": TOP - 50,
         "слева снизу": H - int(220 * H / 1920)}.get(where, 70)
    x = {"справа сверху": W - 60 - sz - 260}.get(where, 50)
    return x, y


# ---------------------------------------------------------------- сборка
def render(e, dst, S=None, on_progress=None, on_line=C.log, src_project=None, src_path=None, frame_at=None, hw=True):
    """Собирает монтаж в dst. frame_at=t — только один кадр (JPEG) для точного предпросмотра."""
    S = S or C.load_settings()
    W, H = size(e)
    if frame_at is not None:
        e = window(e, max(0.0, frame_at), frame_at + 0.2)
    elif e.get("io") and e.get("io_export"):
        a, b = e["io"]
        e = window(e, float(a), float(b))
    total = total_len(e)
    if total <= 0.05:
        raise RuntimeError("на таймлайне ничего нет")
    cl = vclips(e) if track_on(e, "V", 1) else []
    prs = {}
    for c in cl:
        if c["src"] not in prs:
            prs[c["src"]] = src_project(c["src"], S, on_line)
    for ins in e.get("inserts") or []:
        if ins.get("kind") == "clip" and ins["src"] not in prs:
            prs[ins["src"]] = src_project(ins["src"], S, on_line)
    big = max([prs[s]["info"]["h"] for s in prs] or [720]) > 800 or max(W, H) > 1920
    BW, BH = (1920, 1080) if big else (1280, 720)
    G = geom(S, W, H)
    fc, inputs = [], []
    hwdec = hw and S["видео"].get("декодер", "авто") != "процессор" and len(cl) <= 12
    hwa = ["-hwaccel", "auto"] if hwdec else []

    # --- V1: сегменты (куски и пустоты), запасы для наплывов
    segs = []; t = 0.0
    for c in cl:
        s = float(c["start"])
        if s > t + 1 / 60:
            segs.append({"gap": s - t})
        L = clip_len(c)
        if s < t - 1 / 60:  # наложение на V1 — обрезаем голову
            cut = t - s
            if cut >= L - 0.05:
                continue
            c = dict(c); sp = float(c.get("speed", 1))
            if c.get("kind") == "freeze":
                c["hold"] = L - cut
            elif c.get("reverse"):
                c["out"] -= cut * sp
            else:
                c["in"] += cut * sp
            s = t; L = clip_len(c)
        segs.append({"clip": c, "T0": s, "L": L, "ext": [0.0, 0.0], "pad": [0.0, 0.0], "x": None})
        t = s + L
    if t < total - 1 / 60:
        segs.append({"gap": total - t})
    # наплывы между соседними кусками
    for i in range(len(segs) - 1):
        a, b = segs[i], segs[i + 1]
        if "clip" not in a or "clip" not in b:
            continue
        tr = a["clip"].get("trans") or {}
        ty = tr.get("type") or "нет"
        if ty not in FX.XFADE or a["clip"].get("reverse") or b["clip"].get("reverse"):
            continue
        d = min(float(tr.get("dur", 0.5)), a["L"] * 0.9, b["L"] * 0.9, 2.0)
        if d < 0.1:
            continue
        h = d / 2
        a["ext"][1] = h; b["ext"][0] = h
        for seg, side in ((a, 1), (b, 0)):
            c = seg["clip"]
            if c.get("kind") == "freeze":
                continue
            sp = float(c.get("speed", 1))
            have = (c["in"] / sp) if side == 0 else ((prs[c["src"]]["info"]["dur"] - c["out"]) / sp)
            seg["pad"][side] = max(0.0, h - max(0.0, have))
        a["x"] = (FX.XFADE[ty], d)
    # входы и цепочки
    n_in = 0
    for i, sg in enumerate(segs):
        if "gap" in sg:
            fc.append(f"color=c=black:s={W}x{H}:r={FPS}:d={sg['gap']:.3f},format=yuv420p,setsar=1,settb=1/{FPS}[lv{i}]")
            fc.append(f"anullsrc=r=48000:cl=stereo,atrim=0:{sg['gap']:.3f},{AFMT}[la{i}]")
            sg["len"] = sg["gap"]
            continue
        c = dict(sg["clip"], _n=i)
        sp = float(c.get("speed", 1))
        p = src_path(c["src"])
        ext, pad = sg["ext"], sg["pad"]
        if c.get("kind") == "freeze":
            inputs += hwa + ["-ss", f"{c['in']:.3f}", "-i", p]
        else:
            a0 = c["in"] - (ext[0] - pad[0]) * sp
            dd = (c["out"] - c["in"]) + (ext[0] + ext[1] - pad[0] - pad[1]) * sp
            inputs += hwa + ["-ss", f"{max(0, a0):.3f}", "-t", f"{dd + 0.1:.3f}", "-i", p]
        fc += compose(e, S, c, sg["T0"], sg["L"], n_in, total, W, H, BW, BH, ext, pad)
        has_a = prs[c["src"]]["info"]["audio"] and track_on(e, "A", 1)
        fc += audio_for(c, n_in, sg["L"], has_a, ext, pad)
        sg["len"] = sg["L"] + ext[0] + ext[1]
        n_in += 1
    if not segs:
        fc.append(f"color=c=black:s={W}x{H}:r={FPS}:d={total:.3f},format=yuv420p,setsar=1[lv0]")
        fc.append(f"anullsrc=r=48000:cl=stereo,atrim=0:{total:.3f},{AFMT}[la0]")
        segs = [{"gap": total, "len": total}]
    # склейка: наплывы через xfade/acrossfade, остальное — concat
    blocks = []; cv, ca, clen_ = "lv0", "la0", segs[0]["len"]; k = 0
    for i in range(1, len(segs)):
        prev = segs[i - 1]
        if prev.get("x"):
            tname, d = prev["x"]
            fc.append(f"[{cv}][lv{i}]xfade=transition={tname}:duration={d:.3f}:offset={clen_ - d:.3f}[xv{k}]")
            fc.append(f"[{ca}][la{i}]acrossfade=d={d:.3f}:c1=tri:c2=tri[xa{k}]")
            cv, ca, clen_ = f"xv{k}", f"xa{k}", clen_ + segs[i]["len"] - d; k += 1
        else:
            blocks.append((cv, ca)); cv, ca, clen_ = f"lv{i}", f"la{i}", segs[i]["len"]
    blocks.append((cv, ca))
    if len(blocks) > 1:
        fc.append("".join(f"[{v}][{a}]" for v, a in blocks) + f"concat=n={len(blocks)}:v=1:a=1[vc0][acat]")
    else:
        fc.append(f"[{blocks[0][0]}]null[vc0]"); fc.append(f"[{blocks[0][1]}]anull[acat]")
    # удары-переходы на стыках (без нахлёста)
    cur = "vc0"; k = 0
    tj = [(B, tr) for _, B, tr in joins({"clips": cl}) if (tr.get("type") or "нет") in FX.PUNCH]
    flash = [f"max(0,1-abs(t-{B:.3f})/0.15)" for B, tr in tj if tr["type"] == "вспышка"]
    dip = [f"max(0,1-abs(t-{B:.3f})/0.2)" for B, tr in tj if tr["type"] == "затемнение"]
    if flash or dip:
        br = "+".join([f"0.7*{x}" for x in flash] + [f"-0.9*{x}" for x in dip])
        fc.append(f"[{cur}]eq=brightness='{br}':eval=frame[vt{k}]"); cur = f"vt{k}"; k += 1
    for B, tr in tj:
        if tr["type"] not in ("вспышка", "затемнение", "зум"):
            cur2 = FX.punch(fc, cur, f"{k}", B, tr["type"], W, H, float(tr.get("dur", 0.3)))
            if cur2 != cur:
                cur = cur2; k += 1
    base = cur
    # --- дорожки V2…: вставки и слои-эффекты по порядку дорожек
    extra, amix, ducks, music = [], [], [], []
    kin = n_in - 1; nb = 0
    items = [x for x in (e.get("inserts") or []) if x.get("kind") in VIDEO_KINDS] + [dict(x, kind="fx") for x in e.get("fxl") or []]
    items.sort(key=lambda x: (int(x.get("track", 2)), float(x["start"])))
    for ins in items:
        if not track_on(e, "V", int(ins.get("track", 2))):
            continue
        T = float(ins["start"]); D = min(float(ins.get("dur") or 2), total - T)
        if D <= 0.04 or T >= total:
            continue
        ins = dict(ins, dur=D)
        if ins["kind"] == "fx":
            nb += 1; base = fx_layer(fc, base, f"{nb}", ins, W, H, nb); continue
        if ins["kind"] == "clip":
            path = src_path(ins["src"])
        else:
            path = P.resolve(ins["file"])
        if not os.path.exists(path):
            continue
        kin += 1
        ext = os.path.splitext(path)[1].lower()
        if ins["kind"] == "image":
            extra += (["-ignore_loop", "0"] if ext == ".gif" else ["-loop", "1", "-framerate", str(FPS)]) + ["-t", f"{D:.3f}", "-i", path]
        else:
            loop = ["-stream_loop", "-1"] if ins.get("loop") else []
            extra += loop + ["-ss", f"{float(ins.get('in') or 0):.3f}", "-t", f"{D:.3f}", "-i", path]
        nb += 1
        base = overlay_item(fc, base, f"{nb}", ins, kin, W, H, nb)
        has_a = ins["kind"] in ("video", "clip") and ins.get("sound", True) and (
            ins.get("audio", True) if ins["kind"] == "video" else prs[ins["src"]]["info"]["audio"])
        if has_a:
            ms = int(T * 1000)
            fc.append(f"[{kin}:a]atrim=0:{D:.3f},asetpts=PTS-STARTPTS,volume={float(ins.get('vol', 1.0)):.3f},{AFMT},adelay={ms}|{ms}[mx{kin}]")
            amix.append(f"[mx{kin}]")
            if ins["kind"] == "video":
                ducks.append((T, T + D))
    # водяной знак, полоска прогресса
    Wd = S.get("оформление", {})
    icon = P.resolve(Wd.get("значок") or "") if Wd.get("значок") else ""
    if Wd.get("водяной_знак") and icon and os.path.exists(icon):
        kin += 1
        extra += ["-loop", "1", "-framerate", str(FPS), "-t", f"{total:.3f}", "-i", icon]
        sz = int(Wd.get("размер_значка", 64))
        wx, wy = watermark_xy(Wd, W, H, G["TOP"])
        fc.append(f"[{kin}:v]scale={sz}:-2,format=rgba,colorchannelmixer=aa={float(Wd.get('прозрачность', 0.85)):.2f}[wm]")
        nb += 1; fc.append(f"[{base}][wm]overlay={wx}:{wy}-h/2:shortest=1[b{nb}]"); base = f"b{nb}"
    if Wd.get("прогресс") and frame_at is None:
        col = Wd.get("цвет_прогресса", "#8A2BE2").lstrip("#"); hh = int(Wd.get("высота_прогресса", 10))
        py = 0 if Wd.get("прогресс_где", "снизу") == "сверху" else H - hh
        fc.append(f"color=c=0x{col}:s={W}x{hh}:r={FPS}:d={total:.3f}[pb]")
        nb += 1; fc.append(f"[{base}][pb]overlay=x='-W+W*t/{max(total, 0.1):.3f}':y={py}:shortest=1[b{nb}]"); base = f"b{nb}"
    fc.append(f"[{base}]ass=subs.ass:fontsdir=fonts,format=yuv420p[vout]")
    # --- звук: A1 + вставки + дорожки A2…
    for ins in e.get("inserts") or []:
        if ins.get("kind") not in AUDIO_KINDS:
            continue
        tr = int(ins.get("track", 2 if ins["kind"] == "sound" else 3))
        if not track_on(e, "A", tr):
            continue
        path = P.resolve(ins["file"])
        if not os.path.exists(path):
            continue
        T = float(ins.get("start", 0))
        D = (total - T) if (ins["kind"] == "music" and ins.get("full", False)) else min(float(ins.get("dur") or 2), total - T)
        if D <= 0.04 or T >= total:
            continue
        kin += 1
        loop = ["-stream_loop", "-1"] if ins["kind"] == "music" or ins.get("loop") else []
        extra += loop + ["-ss", f"{float(ins.get('in') or 0):.3f}", "-i", path]
        vol = float(ins.get("vol", 0.12 if ins["kind"] == "music" else 1.0)) * track_vol(e, tr)
        vk = kf_keys(ins, "v")
        vf = f"volume='{vol:.3f}*({kf_expr(vk, 't', 1)})':eval=frame" if vk else f"volume={vol:.3f}"
        fi = float(ins.get("fi", 0.8 if ins["kind"] == "music" else 0)); fo = float(ins.get("fo", 1.5 if ins["kind"] == "music" else 0))
        fades = (f",afade=t=in:d={fi:.3f}" if fi > 0 else "") + (f",afade=t=out:st={max(0, D - fo):.3f}:d={fo:.3f}" if fo > 0 else "")
        ms = int(T * 1000)
        lab = f"mu{kin}" if ins["kind"] == "music" else f"mx{kin}"
        fc.append(f"[{kin}:a]atrim=0:{D:.3f},asetpts=PTS-STARTPTS,{vf}{fades},{AFMT},adelay={ms}|{ms}[{lab}]")
        if ins["kind"] == "music" and ins.get("duck", True):
            music.append(f"[{lab}]")
        else:
            amix.append(f"[{lab}]")
    duck = ""
    if ducks:
        duck = ",volume='if(" + "+".join(f"between(t,{a:.3f},{b:.3f})" for a, b in ducks) + ",0.25,1)':eval=frame"
    a1 = track_vol(e, 1)
    vol1 = f",volume={a1:.3f}" if abs(a1 - 1) > 1e-3 else ""
    norm = ",loudnorm=I=-14:TP=-1.5:LRA=11" if S["звук"]["выровнять_громкость"] else ""
    mix_labels = []
    if music and S["звук"].get("музыка_тише_под_голос", True):
        fc.append(f"[acat]anull{duck}{vol1},asplit[am][sc]")
        if len(music) > 1:
            fc.append("".join(music) + f"amix=inputs={len(music)}:normalize=0[musall]")
        else:
            fc.append(f"{music[0]}anull[musall]")
        fc.append("[musall][sc]sidechaincompress=threshold=0.03:ratio=6:attack=30:release=400[musd]")
        mix_labels.append("[musd]")
    else:
        fc.append(f"[acat]anull{duck}{vol1}[am]")
        mix_labels += music
    mix_labels += amix
    if mix_labels:
        fc.append("[am]" + "".join(mix_labels) + f"amix=inputs={len(mix_labels) + 1}:normalize=0:duration=first:dropout_transition=0{norm}[aout]")
    else:
        fc.append(f"[am]anull{norm}[aout]")
    # --- субтитры и текст
    tmp = tempfile.mkdtemp(prefix="cutfox_")
    try:
        os.makedirs(os.path.join(tmp, "fonts"))
        C.copy_fonts(os.path.join(tmp, "fonts"))
        words = timeline_words({"clips": cl}, prs) if not e.get("subs_off") else []
        ev = text_events(e, S, total, W, H) + brand_events(S, total, W, H, G["TOP"])
        C.build_ass(words, [(0.0, total)], os.path.join(tmp, "subs.ass"), S, extra_events=ev, W=W, H=H, y=sub_y(e, S, W, H),
                    style=e.get("sub_style"))
        with open(os.path.join(tmp, "graph.txt"), "w", encoding="utf-8") as f:
            f.write(";\n".join(fc))
        if os.environ.get("CUTFOX_KEEP_GRAPH"):
            shutil.copy(os.path.join(tmp, "graph.txt"), dst + ".graph.txt")
        os.makedirs(os.path.dirname(os.path.abspath(dst)), exist_ok=True)

        def run_ff(enc, ins_):
            thr = str(max(2, os.cpu_count() or 4))
            if frame_at is not None:
                outa = ["-map", "[vout]", "-frames:v", "1", "-q:v", "3", "-update", "1", dst, "-map", "[aout]", "-f", "null", "-"]
            else:
                outa = ["-map", "[vout]", "-map", "[aout]"] + enc + ["-r", str(FPS), "-c:a", "aac", "-b:a", "160k",
                                                                      "-movflags", "+faststart", "-t", f"{total:.3f}", part]
            cmd = [C.FFMPEG, "-v", "error", "-nostats", "-progress", "pipe:1", "-y", "-filter_complex_threads", thr,
                   "-filter_threads", thr] + ins_ + extra + [C.fc_script(), "graph.txt"] + outa
            p = C.popen(cmd, cwd=tmp, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, encoding="utf-8", errors="replace")
            for line in p.stdout:
                if line.startswith("out_time_us=") and on_progress:
                    try:
                        on_progress(min(1.0, int(line.split("=")[1]) / 1e6 / max(total, 0.1)))
                    except ValueError:
                        pass
            err = p.stderr.read(); p.wait()
            return p.returncode, err
        part = dst + ".part.mp4"
        enc = enc_args(S, on_line)
        rc, err = run_ff(enc, inputs)
        if rc != 0 and hwdec:
            on_line("Аппаратное декодирование не сработало — читаю видео процессором")
            rc, err = run_ff(enc, [a for a in inputs if a not in ("-hwaccel", "auto")])
            inputs = [a for a in inputs if a not in ("-hwaccel", "auto")]
        if rc != 0 and enc[1] != "libx264" and frame_at is None:
            on_line("Видеокарта не справилась — собираю на процессоре")
            rc, err = run_ff(enc_args(S, on_line, force_cpu=True), inputs)
        if rc != 0:
            raise RuntimeError("ffmpeg: " + err.strip()[-900:])
        if frame_at is None:
            os.replace(part, dst)
    finally:
        shutil.rmtree(tmp, ignore_errors=True)
        p_ = dst + ".part.mp4"
        if os.path.exists(p_):
            try:
                os.remove(p_)
            except OSError:
                pass
    return {"len": round(total, 2), "w": W, "h": H}
