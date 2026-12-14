# -*- coding: utf-8 -*-
"""Шрифт Minecraft для субтитров — собирается у пользователя из его собственной игры.

Шрифт Minecraft принадлежит Mojang, поэтому Cutfox его не распространяет: он находит
установленную игру (.jar), берёт оттуда пиксельные буквы и делает из них TTF только на этом компьютере.
"""
import glob, io, json, os, zipfile

from . import paths as P

FAMILY = "Minecraft Pixel"
OUT = os.path.join(P.USER_FONTS, "MinecraftPixel-local.ttf")


def find_jars():
    roots = []
    if os.name == "nt":
        roots.append(os.path.join(os.environ.get("APPDATA", ""), ".minecraft"))
    roots.append(os.path.expanduser("~/.minecraft"))
    jars = []
    for r in roots:
        jars += glob.glob(os.path.join(r, "versions", "*", "*.jar"))
    return sorted(jars, key=lambda p: -os.path.getmtime(p))


def available():
    return os.path.exists(OUT)


def _providers(z, ident, seen=None):
    seen = seen or set()
    if ident in seen:
        return []
    seen.add(ident)
    ns, _, name = ident.partition(":") if ":" in ident else ("minecraft", "", ident)
    path = f"assets/{ns}/font/{name}.json"
    if path not in z.namelist():
        return []
    d = json.loads(z.read(path))
    out = []
    for p in d.get("providers", []):
        if p.get("type") == "reference":
            out += _providers(z, p["id"], seen)
        elif p.get("type") == "bitmap":
            out.append(p)
    return out


def build(jar=None):
    from PIL import Image
    from fontTools.fontBuilder import FontBuilder
    from fontTools.pens.ttGlyphPen import TTGlyphPen
    jars = [jar] if jar else find_jars()
    if not jars:
        raise RuntimeError("Minecraft не найден на этом компьютере")
    glyphs = {}
    with zipfile.ZipFile(jars[0]) as z:
        provs = _providers(z, "minecraft:default") or _providers(z, "minecraft:include/default")
        if not provs:
            raise RuntimeError("в игре не найден шрифт")
        for p in provs:
            f = p["file"]; ns, _, fp = f.partition(":") if ":" in f else ("minecraft", "", f)
            if "accented" in fp:
                continue
            path = f"assets/{ns}/textures/{fp}"
            if path not in z.namelist():
                continue
            img = Image.open(io.BytesIO(z.read(path))).convert("RGBA")
            rows = p["chars"]; cw = img.width // len(rows[0]); ch = img.height // len(rows)
            if ch != 8:
                continue
            for ry, row in enumerate(rows):
                for rx, c in enumerate(row):
                    if c in ("\u0000", " ") or c in glyphs or ord(c) > 0xFFFF:
                        continue
                    g = img.crop((rx * cw, ry * ch, rx * cw + cw, ry * ch + ch)); a = g.split()[3]
                    bb = a.getbbox()
                    if not bb:
                        continue
                    px = a.load()
                    glyphs[c] = ({(x, y) for y in range(8) for x in range(bb[2]) if px[x, y] > 128}, bb[2])
    if "и" in glyphs and "й" not in glyphs:
        p, w = glyphs["и"]; glyphs["й"] = (p | {(1, 0), (2, 0), (3, 0)}, w)
    if "И" in glyphs and "Й" not in glyphs:
        p, w = glyphs["И"]; glyphs["Й"] = (p | {(1, -1), (2, -1), (3, -1)}, w)
    U = 125
    def draw(pixels):
        pen = TTGlyphPen(None); rows = {}
        for x, y in pixels:
            rows.setdefault(y, []).append(x)
        for y, xs in rows.items():
            xs.sort(); s = prev = xs[0]
            for x in xs[1:] + [None]:
                if x is not None and x == prev + 1:
                    prev = x; continue
                x0, x1 = s * U, (prev + 1) * U; y1 = (7 - y) * U; y0 = (6 - y) * U
                pen.moveTo((x0, y0)); pen.lineTo((x0, y1)); pen.lineTo((x1, y1)); pen.lineTo((x1, y0)); pen.closePath()
                if x is not None:
                    s = prev = x
        return pen.glyph()
    order = [".notdef", "space"]; cmap = {32: "space"}
    G = {".notdef": TTGlyphPen(None).glyph(), "space": TTGlyphPen(None).glyph()}
    M = {".notdef": (500, 0), "space": (4 * U, 0)}
    for c, (px, w) in sorted(glyphs.items()):
        n = "u%04X" % ord(c); order.append(n); cmap[ord(c)] = n; G[n] = draw(px); M[n] = ((w + 1) * U, 0)
    fb = FontBuilder(1000, isTTF=True)
    fb.setupGlyphOrder(order); fb.setupCharacterMap(cmap); fb.setupGlyf(G); fb.setupHorizontalMetrics(M)
    fb.setupHorizontalHeader(ascent=1000, descent=-250)
    fb.setupNameTable({"familyName": FAMILY, "styleName": "Regular"})
    fb.setupOS2(sTypoAscender=1000, sTypoDescender=-250, usWinAscent=1000, usWinDescent=250); fb.setupPost()
    os.makedirs(P.USER_FONTS, exist_ok=True)
    fb.save(OUT)
    return {"file": P.virt(OUT), "glyphs": len(glyphs), "jar": os.path.basename(jars[0])}
