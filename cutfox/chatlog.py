# -*- coding: utf-8 -*-
"""Запись чата Twitch во время стрима — для поиска лучших моментов.

Подключается к чату анонимно (только чтение), пишет каждое сообщение со временем
в «чат/ГГГГ-ММ-ДД_ЧЧ-ММ.jsonl». Останавливается, когда появляется файл «чат/stop».
Запуск: Cutfox.exe --chatlog <канал>
"""
import json, os, random, socket, sys, time

from . import paths as P
DIR = P.CHAT
STOP = os.path.join(DIR, "stop")


def main(channel):
    os.makedirs(DIR, exist_ok=True)
    if os.path.exists(STOP):
        os.remove(STOP)
    path = os.path.join(DIR, time.strftime("%Y-%m-%d_%H-%M") + ".jsonl")
    out = open(path, "a", encoding="utf-8")
    print("Пишу чат", channel, "→", path, flush=True)
    while not os.path.exists(STOP):
        try:
            s = socket.create_connection(("irc.chat.twitch.tv", 6667), timeout=10)
            s.settimeout(5)
            nick = f"justinfan{random.randint(10000, 99999)}"
            s.sendall(f"NICK {nick}\r\nJOIN #{channel.lower()}\r\n".encode())
            buf = b""
            while not os.path.exists(STOP):
                try:
                    data = s.recv(4096)
                except socket.timeout:
                    continue
                if not data:
                    break
                buf += data
                while b"\r\n" in buf:
                    line, buf = buf.split(b"\r\n", 1)
                    line = line.decode("utf-8", "replace")
                    if line.startswith("PING"):
                        s.sendall(b"PONG :tmi.twitch.tv\r\n")
                    elif " PRIVMSG #" in line:
                        user = line[1:line.index("!")] if "!" in line else "?"
                        text = line.split(" :", 1)[1] if " :" in line else ""
                        out.write(json.dumps({"t": round(time.time(), 2), "u": user, "m": text}, ensure_ascii=False) + "\n")
                        out.flush()
            s.close()
        except OSError:
            time.sleep(5)
    out.close()
    os.remove(STOP)
    print("Остановлено", flush=True)


def stop():
    os.makedirs(DIR, exist_ok=True)
    with open(STOP, "w") as f:
        f.write("1")
