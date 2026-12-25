"""Автонарезка: весь стрим или длинное видео → несколько готовых шортсов одной кнопкой."""
import hashlib
import os

from concurrent.futures import ThreadPoolExecutor

from . import core as C, edit as E, jobs as J, moments as M, paths as P


def _local_wav(path, on_line):
    os.makedirs(P.STREAM_CACHE, exist_ok=True)
    key = hashlib.md5(f"{path}|{os.path.getsize(path)}|{os.path.getmtime(path)}".encode()).hexdigest()[:12]
    wav = os.path.join(P.STREAM_CACHE, f"local_{key}.wav")
    if not os.path.exists(wav):
        on_line("Готовлю звук видео…")
        C.run([C.FFMPEG, "-v", "error", "-y", "-i", path, "-vn", "-ac", "1", "-ar", "16000", "-c:a", "pcm_s16le", wav], check=True)
    return wav


def find_camera(src, S, on_line):
    """Ищет камеру на кадре и, если нашлась, запоминает рамку в настройках."""
    from . import camfind
    pr = E.src_project(src, S, on_line)
    r = camfind.detect(E.src_path(src), pr["info"]["dur"], on_line)
    if r and r["score"] >= 0.6:
        S2 = C.load_settings()
        S2["раскладка"]["аватар"] = r["rect"]
        C.save_settings(S2)
        return r
    return None


def run(opts, on_line=C.log, on_progress=None):
    prog = on_progress or (lambda p: None)
    S = C.load_settings()
    A = S.get("автонарезка", {})
    count = max(1, min(15, int(opts.get("count") or A.get("сколько", 6))))
    length = max(10.0, min(90.0, float(opts.get("length") or A.get("длина", 35))))
    do_render = bool(opts.get("render", A.get("собирать")))
    url, src = (opts.get("url") or "").strip(), opts.get("src")
    mo_opts = {"chat": opts.get("chat", True), "loud": opts.get("loud", True), "words": opts.get("words", False),
               "clips": opts.get("clips", False), "marks": opts.get("marks", True), "keywords": [w.strip() for w in str(opts.get("keywords") or S["моменты"]["слова"]).split(",") if w.strip()],
               "channel": S["общее"].get("канал") or "", "max": count * 2, "gap": length + 5}
    if not (mo_opts["loud"] or mo_opts["words"] or mo_opts["chat"] or mo_opts["clips"] or mo_opts["marks"]):
        mo_opts["loud"] = True
    on_line("Ищу лучшие моменты…")
    if url:
        info = C.stream_info(url)
        title = (info.get("title") or "стрим").strip()
        dur = float(info.get("duration") or 0)
        mo = M.find(url, info, mo_opts, S, on_line, lambda p: prog(p * 0.25))
    elif src:
        path = E.src_path(src)
        pr = E.src_project(src, S, on_line)
        dur = float(pr["info"]["dur"])
        title = os.path.splitext(src)[0]
        mo_opts["chat"] = mo_opts["clips"] = False
        start, exact = M.record_start(path, dur)
        if mo_opts["marks"] and not exact and M.marks(start, dur):
            on_line("Время начала записи беру по дате файла — метки могут немного сдвинуться")
        if not (mo_opts["loud"] or mo_opts["words"] or mo_opts["marks"] and M.marks(start, dur)):
            mo_opts["loud"] = True
        mo = M.find(None, {"duration": dur, "id": "local", "timestamp": start}, mo_opts, S, on_line, lambda p: prog(p * 0.25), wav=_local_wav(path, on_line))
    else:
        raise RuntimeError("нужна ссылка на запись или видео из «Медиа»")
    prog(0.25)
    if not mo:
        raise RuntimeError("не нашлось ярких моментов — попробуй включить поиск по словам")
    picks = sorted(sorted(mo, key=lambda m: -m["score"])[:count], key=lambda m: m["t"])
    on_line(f"Делаю {len(picks)} шортсов…")
    made, videos = [], []

    def window(m):
        a = max(0.0, m["t"] - length * 0.62)
        b = a + length
        if dur:
            b = min(dur, b); a = max(0.0, min(a, b - length))
        return a, b
    # куски стрима качаются заранее, по 3 одновременно — пока один обрабатывается, следующие уже скачиваются
    pool, futs = None, {}
    if url:
        pool = ThreadPoolExecutor(max_workers=3)
        dl = J.in_job(lambda a, b: C.download_section(url, a, b, title, None, int(opts.get("height") or 1080)))
        for k, m in enumerate(picks):
            futs[k] = pool.submit(dl, *window(m))
    cam_done = not S["раскладка"].get("искать_камеру", True) or opts.get("camera") is False
    for k, m in enumerate(picks):
        base = 0.25 + 0.75 * k / len(picks)
        step = 0.75 / len(picks)
        sub = lambda p, b=base, s=step: prog(b + s * min(1.0, p))
        # пик — это обычно реакция; до неё нужна завязка
        a, b = window(m)
        name = f"{title[:40]} · {k + 1} ({int(m['t'] // 3600)}:{int(m['t'] % 3600 // 60):02d}:{int(m['t'] % 60):02d})"
        on_line(f"Шортс {k + 1}/{len(picks)}: {name}")
        if url:
            try:
                path = futs[k].result()
            except Exception as ex:
                on_line(f"Кусок не скачался: {ex}"); continue
            if not path:
                on_line("Кусок не скачался — пропускаю"); continue
            s_name = os.path.basename(path)
            E.src_project(s_name, S, on_line); E.thumbs(s_name)
            e = E.new_edit(s_name, name)
        else:
            s_name = src
            E.thumbs(s_name)
            e = E.new_edit(s_name, name)
            e["clips"][0]["in"] = round(a, 3); e["clips"][0]["out"] = round(b, 3)
        sub(0.2)
        if not cam_done:
            cam_done = True
            on_line("Ищу камеру на кадре…")
            if find_camera(s_name, S, on_line):
                S = C.load_settings()
        S = C.load_settings()
        if S["тишина"]["вырезать"]:
            keep = [dict(c) for c in e["clips"]]
            E.auto_silence(e, S)
            if E.duration(e) < min(8.0, length * 0.4):  # почти всё «тишина» — оставляем как было
                e["clips"] = keep
        E.save_edit(e)
        if S["субтитры"]["включить"]:
            E.recognize(e, S, on_line, lambda p: sub(0.2 + p * 0.4))
        if S["зумы"]["включить"]:
            E.auto_zooms(e, S)
        e["auto"] = {"t": m["t"], "why": m.get("why") or []}
        try:
            e["caption"] = E.caption(e, S)
        except Exception:
            pass
        E.save_edit(e)
        made.append(e["id"])
        if do_render:
            dst = E.out_video(e)
            E.render(e, dst, S, lambda p: sub(0.6 + p * 0.4), on_line)
            with open(dst[:-4] + ".txt", "w", encoding="utf-8") as f:
                f.write(e.get("caption") or "")
            videos.append(P.virt(dst))
        sub(1.0)
    if pool:
        pool.shutdown(wait=False, cancel_futures=True)
    prog(1.0)
    on_line(f"Готово: {len(made)} шортсов" + (" собрано" if do_render else " — проверь и собери"))
    return {"edits": made, "videos": videos}
