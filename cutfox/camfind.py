"""Автопоиск камеры/аватара на кадре стрима.

Идея: берём ~16 кадров из разных мест видео. Края игры всё время двигаются, а граница
окошка камеры стоит на месте — у неё «постоянный» край. Ищем прямоугольник, у которого
все стороны (кроме тех, что лежат на краю кадра) — постоянные края, а внутри что-то двигается.
"""
import subprocess

from . import core as C

W, H = 320, 180


def frames(path, dur, n=16):
    import numpy as np
    out = []
    for i in range(n):
        t = dur * (i + 0.5) / n
        r = subprocess.run([C.FFMPEG, "-v", "error", "-ss", f"{t:.2f}", "-i", path, "-frames:v", "1",
                            "-vf", f"scale={W}:{H}:flags=area,format=gray", "-f", "rawvideo", "-"],
                           capture_output=True, **C.NOWIN)
        if len(r.stdout) == W * H:
            out.append(np.frombuffer(r.stdout, dtype=np.uint8).reshape(H, W).astype(np.int16))
    return out


def _peaks(v, k, lo, hi, gap=4):
    idx = sorted(range(lo, hi), key=lambda i: -v[i])
    got = []
    for i in idx:
        if v[i] <= 0 or len(got) >= k:
            break
        if all(abs(i - j) >= gap for j in got):
            got.append(i)
    return got


def detect(path, dur, on_line=C.log):
    """→ {"x","y","w","h"} (доли кадра) и уверенность 0..1, или None."""
    import numpy as np
    fs = frames(path, max(1.0, dur))
    if len(fs) < 6:
        return None
    st = np.stack(fs)
    # разница через пиксель — граница двух независимых картинок почти всегда «рвётся»
    gx = np.zeros(st.shape, np.int16); gx[:, :, 1:-1] = np.abs(st[:, :, 2:] - st[:, :, :-2])
    gy = np.zeros(st.shape, np.int16); gy[:, 1:-1, :] = np.abs(st[:, 2:, :] - st[:, :-2, :])
    thr = 14
    # «постоянный» край — есть в большинстве кадров
    px = (gx > thr).mean(axis=0) >= 0.7
    py = (gy > thr).mean(axis=0) >= 0.7
    motion = st.std(axis=0)
    if motion.mean() < 2.0:
        on_line("Камера: видео почти не меняется — не могу найти камеру")
        return None
    colv, rowv = px.sum(axis=0), py.sum(axis=1)
    xs = sorted(set(_peaks(colv, 14, 2, W - 3)))
    ys = sorted(set(_peaks(rowv, 14, 2, H - 3)))
    # края кадра: стороны прямоугольника на них считаются «есть»
    xs_c = [0] + xs + [W]
    ys_c = [0] + ys + [H]

    def vcov(x, y0, y1):
        if x <= 0 or x >= W:
            return 1.0
        c = px[y0:y1, max(0, x - 2):min(W, x + 2)].any(axis=1)
        return float(c.mean()) if len(c) else 0.0

    def hcov(y, x0, x1):
        if y <= 0 or y >= H:
            return 1.0
        c = py[max(0, y - 2):min(H, y + 2), x0:x1].any(axis=0)
        return float(c.mean()) if len(c) else 0.0

    best, bs = None, 0.0
    mmed = float(np.median(motion))
    for i, x0 in enumerate(xs_c):
        for x1 in xs_c[i + 1:]:
            w = x1 - x0
            if w < W * 0.1 or w > W * 0.6:
                continue
            for j, y0 in enumerate(ys_c):
                for y1 in ys_c[j + 1:]:
                    h = y1 - y0
                    if h < H * 0.12 or h > H * 0.75:
                        continue
                    ar = (w * 16 / 9) / max(1, h)  # в реальных пропорциях
                    if ar < 0.4 or ar > 2.6:
                        continue
                    on_edge = (x0 == 0) + (x1 == W) + (y0 == 0) + (y1 == H)
                    if on_edge > 2:
                        continue
                    sides = [vcov(x0, y0, y1), vcov(x1, y0, y1), hcov(y0, x0, x1), hcov(y1, x0, x1)]
                    real = [s for s, e in zip(sides, [x0 == 0, x1 == W, y0 == 0, y1 == H]) if not e]
                    if min(real) < 0.55:
                        continue
                    inner = float(motion[y0 + 2:y1 - 2, x0 + 2:x1 - 2].mean()) if h > 6 and w > 6 else 0
                    if inner < 2.0:
                        continue
                    sc = (sum(real) + 0.8 * (4 - len(real))) / 4 + ((w * h) / (W * H)) ** 0.5
                    if sc > bs:
                        bs, best = sc, (x0, y0, w, h)
    if not best:
        on_line("Камера: не нашёл окошко камеры на кадре")
        return None
    x0, y0, w, h = best
    r = {"x": round(x0 / W, 3), "y": round(y0 / H, 3), "w": round(w / W, 3), "h": round(h / H, 3)}
    on_line(f"Камера найдена: {int(r['x'] * 100)}%,{int(r['y'] * 100)}% размер {int(r['w'] * 100)}×{int(r['h'] * 100)}%")
    return {"rect": r, "score": round(min(1.0, bs / 1.3), 2)}
