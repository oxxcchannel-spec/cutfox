# -*- coding: utf-8 -*-
"""Фоновые задачи. Тяжёлые (сборка, распознавание) идут по одной, лёгкие (скачивание вставок) — сразу.

Любую задачу можно отменить: флаг проверяется при каждом сообщении/прогрессе, а запущенные
задачей программы (ffmpeg, yt-dlp) сразу завершаются.
"""
import os, subprocess, threading, time, traceback, uuid

JOBS = {}
HEAVY = threading.Lock()
HEAVY_KINDS = {"сборка", "субтитры", "моменты", "авто", "подготовка", "новый монтаж", "автонарезка", "камера"}
_local = threading.local()


class Cancelled(BaseException):
    pass


def current():
    return getattr(_local, "job", None)


def check():
    """Бросает Cancelled, если текущую задачу отменили."""
    j = current()
    if j is not None and j["cancel"]:
        raise Cancelled()


def in_job(fn, job=None):
    """Обёртка для потоков внутри задачи: их процессы тоже отменяются вместе с задачей."""
    job = job or current()

    def run(*a, **kw):
        _local.job = job
        return fn(*a, **kw)
    return run


def track(p):
    j = current()
    if j is not None:
        j["_procs"].append(p)
        if j["cancel"]:
            _kill(p)


def untrack(p):
    j = current()
    if j is not None and p in j["_procs"]:
        j["_procs"].remove(p)


def _kill(p):
    try:
        if p.poll() is None:
            if os.name == "nt":
                subprocess.run(["taskkill", "/T", "/F", "/PID", str(p.pid)], capture_output=True, creationflags=0x08000000)
            else:
                p.kill()
    except Exception:
        pass


def new_job(kind, ref, fn):
    jid = uuid.uuid4().hex[:8]
    job = {"id": jid, "kind": kind, "clip": ref, "state": "ждёт", "progress": 0.0, "log": [], "result": None,
           "error": None, "t": time.time(), "cancel": False, "_procs": []}
    JOBS[jid] = job

    def line(s):
        if s:
            job["log"].append(str(s))
            del job["log"][:-200]
        if job["cancel"]:
            raise Cancelled()

    def prog(p):
        job["progress"] = max(0.0, min(1.0, float(p)))
        if job["cancel"]:
            raise Cancelled()

    def work():
        _local.job = job
        lock = HEAVY if kind in HEAVY_KINDS else None
        if lock:
            # ждём очереди, но отмена срабатывает и в очереди
            while not lock.acquire(timeout=0.3):
                if job["cancel"]:
                    job["state"] = "отменено"; return
        try:
            if job["cancel"]:
                raise Cancelled()
            job["state"] = "идёт"
            job["result"] = fn(line, prog)
            job["state"] = "готово"; job["progress"] = 1.0
        except Cancelled:
            job["state"] = "отменено"
        except Exception as e:
            if job["cancel"]:
                job["state"] = "отменено"
            else:
                traceback.print_exc()
                job["state"] = "ошибка"; job["error"] = str(e)
        finally:
            for p in list(job["_procs"]):
                _kill(p)
            job["_procs"].clear()
            if lock:
                lock.release()
    threading.Thread(target=work, daemon=True).start()
    return public(job)


def cancel(jid):
    job = JOBS.get(jid)
    if not job or job["state"] not in ("ждёт", "идёт"):
        return False
    job["cancel"] = True
    if job["state"] == "ждёт":
        job["state"] = "отменено"
    for p in list(job["_procs"]):
        _kill(p)
    return True


def clear():
    for jid in [k for k, j in JOBS.items() if j["state"] not in ("ждёт", "идёт")]:
        del JOBS[jid]


def public(job):
    return {k: v for k, v in job.items() if k not in ("cancel", "_procs")}


def recent(sec=3600):
    now = time.time()
    return [public(j) for j in JOBS.values() if now - j["t"] < sec]
