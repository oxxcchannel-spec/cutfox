# -*- coding: utf-8 -*-
"""Фоновые задачи. Тяжёлые (сборка, распознавание) идут по одной, лёгкие (скачивание вставок) — сразу."""
import threading, time, traceback, uuid

JOBS = {}
HEAVY = threading.Lock()
HEAVY_KINDS = {"сборка", "субтитры", "моменты", "авто", "подготовка", "новый монтаж", "автонарезка"}


def new_job(kind, ref, fn):
    jid = uuid.uuid4().hex[:8]
    job = {"id": jid, "kind": kind, "clip": ref, "state": "ждёт", "progress": 0.0, "log": [], "result": None,
           "error": None, "t": time.time(), "cancel": False}
    JOBS[jid] = job

    def line(s):
        if s:
            job["log"].append(str(s))
            del job["log"][:-200]

    def prog(p):
        job["progress"] = max(0.0, min(1.0, float(p)))

    def work():
        lock = HEAVY if kind in HEAVY_KINDS else None
        if lock:
            lock.acquire()
        try:
            job["state"] = "идёт"
            job["result"] = fn(line, prog)
            job["state"] = "готово"; job["progress"] = 1.0
        except Exception as e:
            traceback.print_exc()
            job["state"] = "ошибка"; job["error"] = str(e)
        finally:
            if lock:
                lock.release()
    threading.Thread(target=work, daemon=True).start()
    return public(job)


def public(job):
    return {k: v for k, v in job.items() if k != "cancel"}


def recent(sec=3600):
    now = time.time()
    return [public(j) for j in JOBS.values() if now - j["t"] < sec]
