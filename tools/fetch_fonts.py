"""Скачивает шрифты для субтитров из google/fonts (OFL), оставляет только с кириллицей+латиницей,
вариативные превращает в статичные нужной жирности. Запуск: python tools/fetch_fonts.py"""
import io, os, sys, urllib.request
from fontTools.ttLib import TTFont

OUT = os.path.join(os.path.dirname(__file__), "..", "assets", "fonts")
RAW = "https://raw.githubusercontent.com/google/fonts/main/"
# (папка, файл, имя семейства в Cutfox, жирность для вариативных)
FONTS = [
    ("ofl/montserrat", "Montserrat[wght].ttf", "Montserrat Black", 900),
    ("ofl/unbounded", "Unbounded[wght].ttf", "Unbounded Black", 900),
    ("ofl/rubik", "Rubik[wght].ttf", "Rubik Black", 900),
    ("ofl/exo2", "Exo2[wght].ttf", "Exo 2 Black", 900),
    ("ofl/nunito", "Nunito[wght].ttf", "Nunito Black", 1000),
    ("ofl/oswald", "Oswald[wght].ttf", "Oswald Bold", 700),
    ("ofl/robotocondensed", "RobotoCondensed[wght].ttf", "Roboto Condensed Black", 900),
    ("ofl/comfortaa", "Comfortaa[wght].ttf", "Comfortaa Bold", 700),
    ("ofl/caveat", "Caveat[wght].ttf", "Caveat Bold", 700),
    ("ofl/tektur", "Tektur[wdth,wght].ttf", "Tektur Black", 900),
    ("ofl/russoone", "RussoOne-Regular.ttf", "Russo One", None),
    ("ofl/delagothicone", "DelaGothicOne-Regular.ttf", "Dela Gothic One", None),
    ("ofl/daysone", "DaysOne-Regular.ttf", "Days One", None),
    ("ofl/firasansextracondensed", "FiraSansExtraCondensed-Black.ttf", "Fira Sans Extra Condensed Black", None),
    ("ofl/ubuntu" if False else "ufl/ubuntu", "Ubuntu-Bold.ttf", "Ubuntu Bold", None),
    ("ofl/lobster", "Lobster-Regular.ttf", "Lobster", None),
    ("ofl/pacifico", "Pacifico-Regular.ttf", "Pacifico", None),
    ("ofl/amaticsc", "AmaticSC-Bold.ttf", "Amatic SC Bold", None),
    ("ofl/marckscript", "MarckScript-Regular.ttf", "Marck Script", None),
    ("ofl/badscript", "BadScript-Regular.ttf", "Bad Script", None),
    ("ofl/yesevaone", "YesevaOne-Regular.ttf", "Yeseva One", None),
    ("ofl/kellyslab", "KellySlab-Regular.ttf", "Kelly Slab", None),
    ("ofl/ruslandisplay", "RuslanDisplay-Regular.ttf", "Ruslan Display", None),
    ("ofl/stalinistone", "StalinistOne-Regular.ttf", "Stalinist One", None),
    ("ofl/rubikwetpaint", "RubikWetPaint-Regular.ttf", "Rubik Wet Paint", None),
    ("ofl/rubikglitch", "RubikGlitch-Regular.ttf", "Rubik Glitch", None),
    ("ofl/rubikbubbles", "RubikBubbles-Regular.ttf", "Rubik Bubbles", None),
    ("ofl/rubikburned", "RubikBurned-Regular.ttf", "Rubik Burned", None),
    ("ofl/rubikdirt", "RubikDirt-Regular.ttf", "Rubik Dirt", None),
    ("ofl/rubikmicrobe", "RubikMicrobe-Regular.ttf", "Rubik Microbe", None),
    ("ofl/rubikmoonrocks", "RubikMoonrocks-Regular.ttf", "Rubik Moonrocks", None),
    ("ofl/rubikbeastly", "RubikBeastly-Regular.ttf", "Rubik Beastly", None),
    ("ofl/rubikvinyl", "RubikVinyl-Regular.ttf", "Rubik Vinyl", None),
    ("ofl/rubikgemstones", "RubikGemstones-Regular.ttf", "Rubik Gemstones", None),
    ("ofl/rubikspraypaint", "RubikSprayPaint-Regular.ttf", "Rubik Spray Paint", None),
    ("ofl/rubikpuddles", "RubikPuddles-Regular.ttf", "Rubik Puddles", None),
]


def get(url):
    with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "cutfox"}), timeout=60) as r:
        return r.read()


def rename(f, family):
    n = f["name"]
    ps = family.replace(" ", "") + "-Regular"
    for rec in list(n.names):
        if rec.nameID in (16, 17, 21, 22, 25):
            n.removeNames(nameID=rec.nameID)
    for pid, eid, lid in ((3, 1, 0x409), (1, 0, 0)):
        n.setName(family, 1, pid, eid, lid); n.setName("Regular", 2, pid, eid, lid)
        n.setName(family, 4, pid, eid, lid); n.setName(ps, 6, pid, eid, lid)
    if "OS/2" in f:
        f["OS/2"].fsSelection = (f["OS/2"].fsSelection & ~0b1100001) | 0b1000000  # Regular
    if "head" in f:
        f["head"].macStyle = 0


def main():
    os.makedirs(OUT, exist_ok=True)
    ok = []
    for folder, fn, family, wght in FONTS:
        try:
            data = get(RAW + folder + "/" + urllib.request.quote(fn))
        except Exception as e:
            print("нет", fn, e); continue
        f = TTFont(io.BytesIO(data))
        cmap = f.getBestCmap()
        need = "АБВГДЕЁЖЗИЙКЛМНОПРСТУФХЦЧШЩЪЫЬЭЮЯабвгдеёжзийклмнопрстуфхцчшщъыьэюяABCXYZabcxyz0123456789!?.,-"
        if not all(ord(c) in cmap for c in need):
            print("без кириллицы", fn); continue
        if "fvar" in f:
            from fontTools.varLib import instancer
            axes = {a.axisTag: a for a in f["fvar"].axes}
            loc = {}
            if "wght" in axes:
                loc["wght"] = max(axes["wght"].minValue, min(axes["wght"].maxValue, wght or 400))
            for t, a in axes.items():
                if t != "wght":
                    loc[t] = a.defaultValue
            f = instancer.instantiateVariableFont(f, loc)
        # только латиница, кириллица и знаки — иероглифы и прочее не нужны (в разы легче)
        from fontTools import subset
        opt = subset.Options(); opt.layout_features = ["*"]; opt.name_IDs = ["*"]; opt.name_languages = ["*"]
        opt.notdef_outline = True; opt.glyph_names = False; opt.hinting = False; opt.drop_tables += ["DSIG"]
        sub = subset.Subsetter(opt)
        sub.populate(unicodes=list(range(0x20, 0x250)) + list(range(0x400, 0x530)) + list(range(0x2000, 0x2070))
                     + list(range(0x20A0, 0x20C0)) + [0x2116, 0x2122, 0x2190, 0x2192, 0x2605, 0x2665, 0x2713])
        sub.subset(f)
        rename(f, family)
        dst = os.path.join(OUT, family.replace(" ", "") + ".ttf")
        f.save(dst)
        try:
            lic = get(RAW + folder + "/OFL.txt")
            open(os.path.join(OUT, "OFL-" + family.replace(" ", "") + ".txt"), "wb").write(lic)
        except Exception:
            pass
        ok.append((family, os.path.getsize(dst)))
        print("ok", family, os.path.getsize(dst) // 1024, "KB")
    print(len(ok), "шрифтов,", sum(s for _, s in ok) // 1024, "KB")


if __name__ == "__main__":
    main()
