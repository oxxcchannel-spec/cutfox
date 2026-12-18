# -*- coding: utf-8 -*-
"""Библиотека эффектов, переходов и анимаций текста.

Эффект = id → {имя, раздел, параметры, ff(p, W, H, L, tag) → список фильтров}.
ff получает метку входа «{i}» и выхода «{o}» через подстановку — так эффект может
делать split/blend внутри себя. Время внутри эффекта: t — время потока, T0 — начало куска
(для слоя-эффекта на таймлайне) — выражения используют (t-T0) как «местное» время.
Каталог без функций отдаётся интерфейсу (/api/state → fx).
"""

FPS = 30


def _k(p, key="k", d=0.7):
    try:
        return max(0.0, min(2.0, float(p.get(key, d))))
    except (TypeError, ValueError):
        return d


def _simple(chain):
    """Эффект из одной цепочки фильтров."""
    return lambda p, W, H, L, T0: ["[{i}]" + chain(p, W, H, L, T0) + "[{o}]"]


# ---------------------------------------------------------------- цвет
def c_kino(p, W, H, L, T0):
    k = _k(p)
    return (f"colorbalance=rs={-.06 * k:.3f}:gs={-.02 * k:.3f}:bs={.09 * k:.3f}:rh={.11 * k:.3f}:gh={.02 * k:.3f}:bh={-.09 * k:.3f},"
            f"eq=contrast={1 + .12 * k:.3f}:saturation={1 + .12 * k:.3f}")


def c_vivid(p, W, H, L, T0):
    k = _k(p)
    return f"vibrance=intensity={.6 * k:.3f},eq=contrast={1 + .08 * k:.3f}:saturation={1 + .2 * k:.3f}"


def c_night(p, W, H, L, T0):
    k = _k(p)
    return f"colorbalance=rs={-.06 * k:.3f}:bs={.16 * k:.3f}:bm={.08 * k:.3f},eq=brightness={-.07 * k:.3f}:saturation={1 - .35 * k:.3f}"


def c_bw(p, W, H, L, T0):
    k = _k(p)
    return f"hue=s=0,eq=contrast={1 + .3 * k:.3f}"


def c_pastel(p, W, H, L, T0):
    k = _k(p)
    return f"eq=saturation={1 - .3 * k:.3f}:brightness={.05 * k:.3f}:contrast={1 - .12 * k:.3f}"


def c_cyber(p, W, H, L, T0):
    k = _k(p)
    return (f"colorbalance=rs={.12 * k:.3f}:gs={-.09 * k:.3f}:bs={.2 * k:.3f}:rh={.1 * k:.3f}:bh={.15 * k:.3f},"
            f"eq=saturation={1 + .45 * k:.3f}:contrast={1 + .1 * k:.3f}")


def c_golden(p, W, H, L, T0):
    k = _k(p)
    return f"colorbalance=rs={.1 * k:.3f}:gs={.03 * k:.3f}:bs={-.13 * k:.3f}:rh={.06 * k:.3f},eq=saturation={1 + .15 * k:.3f}:gamma={1 + .05 * k:.3f}"


def c_cold(p, W, H, L, T0):
    k = _k(p)
    return f"colorbalance=rs={-.1 * k:.3f}:bs={.15 * k:.3f}:bh={.05 * k:.3f},eq=saturation={1 - .05 * k:.3f}"


def c_matrix(p, W, H, L, T0):
    k = _k(p)
    return f"colorbalance=rs={-.15 * k:.3f}:gs={.15 * k:.3f}:bs={-.15 * k:.3f}:gm={.08 * k:.3f},eq=contrast={1 + .15 * k:.3f}"


def c_sepia(p, W, H, L, T0):
    return "colorchannelmixer=.393:.769:.189:0:.349:.686:.168:0:.272:.534:.131"


def c_duotone(p, W, H, L, T0):
    k = _k(p)
    return f"hue=s=0,colorbalance=rs={.3 * k:.3f}:gs={-.25 * k:.3f}:bs={.35 * k:.3f}:rh={.1 * k:.3f}:bh={.15 * k:.3f}"


def c_thermal(p, W, H, L, T0):
    return "format=yuv420p,pseudocolor=preset=turbo"


def c_negative(p, W, H, L, T0):
    return "negate"


def c_posterize(p, W, H, L, T0):
    k = _k(p)
    step = int(24 + 40 * k)
    return f"format=rgb24,lutrgb=r='floor(val/{step})*{step}':g='floor(val/{step})*{step}':b='floor(val/{step})*{step}'"


def c_exposure(p, W, H, L, T0):
    k = float(p.get("k", 0.5))
    return f"eq=brightness={.12 * k:.3f}:gamma={1 + .25 * k:.3f}"


# ---------------------------------------------------------------- свет
def l_glow(p, W, H, L, T0):
    k = _k(p)
    return ["[{i}]format=gbrp,split[ga{n}][gb{n}]",
            f"[gb{{n}}]scale={W // 4}:{H // 4},gblur=sigma=7,scale={W}:{H}[gc{{n}}]",
            f"[ga{{n}}][gc{{n}}]blend=all_mode=screen:all_opacity={min(1, .55 * k):.3f},format=yuv420p[{{o}}]"]


def l_soft(p, W, H, L, T0):
    k = _k(p)
    return ["[{i}]format=gbrp,split[sa{n}][sb{n}]",
            f"[sb{{n}}]scale={W // 4}:{H // 4},gblur=sigma=5,scale={W}:{H}[sc{{n}}]",
            f"[sa{{n}}][sc{{n}}]blend=all_mode=softlight:all_opacity={min(1, .7 * k):.3f},format=yuv420p[{{o}}]"]


LEAK = {"тёплый": ("0xff6a00", "0xff2a7a"), "розовый": ("0xff3cac", "0x784ba0"), "синий": ("0x2b86c5", "0x00d4ff"),
        "фиолетовый": ("0x8a2be2", "0xff00cc"), "золотой": ("0xffd200", "0xff7b00")}


def l_leak(p, W, H, L, T0):
    k = _k(p)
    c0, c1 = LEAK.get(p.get("цвет", "тёплый"), LEAK["тёплый"])
    return [f"gradients=s={W // 8}x{H // 8}:c0={c0}:c1={c1}:c2=0x000000:c3=0x000000:nb_colors=4:type=radial:speed=0.012:seed=7:d={L + 0.2:.3f}:r={FPS},"
            f"scale={W}:{H},format=gbrp,setpts=PTS-STARTPTS+{T0:.3f}/TB[lk{{n}}]",
            "[{i}]format=gbrp[lb{n}]",
            f"[lb{{n}}][lk{{n}}]blend=all_mode=screen:all_opacity={min(1, .65 * k):.3f}:shortest=1,format=yuv420p[{{o}}]"]


def l_flare(p, W, H, L, T0):
    k = _k(p)
    return [f"gradients=s={W // 8}x{H // 8}:c0=0xfff2c0:c1=0x000000:nb_colors=2:type=radial:x0={W // 32}:y0={H // 40}:x1={W // 10}:y1={H // 8}:"
            f"speed=0.006:d={L + 0.2:.3f}:r={FPS},scale={W}:{H},format=gbrp,setpts=PTS-STARTPTS+{T0:.3f}/TB[fl{{n}}]",
            "[{i}]format=gbrp[fb{n}]",
            f"[fb{{n}}][fl{{n}}]blend=all_mode=screen:all_opacity={min(1, .6 * k):.3f}:shortest=1,format=yuv420p[{{o}}]"]


def l_strobe(p, W, H, L, T0):
    k = _k(p)
    return f"eq=brightness='{.28 * k:.3f}*gt(sin((t-{T0:.3f})*{12 + 14 * k:.2f}),0.7)':eval=frame"


def l_vignette(p, W, H, L, T0):
    k = _k(p)
    return f"vignette=angle={0.25 + 0.5 * k:.3f}"


def l_neon(p, W, H, L, T0):
    k = _k(p)
    return ["[{i}]format=gbrp,split[na{n}][nb{n}]",
            f"[nb{{n}}]edgedetect=low=0.08:high=0.25,format=gbrp,lutrgb=r='val*0.8':g='val*0.2':b='val',scale={W // 2}:{H // 2},gblur=sigma=1.5,scale={W}:{H}[nc{{n}}]",
            f"[na{{n}}][nc{{n}}]blend=all_mode=screen:all_opacity={min(1, .9 * k):.3f},format=yuv420p[{{o}}]"]


def l_pulse_light(p, W, H, L, T0):
    k = _k(p)
    return f"eq=brightness='{.1 * k:.3f}*sin((t-{T0:.3f})*4)':saturation='1+{.2 * k:.3f}*sin((t-{T0:.3f})*4)':eval=frame"


# ---------------------------------------------------------------- 3D и камера
def d_card(p, W, H, L, T0):
    """3D-карточка: кадр уменьшен и плавно поворачивается, сзади — размытая копия."""
    k = _k(p)
    A = 0.13 * k; sp = 1.1
    sn = f"sin((on/{FPS})*{sp})"
    x0 = f"W*{A * .5:.4f}*abs({sn})"; x1 = f"W-W*{A * .5:.4f}*abs({sn})"
    dl = f"H*{A:.4f}*max(0,{sn})"; dr = f"H*{A:.4f}*max(0,-{sn})"
    return ["[{i}]split[ca{n}][cb{n}]",
            f"[ca{{n}}]scale={W // 8}:{H // 8},gblur=sigma=3,scale={W}:{H},eq=brightness=-0.18:saturation=1.2[cg{{n}}]",
            f"[cb{{n}}]scale={int(W * .84) // 2 * 2}:{int(H * .84) // 2 * 2},format=rgba,pad={W}:{H}:(ow-iw)/2:(oh-ih)/2:color=black@0,"
            f"perspective=x0='{x0}':y0='{dl}':x1='{x1}':y1='{dr}':x2='{x0}':y2='H-{dl}':x3='{x1}':y3='H-{dr}':sense=destination:eval=frame[cf{{n}}]",
            "[cg{n}][cf{n}]overlay=0:0:format=auto,format=yuv420p[{o}]"]


def d_fisheye(p, W, H, L, T0):
    k = _k(p)
    return f"lenscorrection=k1={-.32 * k:.3f}:k2={.06 * k:.3f},scale={int(W * (1 + .25 * k)) // 2 * 2}:-2,crop={W}:{H}"


def d_kenburns(p, W, H, L, T0):
    k = _k(p)
    z = 0.18 * k
    tt = f"(t-{T0:.3f})"
    return (f"scale=w='trunc({W}*(1+{z:.3f}*{tt}/{max(L, .1):.3f})/2)*2':h=-2:eval=frame,"
            f"crop={W}:{H}:'(iw-{W})*clip({tt}/{max(L, .1):.3f},0,1)':'(ih-{H})/2'")


def d_handheld(p, W, H, L, T0):
    k = _k(p)
    a = 14 * k
    tt = f"(t-{T0:.3f})"
    return (f"scale={int(W * 1.08) // 2 * 2}:-2,crop={W}:{H}:'(iw-{W})/2+{a:.1f}*sin({tt}*1.7)*sin({tt}*0.9)':"
            f"'(ih-{H})/2+{a * .8:.1f}*sin({tt}*1.3+1)*sin({tt}*0.7)'")


def d_quake(p, W, H, L, T0):
    k = _k(p)
    a = 26 * k
    tt = f"(t-{T0:.3f})"
    return (f"scale={int(W * 1.1) // 2 * 2}:-2,crop={W}:{H}:'(iw-{W})/2+{a:.1f}*sin({tt}*47)':'(ih-{H})/2+{a * .8:.1f}*sin({tt}*39)'")


def d_dolly(p, W, H, L, T0):
    k = _k(p)
    tt = f"(t-{T0:.3f})"
    return (f"scale=w='trunc({W}*(1+{.35 * k:.3f}*pow(clip({tt}/{max(L, .1):.3f},0,1),1.5))/2)*2':h=-2:eval=frame,"
            f"crop={W}:{H}:'(iw-{W})/2':'(ih-{H})/2'")


def d_spin(p, W, H, L, T0):
    k = _k(p)
    return (f"scale={int(W * 1.18) // 2 * 2}:-2,rotate=a='{.06 * k:.3f}*sin((t-{T0:.3f})*2)':c=black,crop={W}:{H}")


def d_pulse(p, W, H, L, T0):
    k = _k(p)
    bpm = max(40.0, min(200.0, float(p.get("bpm", 120))))
    tt = f"(t-{T0:.3f})"
    return (f"scale=w='trunc({W}*(1+{.07 * k:.3f}*pow(abs(cos({tt}*PI*{bpm / 60:.4f})),6))/2)*2':h=-2:eval=frame,"
            f"crop={W}:{H}:'(iw-{W})/2':'(ih-{H})/2'")


def d_mirror(p, W, H, L, T0):
    return ["[{i}]crop=iw/2:ih:0:0,split[ma{n}][mb{n}]", "[mb{n}]hflip[mc{n}]", "[ma{n}][mc{n}]hstack,scale=" + f"{W}:{H}" + "[{o}]"]


def d_kaleido(p, W, H, L, T0):
    return ["[{i}]crop=iw/2:ih/2:0:0,split=4[q1{n}][q2{n}][q3{n}][q4{n}]", "[q2{n}]hflip[r2{n}]", "[q3{n}]vflip[r3{n}]", "[q4{n}]hflip,vflip[r4{n}]",
            "[q1{n}][r2{n}]hstack[t{n}]", "[r3{n}][r4{n}]hstack[b{n}]", "[t{n}][b{n}]vstack,scale=" + f"{W}:{H}" + "[{o}]"]


def d_split3(p, W, H, L, T0):
    """Три копии кадра столбиком (тренд)."""
    h3 = H // 3 // 2 * 2
    return ["[{i}]scale=" + f"{W}:-2,crop={W}:{h3}" + ",split=3[s1{n}][s2{n}][s3{n}]",
            "[s1{n}][s2{n}][s3{n}]vstack=inputs=3,scale=" + f"{W}:{H}" + "[{o}]"]


# ---------------------------------------------------------------- стиль
def s_vhs(p, W, H, L, T0):
    k = _k(p)
    return (f"eq=saturation={1 + .4 * k:.2f}:contrast=1.1,rgbashift=rh={int(2 + 4 * k)}:bh=-{int(2 + 4 * k)},noise=alls={int(6 + 12 * k)}:allf=t,"
            f"gblur=sigma=0.8,drawgrid=w=iw:h=4:t=1:c=black@{.12 + .15 * k:.2f}")


def s_glitch(p, W, H, L, T0):
    k = _k(p)
    tt = f"(t-{T0:.3f})"
    on = f"lt(mod({tt}*7,1),{.18 + .2 * k:.2f})"
    return (f"rgbashift=rh={int(8 + 16 * k)}:bh=-{int(8 + 16 * k)}:gv={int(2 + 6 * k)}:enable='{on}',"
            f"noise=alls={int(20 + 40 * k)}:allf=t:enable='{on}',"
            f"crop=iw:ih:'{int(20 * k)}*sin({tt}*93)*{on}':0,scale={W}:{H}")


def s_chroma(p, W, H, L, T0):
    k = _k(p)
    s = max(1, int(round(8 * k)))
    return f"rgbashift=rh={s}:bh=-{s}:rv={s // 2}:bv=-{s // 2}"


def s_grain(p, W, H, L, T0):
    k = _k(p)
    return f"noise=alls={int(6 + 24 * k)}:allf=t+u"


def s_pixel(p, W, H, L, T0):
    k = _k(p)
    f = int(6 + 24 * k)
    return f"scale=iw/{f}:-2:flags=neighbor,scale={W}:{H}:flags=neighbor"


def s_blur(p, W, H, L, T0):
    k = _k(p)
    return f"gblur=sigma={2 + 22 * k:.1f}"


def s_sharp(p, W, H, L, T0):
    k = _k(p)
    return f"unsharp=5:5:{.6 + 1.4 * k:.2f}"


def s_comic(p, W, H, L, T0):
    k = _k(p)
    return ["[{i}]split[ka{n}][kb{n}]",
            "[kb{n}]edgedetect=mode=colormix:high=0.15:low=0.05[kc{n}]",
            f"[ka{{n}}][kc{{n}}]blend=all_mode=normal:all_opacity={min(1, .8 * k):.2f},eq=saturation=1.4:contrast=1.15[{{o}}]"]


def s_oldfilm(p, W, H, L, T0):
    k = _k(p)
    return ("colorchannelmixer=.393:.769:.189:0:.349:.686:.168:0:.272:.534:.131,"
            f"noise=alls={int(10 + 15 * k)}:allf=t+u,vignette=angle=0.6,"
            f"eq=brightness='0.03*sin((t-{T0:.3f})*31)+0.02*sin((t-{T0:.3f})*13)':eval=frame")


def s_nightvision(p, W, H, L, T0):
    return "hue=s=0,colorchannelmixer=rr=0.15:gg=1.1:bb=0.15,eq=brightness=0.04:contrast=1.2,noise=alls=18:allf=t,vignette=angle=0.7"


def s_letterbox(p, W, H, L, T0):
    k = _k(p)
    b = int(H * (.06 + .08 * k))
    return f"drawbox=x=0:y=0:w=iw:h={b}:color=black:t=fill,drawbox=x=0:y=ih-{b}:w=iw:h={b}:color=black:t=fill"


def s_scan(p, W, H, L, T0):
    k = _k(p)
    return f"drawgrid=w=iw:h=3:t=1:c=black@{.15 + .3 * k:.2f}"


# ---------------------------------------------------------------- движение
def m_trail(p, W, H, L, T0):
    k = _k(p)
    return f"lagfun=decay={min(.97, .82 + .12 * k):.3f}"


def m_mblur(p, W, H, L, T0):
    k = _k(p)
    return f"tmix=frames={3 + int(round(4 * k))}"


def m_slowshutter(p, W, H, L, T0):
    return "tmix=frames=8:weights='1 1 1 1 1 1 1 4'"


EFFECTS = {
    # id: (имя, раздел, функция, «сложный» (несколько фильтров со split), параметры)
    "kino": ("Кино (бирюза-оранж)", "Цвет", c_kino, False, {"k": 0.7}),
    "vivid": ("Сочный", "Цвет", c_vivid, False, {"k": 0.7}),
    "golden": ("Золотой час", "Цвет", c_golden, False, {"k": 0.7}),
    "cold": ("Холодный", "Цвет", c_cold, False, {"k": 0.7}),
    "night": ("Ночь", "Цвет", c_night, False, {"k": 0.7}),
    "pastel": ("Пастель", "Цвет", c_pastel, False, {"k": 0.7}),
    "cyber": ("Киберпанк", "Цвет", c_cyber, False, {"k": 0.7}),
    "matrix": ("Матрица", "Цвет", c_matrix, False, {"k": 0.7}),
    "bw": ("Ч/Б кино", "Цвет", c_bw, False, {"k": 0.7}),
    "sepia": ("Сепия", "Цвет", c_sepia, False, {}),
    "duotone": ("Дуотон", "Цвет", c_duotone, False, {"k": 0.7}),
    "thermal": ("Тепловизор", "Цвет", c_thermal, False, {}),
    "negative": ("Негатив", "Цвет", c_negative, False, {}),
    "posterize": ("Постер", "Цвет", c_posterize, False, {"k": 0.6}),
    "exposure": ("Экспозиция", "Цвет", c_exposure, False, {"k": 0.5}),
    "glow": ("Свечение", "Свет", l_glow, True, {"k": 0.7}),
    "soft": ("Мягкий свет", "Свет", l_soft, True, {"k": 0.7}),
    "leak": ("Световая утечка", "Свет", l_leak, True, {"k": 0.7, "цвет": "тёплый"}),
    "flare": ("Блик", "Свет", l_flare, True, {"k": 0.7}),
    "neon": ("Неоновые контуры", "Свет", l_neon, True, {"k": 0.8}),
    "vignette": ("Виньетка", "Свет", l_vignette, False, {"k": 0.6}),
    "strobe": ("Стробоскоп", "Свет", l_strobe, False, {"k": 0.6}),
    "pulselight": ("Пульс света", "Свет", l_pulse_light, False, {"k": 0.6}),
    "card3d": ("3D-карточка", "3D и камера", d_card, True, {"k": 0.7}),
    "fisheye": ("Рыбий глаз", "3D и камера", d_fisheye, False, {"k": 0.7}),
    "kenburns": ("Наезд с панорамой", "3D и камера", d_kenburns, False, {"k": 0.7}),
    "dolly": ("Долли-наезд", "3D и камера", d_dolly, False, {"k": 0.7}),
    "handheld": ("Ручная камера", "3D и камера", d_handheld, False, {"k": 0.6}),
    "quake": ("Землетрясение", "3D и камера", d_quake, False, {"k": 0.7}),
    "spin": ("Покачивание", "3D и камера", d_spin, False, {"k": 0.7}),
    "pulse": ("Пульс (в такт)", "3D и камера", d_pulse, False, {"k": 0.7, "bpm": 120}),
    "mirror": ("Зеркало", "3D и камера", d_mirror, True, {}),
    "kaleido": ("Калейдоскоп", "3D и камера", d_kaleido, True, {}),
    "split3": ("Тройной кадр", "3D и камера", d_split3, True, {}),
    "vhs": ("VHS", "Стиль", s_vhs, False, {"k": 0.7}),
    "glitch": ("Глитч", "Стиль", s_glitch, False, {"k": 0.7}),
    "chroma": ("Хроматическая аберрация", "Стиль", s_chroma, False, {"k": 0.6}),
    "grain": ("Зерно плёнки", "Стиль", s_grain, False, {"k": 0.5}),
    "oldfilm": ("Старое кино", "Стиль", s_oldfilm, False, {"k": 0.6}),
    "nightvision": ("Ночное видение", "Стиль", s_nightvision, False, {}),
    "comic": ("Комикс", "Стиль", s_comic, True, {"k": 0.7}),
    "pixel": ("Пиксели", "Стиль", s_pixel, False, {"k": 0.5}),
    "blur": ("Размытие", "Стиль", s_blur, False, {"k": 0.4}),
    "sharp": ("Резкость", "Стиль", s_sharp, False, {"k": 0.5}),
    "letterbox": ("Кинорамка", "Стиль", s_letterbox, False, {"k": 0.5}),
    "scan": ("Строки ТВ", "Стиль", s_scan, False, {"k": 0.5}),
    "trail": ("Шлейф", "Движение", m_trail, False, {"k": 0.6}),
    "mblur": ("Размытие движения", "Движение", m_mblur, False, {"k": 0.5}),
    "slowshutter": ("Длинная выдержка", "Движение", m_slowshutter, False, {}),
}


def catalog():
    return [{"id": k, "name": v[0], "cat": v[1], "p": v[4]} for k, v in EFFECTS.items()]


_seq = [0]


def apply(fc, label, fxlist, W, H, L, T0=0.0):
    """Добавляет в граф fc цепочку эффектов к метке label, возвращает новую метку."""
    for f in fxlist or []:
        spec = EFFECTS.get(f.get("id"))
        if not spec or f.get("off"):
            continue
        _seq[0] += 1
        n = f"x{_seq[0]}"
        out = f"fx{n}"
        fn, complex_ = spec[2], spec[3]
        p = dict(spec[4], **{k: v for k, v in f.items() if k not in ("id", "off")})
        if complex_:
            for s in fn(p, W, H, L, T0):
                fc.append(s.replace("{i}", label).replace("{o}", out).replace("{n}", n))
        else:
            fc.append(f"[{label}]{fn(p, W, H, L, T0)},scale={W}:{H},setsar=1[{out}]")
        label = out
    return label


# ---------------------------------------------------------------- переходы
# «наплыв» — xfade: кадры двух кусков смешиваются (нужен запас видео за краем куска)
XFADE = {
    "растворение": "fade", "через чёрный": "fadeblack", "через белый": "fadewhite", "серый наплыв": "fadegrays",
    "шторка ←": "wipeleft", "шторка →": "wiperight", "шторка ↑": "wipeup", "шторка ↓": "wipedown",
    "сдвиг ←": "slideleft", "сдвиг →": "slideright", "сдвиг ↑": "slideup", "сдвиг ↓": "slidedown",
    "плавно ←": "smoothleft", "плавно ↑": "smoothup", "наезд ←": "coverleft", "наезд ↑": "coverup",
    "круг": "circleopen", "круг внутрь": "circleclose", "радар": "radial", "пиксели": "pixelize",
    "размытие": "hblur", "растворение точками": "dissolve", "сжатие": "squeezeh", "сжатие ↕": "squeezev",
    "диагональ": "diagtl", "жалюзи": "hlslice", "ветер": "hrwind", "двери": "vertopen", "зум внутрь": "zoomin",
    "дистанция": "distance",
}
# «удар» — эффект поверх стыка без нахлёста
PUNCH = ["вспышка", "затемнение", "зум", "глитч", "свайп", "вращение", "тряска", "засвет", "переворот 3D", "пиксели удар"]
TRANS = ["нет"] + PUNCH + list(XFADE.keys())


def punch(fc, cur, k, B, ty, W, H, d=0.3):
    """Удар-переход на стыке B. Возвращает новую метку."""
    a, b = B - d / 2, B + d / 2
    win = f"between(t,{a:.3f},{b:.3f})"
    bump = f"max(0,1-abs(t-{B:.3f})/{d / 2:.3f})"
    out = f"pt{k}"
    if ty == "глитч":
        fc.append(f"[{cur}]rgbashift=rh=16:bh=-16:gv=6:enable='{win}',noise=alls=45:allf=t:enable='{win}'[{out}]")
    elif ty == "свайп":
        fc.append(f"[{cur}]gblur=sigma=30:sigmaV=1:enable='{win}'[{out}]")
    elif ty == "вращение":
        fc.append(f"[{cur}]rotate=a='if({win},6.2832*(t-{a:.3f})/{d:.3f},0)':c=black:enable='{win}'[{out}]")
    elif ty == "тряска":
        fc.append(f"[{cur}]scale={int(W * 1.1) // 2 * 2}:-2,crop={W}:{H}:'(iw-{W})/2+40*{bump}*sin(t*60)':'(ih-{H})/2+30*{bump}*sin(t*47)'[{out}]")
    elif ty == "засвет":
        fc.append(f"[{cur}]eq=brightness='0.55*{bump}':saturation='1+0.6*{bump}':eval=frame,colorbalance=rh=0.15:gh=0.05:bh=-0.1:enable='{win}'[{out}]")
    elif ty == "переворот 3D":
        tb = f"max(0,1-abs(on/{FPS}-{B:.3f})/{d / 2:.3f})"
        fc.append(f"[{cur}]perspective=x0='W/2*{tb}':y0='H*0.08*{tb}':x1='W-W/2*{tb}':y1=0:"
                  f"x2='W/2*{tb}':y2='H-H*0.08*{tb}':x3='W-W/2*{tb}':y3=H:sense=destination:eval=frame:enable='{win}'[{out}]")
    elif ty == "пиксели удар":
        fc.append(f"[{cur}]split[pa{k}][pb{k}]")
        fc.append(f"[pb{k}]trim=start={max(0, a):.3f}:end={b:.3f},scale=iw/24:-2:flags=neighbor,scale={W}:{H}:flags=neighbor[pc{k}]")
        fc.append(f"[pa{k}][pc{k}]overlay=0:0:enable='{win}':eof_action=pass[{out}]")
    else:
        return cur
    return out


# ---------------------------------------------------------------- анимации текста
TEXT_IN = ["нет", "появление", "выпрыгивание", "наплыв", "печать", "по словам", "выезд слева", "выезд справа", "выезд снизу",
           "выезд сверху", "прыжок", "увеличение", "размытие", "переворот 3D", "качание 3D", "глитч", "дрожь", "волна"]
TEXT_OUT = ["нет", "исчезание", "уменьшение", "уезд вверх", "уезд вниз", "размытие", "переворот 3D"]
