#!/usr/bin/env python3
"""分析ツールのローカルサーバ。

このフォルダの index.html を配信し、data/coding.json の読み書きと、
親フォルダにある書き起こし（既定は「文字起こし確定版」）・音声（既定は「m4a」）の
読み出しを受け持つ。Python 3.10 以上の標準ライブラリだけで動く。外部には何も送らない。
"""
from __future__ import annotations

import hashlib
import json
import os
import re
import shutil
import signal
import socket
import sys
import threading
import time
import unicodedata
import webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlparse

APP = Path(__file__).resolve().parent
ROOT = APP.parent
CONFIG_PATH = APP / "config.json"
DEFAULTS = {
    "transcripts_dir": "文字起こし確定版",
    "audio_dir": "m4a",
    "port": 8771,
    "backup_interval_minutes": 10,
    "backup_keep": 80,
}
LIMIT = 64 * 1024 * 1024
HOST = socket.gethostname()
HEARTBEAT = 30
STALE = 120
LOCK = threading.Lock()


def load_config():
    cfg = dict(DEFAULTS)
    try:
        cfg.update(json.loads(CONFIG_PATH.read_text(encoding="utf-8")))
    except FileNotFoundError:
        pass
    except Exception as e:  # 壊れた設定は既定値で動かす
        print("config.json を読めませんでした。既定値で動きます:", e)
    return cfg


CFG = load_config()
DATA_DIR = APP / "data"
DATA = DATA_DIR / "coding.json"
BACKUP = DATA_DIR / "backup"
TRANSCRIPTS = (ROOT / CFG["transcripts_dir"]).resolve()
AUDIO = (ROOT / CFG["audio_dir"]).resolve()


def nfc(s: str) -> str:
    return unicodedata.normalize("NFC", s)


def file_in(folder: Path, name: str) -> Path | None:
    """folder 直下のファイルだけを、名前の NFC/NFD 違いを吸収して返す。"""
    if not name or "/" in name or "\\" in name or name.startswith("."):
        return None
    if not folder.is_dir():
        return None
    want = nfc(name)
    for entry in folder.iterdir():
        if entry.is_file() and nfc(entry.name) == want:
            return entry
    return None


def version_of(raw: bytes) -> str:
    return hashlib.sha1(raw).hexdigest()


def read_data() -> tuple[bytes, str]:
    try:
        raw = DATA.read_bytes()
    except FileNotFoundError:
        return b"", ""
    return raw, version_of(raw)


def atomic_write(path: Path, content: bytes):
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(path.name + ".tmp-" + str(os.getpid()))
    with open(tmp, "wb") as f:
        f.write(content)
        f.flush()
        os.fsync(f.fileno())
    for attempt in range(5):  # Drive や Windows が一瞬つかんでいることがある
        try:
            os.replace(tmp, path)
            return
        except PermissionError:
            time.sleep(0.2 * (attempt + 1))
    os.replace(tmp, path)


def backup_current(force=False, label=""):
    """今の coding.json を data/backup に退避する。前回から一定時間たっていれば取る。"""
    if not DATA.exists():
        return None
    BACKUP.mkdir(parents=True, exist_ok=True)
    existing = sorted(p for p in BACKUP.iterdir() if p.name.startswith("coding_") and p.suffix == ".json")
    if not force and existing:
        age = time.time() - existing[-1].stat().st_mtime
        if age < CFG["backup_interval_minutes"] * 60:
            return None
    name = "coding_" + time.strftime("%Y%m%d_%H%M%S") + (("_" + label) if label else "") + ".json"
    shutil.copy2(DATA, BACKUP / name)
    auto = [p for p in existing if not re.search(r"_(conflict|manual)\.json$", p.name)]
    for old in auto[: max(0, len(auto) + 1 - int(CFG["backup_keep"]))]:
        try:
            old.unlink()
        except OSError:
            pass
    return name


class Presence:
    """起動中であることを data/.lock.<ホスト名> に書き、別の PC が開いていれば知らせる。"""

    def __init__(self):
        self.path = DATA_DIR / (".lock." + re.sub(r"[^A-Za-z0-9_.-]", "_", HOST))
        self.stop = threading.Event()

    def beat(self):
        try:
            DATA_DIR.mkdir(parents=True, exist_ok=True)
            self.path.write_text(json.dumps({"host": HOST, "pid": os.getpid(), "time": time.time()}), encoding="utf-8")
        except OSError:
            pass

    def run(self):
        while not self.stop.is_set():
            self.beat()
            self.stop.wait(HEARTBEAT)

    def start(self):
        threading.Thread(target=self.run, daemon=True).start()

    def close(self):
        self.stop.set()
        try:
            self.path.unlink()
        except OSError:
            pass

    def others(self):
        out = []
        if not DATA_DIR.is_dir():
            return out
        for entry in DATA_DIR.iterdir():
            if not entry.name.startswith(".lock.") or entry == self.path:
                continue
            try:
                info = json.loads(entry.read_text(encoding="utf-8"))
                if time.time() - float(info.get("time", 0)) < STALE:
                    out.append(str(info.get("host", "?")))
            except Exception:
                continue
        return out


PRESENCE = Presence()


def list_transcripts():
    items = []
    if TRANSCRIPTS.is_dir():
        for entry in sorted(TRANSCRIPTS.iterdir(), key=lambda p: nfc(p.name)):
            if entry.is_file() and not entry.name.startswith(".") and entry.suffix.lower() in (".txt", ".vtt", ".md"):
                st = entry.stat()
                items.append({"name": nfc(entry.name), "size": st.st_size, "mtime": int(st.st_mtime * 1000)})
    return items


def list_audio():
    items = []
    if AUDIO.is_dir():
        for entry in AUDIO.iterdir():
            if entry.is_file() and entry.suffix.lower() in (".m4a", ".mp3", ".wav", ".mp4", ".ogg", ".webm"):
                items.append(nfc(entry.name))
    return sorted(items)


AUDIO_TYPES = {".m4a": "audio/mp4", ".mp4": "audio/mp4", ".mp3": "audio/mpeg", ".wav": "audio/wav", ".ogg": "audio/ogg", ".webm": "audio/webm"}


class Handler(BaseHTTPRequestHandler):
    server_version = "CodingTool/1"
    protocol_version = "HTTP/1.1"

    def log_message(self, fmt, *args):  # 静かに
        pass

    # ---- 共通 ----
    def allowed(self) -> bool:
        """このマシンのブラウザが、このサーバのページから呼んだ要求だけを受ける。"""
        port = self.server.server_address[1]
        hosts = {f"127.0.0.1:{port}", f"localhost:{port}"}
        if self.headers.get("Host", "") not in hosts:
            return False
        origin = self.headers.get("Origin")
        if origin and origin not in {"http://" + h for h in hosts}:
            return False
        return True

    def send(self, status: int, body: bytes, ctype: str, extra: dict | None = None):
        self.send_response(status)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        for k, v in (extra or {}).items():
            self.send_header(k, v)
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(body)

    def send_json(self, obj, status=200):
        self.send(status, json.dumps(obj, ensure_ascii=False).encode("utf-8"), "application/json; charset=utf-8")

    def body_json(self):
        n = int(self.headers.get("Content-Length") or 0)
        if n > LIMIT:
            raise ValueError("too large")
        return json.loads(self.rfile.read(n).decode("utf-8")) if n else {}

    # ---- GET ----
    def do_GET(self):
        if not self.allowed():
            return self.send(403, b"forbidden", "text/plain")
        url = urlparse(self.path)
        q = parse_qs(url.query)
        try:
            if url.path in ("/", "/index.html"):
                return self.send(200, (APP / "index.html").read_bytes(), "text/html; charset=utf-8")
            if url.path == "/api/info":
                _, ver = read_data()
                return self.send_json({
                    "app": "coding-tool", "host": HOST, "others": PRESENCE.others(), "version": ver,
                    "transcripts_dir": CFG["transcripts_dir"], "has_transcripts": TRANSCRIPTS.is_dir(),
                    "audio": list_audio(),
                })
            if url.path == "/api/data":
                raw, ver = read_data()
                return self.send_json({"version": ver, "content": raw.decode("utf-8")})
            if url.path == "/api/version":
                _, ver = read_data()
                return self.send_json({"version": ver, "others": PRESENCE.others()})
            if url.path == "/api/transcripts":
                return self.send_json({"dir": CFG["transcripts_dir"], "files": list_transcripts()})
            if url.path == "/api/transcript":
                p = file_in(TRANSCRIPTS, (q.get("name") or [""])[0])
                if not p:
                    return self.send_json({"error": "not found"}, 404)
                st = p.stat()
                return self.send_json({"name": nfc(p.name), "mtime": int(st.st_mtime * 1000), "text": p.read_text(encoding="utf-8-sig", errors="replace")})
            if url.path == "/api/audio":
                return self.audio((q.get("name") or [""])[0])
            if url.path == "/api/backups":
                files = sorted((p.name for p in BACKUP.iterdir() if p.suffix == ".json"), reverse=True) if BACKUP.is_dir() else []
                return self.send_json({"files": files[:200]})
            return self.send(404, b"not found", "text/plain")
        except (BrokenPipeError, ConnectionResetError):
            pass
        except Exception as e:
            self.send_json({"error": str(e)}, 500)

    do_HEAD = do_GET

    def audio(self, name: str):
        p = file_in(AUDIO, name)
        if not p:
            return self.send(404, b"not found", "text/plain")
        size = p.stat().st_size
        ctype = AUDIO_TYPES.get(p.suffix.lower(), "application/octet-stream")
        start, end = 0, size - 1
        m = re.match(r"bytes=(\d*)-(\d*)$", self.headers.get("Range", ""))
        status = 200
        if m and (m.group(1) or m.group(2)):
            if m.group(1):
                start = int(m.group(1))
                end = min(int(m.group(2)), size - 1) if m.group(2) else size - 1
            else:
                start = max(0, size - int(m.group(2)))
            if start > end or start >= size:
                return self.send(416, b"", ctype, {"Content-Range": f"bytes */{size}"})
            status = 206
        length = end - start + 1
        self.send_response(status)
        self.send_header("Content-Type", ctype)
        self.send_header("Accept-Ranges", "bytes")
        self.send_header("Content-Length", str(length))
        if status == 206:
            self.send_header("Content-Range", f"bytes {start}-{end}/{size}")
        self.end_headers()
        if self.command == "HEAD":
            return
        with open(p, "rb") as f:
            f.seek(start)
            left = length
            while left > 0:
                chunk = f.read(min(256 * 1024, left))
                if not chunk:
                    break
                self.wfile.write(chunk)
                left -= len(chunk)

    # ---- POST ----
    def do_POST(self):
        if not self.allowed() or self.headers.get("X-Coding-Tool") != "1":
            return self.send(403, b"forbidden", "text/plain")
        url = urlparse(self.path)
        try:
            payload = self.body_json()
            if url.path == "/api/data":
                content = payload.get("content")
                if not isinstance(content, str):
                    return self.send_json({"error": "content required"}, 400)
                json.loads(content)  # 壊れた JSON は保存しない
                raw = content.encode("utf-8")
                with LOCK:
                    _, current = read_data()
                    expected = payload.get("expected", "")
                    if current and current != expected:
                        if not payload.get("force"):
                            return self.send_json({"error": "conflict", "version": current}, 409)
                        backup_current(force=True, label="conflict")
                    else:
                        backup_current()
                    atomic_write(DATA, raw)
                return self.send_json({"version": version_of(raw)})
            if url.path == "/api/quit":
                self.send_json({"ok": True})
                return STOP.set()
            if url.path == "/api/backup":
                with LOCK:
                    name = backup_current(force=True, label="manual")
                return self.send_json({"name": name})
            return self.send(404, b"not found", "text/plain")
        except (BrokenPipeError, ConnectionResetError):
            pass
        except Exception as e:
            self.send_json({"error": str(e)}, 500)


class Server(ThreadingHTTPServer):
    daemon_threads = True
    allow_reuse_address = False


def start(port: int) -> Server:
    last = None
    for p in range(port, port + 20):
        try:
            return Server(("127.0.0.1", p), Handler)
        except OSError as e:
            last = e
    raise SystemExit(f"空いているポートが見つかりません: {last}")


STOP = threading.Event()


def on_signal(*_):
    # 2回目は、後片付けを待たずにすぐ終わる
    if STOP.is_set():
        os._exit(0)
    STOP.set()


def watch_keys():
    """黒い画面で Enter（または q + Enter）を押しても終われるようにする。"""
    try:
        if not sys.stdin or not sys.stdin.isatty():
            return
        for _ in sys.stdin:
            break
        STOP.set()
    except (OSError, ValueError):
        pass


def main():
    if sys.version_info < (3, 10):
        raise SystemExit("Python 3.10 以上が必要です。")
    if not (APP / "index.html").exists():
        raise SystemExit("index.html が見つかりません。")
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    srv = start(int(CFG["port"]))
    url = f"http://127.0.0.1:{srv.server_address[1]}/"
    PRESENCE.beat()
    others = PRESENCE.others()
    PRESENCE.start()
    print("分析ツールを起動しました:", url)
    print("書き起こし:", TRANSCRIPTS if TRANSCRIPTS.is_dir() else f"（見つかりません: {TRANSCRIPTS}）")
    print("データ:", DATA)
    if others:
        print("注意: 別の PC でも開いているようです →", ", ".join(others))
    print("終了するには: この画面で Enter を押す（Ctrl+C でも可）。または画面の「設定・AI」→「ツールを終了」。", flush=True)
    for name in ("SIGINT", "SIGTERM", "SIGHUP", "SIGBREAK"):
        if hasattr(signal, name):
            try:
                signal.signal(getattr(signal, name), on_signal)
            except (OSError, ValueError):
                pass
    # サーバは別スレッドで動かし、この本体は「終了の合図」だけを待つ（どの合図でも確実に止まるように）
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    threading.Thread(target=watch_keys, daemon=True).start()
    if "--no-browser" not in sys.argv:
        threading.Timer(0.5, lambda: webbrowser.open(url)).start()
    try:
        while not STOP.wait(0.3):
            pass
    except KeyboardInterrupt:
        pass
    print("終了します…", flush=True)
    # 後片付けが Drive の都合などで固まっても、3秒で必ず終わる
    guard = threading.Timer(3, lambda: os._exit(0))
    guard.daemon = True
    guard.start()
    PRESENCE.close()
    srv.shutdown()
    srv.server_close()
    print("終了しました。この画面は閉じてかまいません。", flush=True)
    sys.stdout.flush()
    os._exit(0)


if __name__ == "__main__":
    main()
