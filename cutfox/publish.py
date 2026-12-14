# -*- coding: utf-8 -*-
"""Публикация «в одну кнопку»: подпись в буфер, файл выделен в Проводнике, открыта страница загрузки."""
import os, subprocess, webbrowser

TARGETS = {
    "tiktok": "https://www.tiktok.com/tiktokstudio/upload?from=webapp",
    "youtube": "https://www.youtube.com/upload",
    "reels": "https://www.instagram.com/",
}


def clipboard(text):
    if os.name == "nt":
        subprocess.run(["clip"], input=b"\xff\xfe" + text.encode("utf-16le"), check=False)


def reveal(path):
    if os.name == "nt":
        subprocess.Popen(["explorer", "/select,", os.path.normpath(path)])


def open_folder(path):
    os.makedirs(path, exist_ok=True)
    if os.name == "nt":
        os.startfile(path)


def youtube_title(caption, fallback):
    first = caption.strip().split("\n")[0].strip()
    if not first or first.startswith("#"):
        first = fallback
    return (first[:90] + " #shorts").strip()


def publish(target, video, caption, name):
    text = youtube_title(caption, name) if target == "youtube" else caption
    clipboard(text)
    reveal(video)
    webbrowser.open(TARGETS[target])
    return text
