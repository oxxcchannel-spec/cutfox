# -*- coding: utf-8 -*-
"""Перенос из старой «Aurora Clips» (папка «Видео\\Клипы»): клипы, монтажи, вставки, настройки, модель речи."""
import json, os, re, shutil

from . import paths as P
from . import core as C


def old_dir():
    cand = [os.path.join(os.path.dirname(P.WORK), "Клипы"), os.path.join(os.path.expanduser("~"), "Videos", "Клипы")]
    for d in cand:
        if os.path.isdir(os.path.join(d, "проекты")) or os.path.isdir(os.path.join(d, "входящие")):
            return d
    return None


def run(on_line=C.log):
    src = old_dir()
    if not src:
        raise RuntimeError("старая папка «Клипы» не найдена")
    P.ensure()
    n = {"клипов": 0, "монтажей": 0, "вставок": 0}
    for sub in ("входящие", os.path.join("входящие", "обработано")):
        d = os.path.join(src, sub)
        if os.path.isdir(d):
            for f in os.listdir(d):
                p = os.path.join(d, f)
                if os.path.isfile(p) and f.lower().endswith(C.VIDEO_EXT) and not os.path.exists(os.path.join(P.MEDIA, f)):
                    shutil.copy2(p, P.MEDIA); n["клипов"] += 1
    d = os.path.join(src, "вставки")
    if os.path.isdir(d):
        for f in os.listdir(d):
            if not os.path.exists(os.path.join(P.INSERTS, f)):
                shutil.copy2(os.path.join(d, f), P.INSERTS); n["вставок"] += 1
    d = os.path.join(src, "проекты")
    if os.path.isdir(d):
        os.makedirs(C.PROJ_DIR, exist_ok=True)
        for f in os.listdir(d):
            p = os.path.join(d, f)
            if f.endswith(".edit.json"):
                with open(p, encoding="utf-8") as fh:
                    e = json.load(fh)
                for ins in e.get("inserts") or []:
                    ins["file"] = re.sub(r"^вставки/", "work/Inserts/", ins.get("file", ""))
                with open(os.path.join(P.PROJECTS, f), "w", encoding="utf-8") as fh:
                    json.dump(e, fh, ensure_ascii=False, indent=1)
                n["монтажей"] += 1
            elif f.endswith(".json"):
                shutil.copy2(p, C.PROJ_DIR)
    sp = os.path.join(src, "настройки.json")
    if os.path.exists(sp) and not os.path.exists(P.SETTINGS):
        shutil.copy2(sp, P.SETTINGS)
    for a, b in (("хештеги.txt", "hashtags.txt"), ("словарь.txt", "dictionary.txt")):
        if os.path.exists(os.path.join(src, a)) and not os.path.exists(P.text_file(b)):
            shutil.copy2(os.path.join(src, a), P.text_file(b))
    md = os.path.join(src, "models")
    if os.path.isdir(md):
        for f in os.listdir(md):
            if not os.path.exists(os.path.join(P.MODELS, f)):
                on_line("Переношу модель речи…")
                try:
                    shutil.move(os.path.join(md, f), P.MODELS)
                except OSError:
                    shutil.copytree(os.path.join(md, f), os.path.join(P.MODELS, f))
    on_line(f"Перенесено: {n['клипов']} клипов, {n['монтажей']} монтажей, {n['вставок']} вставок")
    return n
