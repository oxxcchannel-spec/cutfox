# -*- coding: utf-8 -*-
"""Cutfox — ядро: настройки, анализ исходников (громкость, речь), субтитры ASS, общие помощники."""
import json, os, re, shutil, subprocess, tempfile, wave, warnings
os.environ.setdefault("HF_HUB_DISABLE_SYMLINKS_WARNING", "1")
os.environ.setdefault("HF_HUB_DISABLE_IMPLICIT_TOKEN", "1")
warnings.filterwarnings("ignore")

from . import paths as P
ROOT = P.WORK
IN_DIR = P.MEDIA
OUT_DIR = P.EXPORTS
PROJ_DIR = os.path.join(P.CACHE, "sources")   # анализ исходников (громкость, слова)
PREV_DIR = P.PREVIEW
DONE_DIR = P.DONE
BIN = P.BIN
FFMPEG = P.FFMPEG
FFPROBE = P.FFPROBE
YTDLP = P.YTDLP
VIDEO_EXT = (".mp4", ".mkv", ".mov", ".webm", ".flv", ".ts")
NOWIN = dict({"creationflags": 0x08000000} if os.name == "nt" else {}, stdin=subprocess.DEVNULL)
UTF8_ENV = dict(os.environ, PYTHONIOENCODING="utf-8", PYTHONUTF8="1")

DEFAULTS = {
    "общее": {"язык": "ru", "канал": "", "платформа": "twitch", "папка": "", "первый_запуск": True, "проверять_обновления": True,
              "формат": "9:16", "профиль": "игры"},
    "раскладка": {"игра": {"x": 0.236, "y": 0.0, "w": 0.528, "h": 1.0},
                  "аватар": {"x": 0.793, "y": 0.546, "w": 0.207, "h": 0.454},
                  "высота_игры": 1150, "высота_аватара": 730, "размытие_фона": 24, "затемнение_фона": 0.18,
                  "полоска": True, "цвет_полоски": "#8A2BE2", "по_умолчанию": "разделить",
                  "кружок_размер": 430, "кружок_где": "слева сверху", "кружок_обводка": 8, "искать_камеру": True},
    "распознавание": {"модель": "small", "точность": "быстро", "язык": "ru", "подсказка": ""},
    "тишина": {"вырезать": True, "режим": "авто", "порог_дб": -40, "пауза_длиннее_сек": 0.6, "запас_до_сек": 0.12, "запас_после_сек": 0.2},
    "зумы": {"включить": True, "сила": 0.18, "плавный_наезд": 0.06, "чувствительность": 1.6,
             "не_чаще_раз_в_сек": 3.0, "тряска_макс": 2, "сила_тряски": 14},
    "субтитры": {"включить": True, "стиль": "классика", "шрифт": "Montserrat ExtraBold", "размер": 92, "цвет": "#FFFFFF", "цвет_слова": "#FFD43B", "обводка": 6,
                 "капсом": True, "убрать_знаки": True, "слов_в_строке": 3, "букв_в_строке": 16,
                 "сдвиг_от_шва": 0, "анимация": True},
    "звук": {"выровнять_громкость": True, "музыка_тише_под_голос": True},
    "подпись": {"шаблон": "{фраза}\n\n{хештеги}"},
    "видео": {"пресет": "veryfast", "качество_crf": 20, "кодер": "авто", "скорость": "быстро", "декодер": "авто", "прокси": True},
    "клавиши": {},
    "оформление": {"водяной_знак": False, "ник": "", "значок": "res/assets/live_icon.png", "где": "слева сверху",
                   "размер_значка": 64, "размер_ника": 44, "прозрачность": 0.85, "прогресс": True, "прогресс_где": "снизу",
                   "цвет_прогресса": "#8A2BE2", "высота_прогресса": 10},
    "ключи": {"giphy": "", "tenor": "", "twitch_client_id": "", "twitch_secret": ""},
    "автонарезка": {"сколько": 6, "длина": 35, "собирать": False, "чат": True, "громкость": True, "слова": False, "клипы": False, "метки": True},
    "моменты": {"слова": "ахах, хаха, ого, вау, капец, блин, жесть, нифига, ору"},
    "вставки": {"громкость_звука": 1.0, "громкость_музыки": 0.12, "длина_картинки": 1.8, "размер_картинки": 600},
}


def log(*a):
    print(*a, flush=True)


def deep_merge(base, over):
    out = json.loads(json.dumps(base))
    for k, v in (over or {}).items():
        if isinstance(v, dict) and isinstance(out.get(k), dict):
            out[k] = deep_merge(out[k], v)
        else:
            out[k] = v
    return out


def load_settings():
    p = P.SETTINGS
    try:
        with open(p, encoding="utf-8-sig") as f:
            S = deep_merge(DEFAULTS, json.load(f))
        O = S["оформление"]
        if str(O.get("значок", "")).startswith("fonts/"):
            O["значок"] = "res/assets/live_icon.png"
        return S
    except (FileNotFoundError, ValueError):
        return json.loads(json.dumps(DEFAULTS))


def save_settings(s):
    os.makedirs(P.DATA, exist_ok=True)
    with open(P.SETTINGS, "w", encoding="utf-8") as f:
        json.dump(s, f, ensure_ascii=False, indent=2)


TEXT_FILES = {"хештеги.txt": "hashtags.txt", "словарь.txt": "dictionary.txt", "ссылки.txt": "links.txt"}


def copy_fonts(dst):
    """Шрифты для субтитров: встроенные (OFL) + сделанные у пользователя (например, из Minecraft)."""
    os.makedirs(dst, exist_ok=True)
    for d in (P.FONTS, P.USER_FONTS):
        if os.path.isdir(d):
            for f in os.listdir(d):
                if f.lower().endswith((".ttf", ".otf")):
                    shutil.copy(os.path.join(d, f), dst)


def read_lines(name):
    p = P.text_file(TEXT_FILES.get(name, name))
    if not os.path.exists(p):
        return []
    with open(p, encoding="utf-8-sig") as f:
        return [l.strip() for l in f if l.strip() and not l.strip().startswith("# ") and l.strip() != "#"]


_FC = None


def fc_script():
    """Как передать граф фильтров из файла: ffmpeg 7+ — «-/filter_complex», старые — «-filter_complex_script»."""
    global _FC
    if _FC is None:
        try:
            r = subprocess.run([FFMPEG, "-hide_banner", "-h", "long"], capture_output=True, text=True,
                               encoding="utf-8", errors="replace", timeout=20, **NOWIN)
            _FC = "-filter_complex_script" if "filter_complex_script" in r.stdout else "-/filter_complex"
        except Exception:
            _FC = "-/filter_complex"
    return _FC


def run(cmd, check=False, capture_output=False, timeout=None, input=None, **kw):
    """Как subprocess.run, но процесс привязан к текущей задаче — её можно отменить."""
    from . import jobs as J
    if capture_output:
        kw.setdefault("stdout", subprocess.PIPE); kw.setdefault("stderr", subprocess.PIPE)
    nowin = dict(NOWIN)
    if input is not None:
        nowin["stdin"] = subprocess.PIPE
    p = subprocess.Popen(cmd, **nowin, **kw)
    J.track(p)
    try:
        out, err = p.communicate(input, timeout=timeout)
    except subprocess.TimeoutExpired:
        p.kill(); p.communicate()
        raise
    finally:
        J.untrack(p)
    J.check()
    r = subprocess.CompletedProcess(cmd, p.returncode, out, err)
    if check and p.returncode:
        raise subprocess.CalledProcessError(p.returncode, cmd, out, err)
    return r


def popen(cmd, **kw):
    """Popen, привязанный к текущей задаче."""
    from . import jobs as J
    p = subprocess.Popen(cmd, **NOWIN, **kw)
    J.track(p)
    return p


# ---------------------------------------------------------------- ссылки
def download_link(url, on_line=None):
    os.makedirs(IN_DIR, exist_ok=True)
    loc = ["--ffmpeg-location", BIN] if os.path.isdir(BIN) else []
    out_tpl = os.path.join(IN_DIR, "%(title).60s [%(id)s].%(ext)s")
    cmd = YTDLP + ["--no-playlist", "--newline", "--print", "after_move:filepath"] + loc + [
        "-f", "best[ext=mp4]/best", "-o", out_tpl, url]
    before = set(os.listdir(IN_DIR))
    p = popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, encoding="utf-8", errors="replace",
              env=UTF8_ENV)
    path = None
    for line in p.stdout:
        line = line.rstrip()
        if line and os.path.isabs(line) and os.path.exists(line):
            path = line
        if on_line:
            on_line(line)
    p.wait()
    if p.returncode != 0:
        raise RuntimeError("не получилось скачать клип по ссылке")
    if not path:
        new = [f for f in os.listdir(IN_DIR) if f not in before and f.lower().endswith(VIDEO_EXT)]
        if new:
            path = os.path.join(IN_DIR, max(new, key=lambda f: os.path.getmtime(os.path.join(IN_DIR, f))))
    return path


def stream_info(url):
    cmd = YTDLP + ["-J", "--no-playlist", url]
    r = run(cmd, capture_output=True, text=True, encoding="utf-8", errors="replace", env=UTF8_ENV)
    if r.returncode != 0:
        raise RuntimeError((r.stderr or "").strip().splitlines()[-1] if r.stderr.strip() else "не открылась ссылка")
    return json.loads(r.stdout)


def hms(t):
    t = max(0.0, float(t))
    return f"{int(t // 3600):02d}:{int(t % 3600 // 60):02d}:{t % 60:06.3f}"


def download_section(url, a, b, title, on_line=None, height=1080):
    os.makedirs(IN_DIR, exist_ok=True)
    loc = ["--ffmpeg-location", BIN] if os.path.isdir(BIN) else []
    safe = re.sub(r'[\\/:*?"<>|]+', " ", title).strip()[:50] or "стрим"
    tag = f"{int(a // 3600)}h{int(a % 3600 // 60):02d}m{int(a % 60):02d}s"
    out = os.path.join(IN_DIR, f"{safe} {tag}.%(ext)s")
    cmd = YTDLP + ["--no-playlist", "--newline", "--print", "after_move:filepath"] + loc + [
        "-f", f"best[height<={height}]/best", "--download-sections", f"*{hms(a)}-{hms(b)}", "--force-keyframes-at-cuts",
        "--merge-output-format", "mp4", "-o", out, url]
    before = set(os.listdir(IN_DIR))
    p = popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, encoding="utf-8", errors="replace",
              env=UTF8_ENV)
    path = None
    for line in p.stdout:
        line = line.rstrip()
        if line and os.path.isabs(line) and os.path.exists(line):
            path = line
        if on_line and line:
            on_line(line)
    p.wait()
    if p.returncode != 0:
        raise RuntimeError("не получилось вырезать кусок стрима")
    if not path:
        new = [f for f in os.listdir(IN_DIR) if f not in before and f.lower().endswith(VIDEO_EXT)]
        if new:
            path = os.path.join(IN_DIR, max(new, key=lambda f: os.path.getmtime(os.path.join(IN_DIR, f))))
    return path


def download_links_file():
    links = read_lines("ссылки.txt")
    left = []
    for url in links:
        log("⬇  Скачиваю:", url)
        try:
            download_link(url, lambda l: None)
        except Exception as e:
            log("   ", e)
            left.append(url)
    with open(P.text_file("links.txt"), "w", encoding="utf-8") as f:
        f.write("# Вставляй сюда ссылки на клипы Twitch, по одной в строке.\n" + "".join(u + "\n" for u in left))


# ---------------------------------------------------------------- медиа
def probe(path):
    out = run([FFPROBE, "-v", "error", "-show_entries", "stream=codec_type,width,height,r_frame_rate:format=duration",
               "-of", "json", path], capture_output=True, text=True, encoding="utf-8").stdout
    d = json.loads(out)
    v = next(s for s in d["streams"] if s["codec_type"] == "video")
    has_audio = any(s["codec_type"] == "audio" for s in d["streams"])
    n, m = v["r_frame_rate"].split("/")
    fps = float(n) / float(m) if float(m) else 30.0
    return {"w": v["width"], "h": v["height"], "fps": fps, "dur": float(d["format"]["duration"]), "audio": has_audio}


def frame_jpeg(src, t):
    r = run([FFMPEG, "-v", "error", "-ss", f"{max(0, t):.2f}", "-i", src, "-frames:v", "1", "-q:v", "3",
             "-f", "image2pipe", "-vcodec", "mjpeg", "-"], capture_output=True)
    return r.stdout


def wav_rms(path, hop=0.05):
    """Громкость (RMS) кусками по hop секунд. numpy — в сотни раз быстрее цикла по сэмплам."""
    import numpy as np
    with wave.open(path) as w:
        sr = w.getframerate()
        data = np.frombuffer(w.readframes(w.getnframes()), dtype=np.int16).astype(np.float32) / 32768.0
    step = max(1, int(sr * hop))
    n = len(data) // step
    out = []
    if n:
        out = np.sqrt((data[:n * step].reshape(n, step) ** 2).mean(axis=1)).tolist()
    if len(data) > n * step:
        tail = data[n * step:]
        out.append(float(np.sqrt((tail ** 2).mean())))
    return out, hop


# ---------------------------------------------------------------- речь
_model = None
_model_name = None
import threading as _th
_model_lock = _th.Lock()


def get_model(S, on_line=log):
    """Модель держится в памяти, повторно не грузится."""
    global _model, _model_name
    name = S["распознавание"]["модель"]
    with _model_lock:
        if _model is None or _model_name != name:
            from faster_whisper import WhisperModel
            on_line(f"Загружаю модель распознавания ({name})…")
            _model = WhisperModel(name, device="cpu", compute_type="int8", download_root=P.MODELS,
                                  cpu_threads=max(2, min(12, (os.cpu_count() or 4) - 2)))
            _model_name = name
            try:  # пакетный режим: куски речи распознаются пачкой — заметно быстрее на длинных отрезках
                from faster_whisper import BatchedInferencePipeline
                _model._batched = BatchedInferencePipeline(model=_model)
            except Exception:
                _model._batched = None
    return _model


def transcribe_array(audio, S, on_line=log, on_seg=None):
    """audio — numpy float32 16 кГц. Возвращает слова с таймкодами от начала куска."""
    model = get_model(S, on_line)
    names = [l for l in read_lines("словарь.txt") if "=" not in l]
    prompt = (S["распознавание"]["подсказка"] + " " + ", ".join(names)).strip()
    fast = S["распознавание"].get("точность", "быстро") == "быстро"
    kw = dict(language=S["распознавание"]["язык"] or None, word_timestamps=True, initial_prompt=prompt or None,
              beam_size=1 if fast else 5, temperature=0.0 if fast else [0.0, 0.2, 0.4], condition_on_previous_text=False)

    def collect(segs):
        out = []
        for s in segs:
            for w in s.words or []:
                t = w.word.strip()
                if t:
                    out.append({"w": t, "s": round(float(w.start), 3), "e": round(float(w.end), 3), "p": round(float(w.probability), 3)})
            if on_seg:
                on_seg(float(s.end))
        return out
    bat = getattr(model, "_batched", None)
    if bat is not None and len(audio) > 16000 * 25:
        try:
            segs, info = bat.transcribe(audio, batch_size=8, vad_filter=True, best_of=1, **kw)
            words = collect(segs)
            words.sort(key=lambda w: w["s"])
            return words
        except Exception as ex:
            log("пакетный режим не сработал, распознаю обычным:", ex)
    segs, info = model.transcribe(audio, vad_filter=True, vad_parameters={"min_silence_duration_ms": 300},
                                  best_of=1 if fast else 5, **kw)
    words = collect(segs)
    return words


def add_loudness(words, pr):
    rms, hop = pr.get("rms") or [], pr.get("hop", 0.05)
    if not words or not rms:
        return
    def loud(w):
        a = int(w["s"] / hop); b = max(a + 1, int(w["e"] / hop))
        return max(rms[a:b] or [0])
    vals = sorted(loud(w) for w in words)
    med = vals[len(vals) // 2] or 1e-4
    for w in words:
        w["l"] = round(loud(w) / med, 2)


def transcribe(wav, S, on_line=log):
    model = get_model(S, on_line)
    names = [l for l in read_lines("словарь.txt") if "=" not in l]
    prompt = (S["распознавание"]["подсказка"] + " " + ", ".join(names)).strip()
    import numpy as np
    with wave.open(wav) as wf:
        audio = np.frombuffer(wf.readframes(wf.getnframes()), dtype=np.int16).astype(np.float32) / 32768.0
    segs, info = model.transcribe(audio, language=S["распознавание"]["язык"] or None, word_timestamps=True,
                                   vad_filter=True, vad_parameters={"min_silence_duration_ms": 300},
                                   initial_prompt=prompt, beam_size=5, condition_on_previous_text=False)
    words = []
    for s in segs:
        for w in s.words or []:
            t = w.word.strip()
            if t:
                words.append({"w": t, "s": round(float(w.start), 3), "e": round(float(w.end), 3), "p": round(float(w.probability), 3)})
        on_line(f"  {s.end:.1f} с: {s.text.strip()}")
    return words


def apply_dictionary(words):
    repl = []
    for l in read_lines("словарь.txt"):
        if "=" in l:
            a, b = l.split("=", 1)
            if a.strip():
                repl.append((a.strip(), b.strip()))
    for a, b in repl:
        aw = a.lower().split()
        i = 0
        while i <= len(words) - len(aw):
            seg = [re.sub(r"[^\w-]", "", x["w"].lower()) for x in words[i:i + len(aw)]]
            if seg == aw:
                tail = re.sub(r"^[\w-]+", "", words[i + len(aw) - 1]["w"])
                words[i:i + len(aw)] = [dict(words[i], w=b + tail, e=words[i + len(aw) - 1]["e"], p=1.0)]
            i += 1
    return words


def project_path(src):
    return os.path.join(PROJ_DIR, os.path.splitext(os.path.basename(src))[0] + ".json")


def load_project(src):
    p = project_path(src)
    if os.path.exists(p):
        with open(p, encoding="utf-8") as f:
            return json.load(f)
    return None


def save_project(src, pr):
    os.makedirs(PROJ_DIR, exist_ok=True)
    with open(project_path(src), "w", encoding="utf-8") as f:
        json.dump(pr, f, ensure_ascii=False, indent=1)


def analyze(src, S=None, on_line=log, recognize=True):
    S = S or load_settings()
    info = probe(src)
    words, rms, hop = [], [], 0.05
    pr = {"src": os.path.basename(src), "info": info, "words": [], "trim": [0, round(info["dur"], 3)],
          "caption": None, "mtime": os.path.getmtime(src), "rms": [], "hop": hop, "recognized": False}
    old = load_project(src)
    if old and abs(old.get("mtime", 0) - pr["mtime"]) < 1:
        pr["trim"] = old.get("trim") or pr["trim"]
        if not recognize:
            words = old.get("words") or []
            pr["caption"] = old.get("caption")
    if info["audio"]:
        tmp = tempfile.mkdtemp(prefix="aurora_")
        try:
            wav = os.path.join(tmp, "a.wav")
            run([FFMPEG, "-v", "error", "-y", "-i", src, "-vn", "-ac", "1", "-ar", "16000", "-c:a", "pcm_s16le", wav], check=True)
            rms, hop = wav_rms(wav)
            pr["rms"] = [round(x, 4) for x in rms]
            save_project(src, pr)  # громкость есть — тишину уже можно резать
            if recognize:
                on_line("Распознаю речь…")
                words = apply_dictionary(transcribe(wav, S, on_line))
        finally:
            shutil.rmtree(tmp, ignore_errors=True)
        if words:
            def loud(w):
                a = int(w["s"] / hop); b = max(a + 1, int(w["e"] / hop))
                return max(rms[a:b] or [0])
            vals = sorted(loud(w) for w in words)
            med = vals[len(vals) // 2] or 1e-4
            for w in words:
                w["l"] = round(loud(w) / med, 2)
    pr["words"] = words
    pr["recognized"] = bool(recognize and info["audio"]) or bool(words)
    save_project(src, pr)
    on_line(f"Готово: {len(words)} слов" if recognize else "Громкость посчитана")
    return pr


# ---------------------------------------------------------------- паузы
def loud_regions(pr, S):
    """Куски, где громкость выше порога (дБ) — «звук», остальное тишина."""
    rms, hop = pr.get("rms") or [], pr.get("hop", 0.05)
    thr = 10 ** (float(S["тишина"]["порог_дб"]) / 20)
    out, start = [], None
    for i, v in enumerate(rms + [0]):
        if v >= thr and start is None:
            start = i
        elif v < thr and start is not None:
            out.append({"s": start * hop, "e": i * hop}); start = None
    return out


def cut_source(pr, S):
    mode = S["тишина"]["режим"]
    if mode == "речь" or (mode == "авто" and pr.get("words")):
        return pr.get("words") or []
    return loud_regions(pr, S)


def keep_spans(pr, trim, S):
    a0, b0 = trim
    ws = [w for w in cut_source(pr, S) if w["e"] > a0 and w["s"] < b0]
    T = S["тишина"]
    if not T["вырезать"] or not ws:
        return [(a0, b0)]
    gap_max, pre, post = float(T["пауза_длиннее_сек"]), float(T["запас_до_сек"]), float(T["запас_после_сек"])
    spans = []
    s0 = max(a0, ws[0]["s"] - pre); e0 = ws[0]["e"]
    for w in ws[1:]:
        if w["s"] - e0 > gap_max:
            spans.append((s0, min(b0, e0 + post)))
            s0 = max(a0, w["s"] - pre)
        e0 = max(e0, w["e"])
    spans.append((s0, min(b0, e0 + post)))
    out = []
    for a, b in spans:
        if out and a <= out[-1][1] + 0.05:
            out[-1] = (out[-1][0], max(out[-1][1], b))
        else:
            out.append((a, b))
    out = [(a, b) for a, b in out if b - a > 0.15]
    return out or [(a0, b0)]


def remap(t, spans):
    acc = 0.0
    for a, b in spans:
        if t < a:
            return acc
        if t <= b:
            return acc + (t - a)
        acc += b - a
    return acc


# ---------------------------------------------------------------- зумы



# ---------------------------------------------------------------- субтитры
def clean_word(w, S):
    w = w.strip()
    if S["субтитры"]["убрать_знаки"]:
        w = re.sub(r"[.,;:«»\"]+", "", w)
    if S["субтитры"]["капсом"]:
        w = w.upper()
    return w


def chunks(ws, S):
    maxc, maxw = int(S["субтитры"]["букв_в_строке"]), int(S["субтитры"]["слов_в_строке"])
    out, cur = [], []
    for w in ws:
        n = sum(len(x["t"]) + 1 for x in cur) + len(w["t"])
        if cur and (len(cur) >= maxw or n > maxc or w["s"] - cur[-1]["e"] > 0.45 or w.get("br")):
            out.append(cur); cur = []
        cur.append(w)
        if re.search(r"[.!?…]$", w["raw"]):
            out.append(cur); cur = []
    if cur:
        out.append(cur)
    return out


def ass_time(t):
    t = max(0.0, t)
    return f"{int(t // 3600)}:{int(t % 3600 // 60):02d}:{t % 60:05.2f}"


def ass_color(hexrgb):
    h = hexrgb.lstrip("#")
    return f"&H00{h[4:6]}{h[2:4]}{h[0:2]}".upper()


def build_ass(words, spans, path, S, extra_events=None, W=1080, H=1920, y=None, style=None):
    T = dict(S["субтитры"], **(style or {}))
    if y is None:
        y = int(S["раскладка"]["высота_игры"]) + int(T["сдвиг_от_шва"])
    cx = W // 2
    lo, hi = spans[0][0], spans[-1][1]
    ws = []
    for w in words:
        if w["e"] <= lo or w["s"] >= hi:
            continue
        t = clean_word(w["w"], S)
        if t:
            ws.append({"t": t, "raw": w["w"], "s": remap(w["s"], spans), "e": remap(w["e"], spans), "br": w.get("br"), "l": w.get("l", 0)})
    size = int(T["размер"]); white = ass_color(T["цвет"]); hl = ass_color(T["цвет_слова"])
    head = f"""[Script Info]
ScriptType: v4.00+
PlayResX: {W}
PlayResY: {H}
WrapStyle: 2
ScaledBorderAndShadow: yes

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Sub,{T.get('шрифт') or 'Montserrat ExtraBold'},{size},{white},{white},&H00000000,&H64000000,0,0,0,0,100,100,2,0,1,{int(T['обводка'])},{max(4, size // 9)},5,40,40,0,1
Style: Box,{T.get('шрифт') or 'Montserrat ExtraBold'},{size},{white},{white},&H30000000,&H30000000,0,0,0,0,100,100,2,0,3,10,0,5,40,40,0,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
"""
    lines = []
    style = T.get("стиль") or "классика"
    if T["включить"] and style == "по слову":
        big = int(size * 1.45); sens = float(S["зумы"]["чувствительность"])
        for i, w in enumerate(ws):
            a = w["s"]; nxt = ws[i + 1]["s"] if i + 1 < len(ws) else w["e"] + 0.5
            b = min(max(w["e"] + 0.25, a + 0.18), nxt)
            if b - a < 0.03:
                continue
            col = hl if (w.get("l", 0) > sens or w["raw"].endswith("!") or len(w["t"]) >= 7) else white
            pop = r"\fscx60\fscy60\t(0,80,\fscx112\fscy112)\t(80,140,\fscx100\fscy100)" if T["анимация"] else ""
            lines.append(f"Dialogue: 0,{ass_time(a)},{ass_time(b)},Sub,,0,0,0,,{{\\pos({cx},{y})\\fs{big}\\c{col}&{pop}}}{w['t']}")
    elif T["включить"]:
        cs = chunks(ws, S)
        for ci, c in enumerate(cs):
            start = c[0]["s"]
            nxt = cs[ci + 1][0]["s"] if ci + 1 < len(cs) else c[-1]["e"] + 0.6
            end = min(c[-1]["e"] + 0.5, nxt)
            pop0 = r"{\fscx70\fscy70\t(0,90,\fscx108\fscy108)\t(90,160,\fscx100\fscy100)}" if T["анимация"] else ""
            if style == "караоке":
                # заливка слова по мере произношения: \kf (сначала белое, потом цвет слова)
                parts, t = [], start
                for wi, w in enumerate(c):
                    gap = w["s"] - t
                    if gap > 0.01:
                        parts.append(f"{{\\k{int(round(gap * 100))}}}")
                    wend = c[wi + 1]["s"] if wi + 1 < len(c) else max(w["e"], w["s"] + 0.1)
                    d = max(0.05, wend - w["s"])
                    parts.append(f"{{\\kf{int(round(d * 100))}}}{w['t']}" + (" " if wi + 1 < len(c) else ""))
                    t = w["s"] + d
                lines.append(f"Dialogue: 0,{ass_time(start)},{ass_time(end)},Sub,,0,0,0,,{{\\pos({cx},{y})\\1c{hl}&\\2c{white}&}}{pop0}{''.join(parts)}")
                continue
            for wi, w in enumerate(c):
                a = start if wi == 0 else w["s"]
                b = c[wi + 1]["s"] if wi + 1 < len(c) else end
                if b - a < 0.02:
                    continue
                txt = " ".join((r"{\c" + hl + "&}" + x["t"] + r"{\c" + white + "&}") if j == wi else x["t"] for j, x in enumerate(c))
                pop = pop0 if wi == 0 else ""
                lines.append(f"Dialogue: 0,{ass_time(a)},{ass_time(b)},Sub,,0,0,0,,{{\\pos({cx},{y})}}{pop}{txt}")
    for ev in extra_events or []:
        a, b, st, txt = ev[:4]
        layer = ev[4] if len(ev) > 4 else 1
        lines.append(f"Dialogue: {layer},{ass_time(a)},{ass_time(b)},{st},,0,0,0,,{txt}")
    with open(path, "w", encoding="utf-8") as f:
        f.write(head + "\n".join(lines) + "\n")


# ---------------------------------------------------------------- подпись
def make_caption(pr, S):
    text = " ".join(w["w"] for w in pr["words"]).strip()
    first = re.split(r"(?<=[.!?…])\s+", text)[0].strip() if text else ""
    if len(first) > 90:
        first = first[:87].rsplit(" ", 1)[0] + "…"
    if first:
        first = first[0].upper() + first[1:]
    tags = " ".join(read_lines("хештеги.txt"))
    name = os.path.splitext(pr["src"])[0]
    return S["подпись"]["шаблон"].replace("{фраза}", first or name).replace("{хештеги}", tags).strip() + "\n"


def ensure_project(src, S, on_line=log, recognize=True):
    pr = load_project(src)
    if not pr or abs(pr.get("mtime", 0) - os.path.getmtime(src)) > 1 or "rms" not in pr:
        pr = analyze(src, S, on_line, recognize=recognize)
    return pr

