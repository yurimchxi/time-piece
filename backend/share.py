"""휴대폰이나 다른 컴퓨터에서 잠깐 쓸 수 있게 임시 인터넷 주소를 연다. share.bat이 실행한다."""
import hashlib
import json
import os
import re
import secrets
import shutil
import subprocess
import sys
import tempfile
import threading
import time
import urllib.request
import webbrowser
from pathlib import Path

import segno

HERE = Path(__file__).parent
TOOL = HERE.parent / "tools" / "cloudflared.exe"
RELEASE = "https://api.github.com/repos/cloudflare/cloudflared/releases/latest"
AI_LIMIT = "200"  # 공유를 한 번 켤 때 친구들이 쓸 수 있는 AI 횟수의 합. AI를 끄려면 .env에서 키를 비운다
PORT = int(os.getenv("TIMEPIECE_SHARE_PORT", "8001"))

CARD = """<!doctype html><html lang="ko"><meta charset="utf-8"><title>Time Piece 접속하기</title><style>
body{margin:0;min-height:100vh;display:grid;place-items:center;background:#dbe6f7;color:#1d2433;font-family:Pretendard,'Malgun Gothic',sans-serif}
main{background:#fff;border-radius:24px;padding:36px;max-width:460px;text-align:center}h1{font-size:1.5rem;margin:0 0 8px}svg{width:260px;height:260px;margin:12px 0}
dl{text-align:left;display:grid;grid-template-columns:80px 1fr;gap:8px;margin:12px 0}dd{margin:0;font-weight:700;overflow-wrap:anywhere;user-select:all}p{color:#566179;line-height:1.6;margin:8px 0}
button{font:inherit;font-weight:700;border:0;border-radius:12px;background:#2f66e0;color:#fff;padding:12px 20px;cursor:pointer}</style>
<main><h1>%(title)s</h1><p>%(who)s</p>%(qr)s<br><button onclick="navigator.clipboard.writeText('%(link)s').then(()=>this.textContent='복사했어요')">링크 복사하기</button>
<dl><dt>링크</dt><dd>%(link)s</dd></dl><p>%(note)s 검은 창을 닫으면 접속이 끊겨요.</p></main></html>"""
MINE = {"title": "내 휴대폰으로 찍어 주세요", "who": "내 데이터로 열려 있어요.",
        "note": "이 링크를 받은 사람은 내 일정을 보고 지울 수 있어요. 다른 사람에게 보내지 마세요."}
FRIENDS = {"title": "친구에게 공유하기", "who": "QR을 보여 주거나 링크를 보내 주세요.",
           "note": "들어온 사람마다 빈 상태로 새로 시작하고, 내 데이터는 보이지 않아요. AI를 쓰면 입력한 목표와 일정 이름, 올린 시간표 사진이 OpenAI로 전송돼요."}


def get_tool():
    if TOOL.exists():
        return
    print("처음 한 번만 연결 도구(약 53MB)를 내려받아요...")
    ask = urllib.request.Request(RELEASE, headers={"User-Agent": "curl"})
    with urllib.request.urlopen(ask, timeout=30) as r:
        asset = next(a for a in json.load(r)["assets"] if a["name"] == "cloudflared-windows-amd64.exe")
    with urllib.request.urlopen(asset["browser_download_url"], timeout=300) as r:
        data = r.read()
    if asset["digest"] != "sha256:" + hashlib.sha256(data).hexdigest():
        raise RuntimeError("내려받은 파일이 원본과 달라서 멈췄어요. 다시 실행해 주세요.")
    TOOL.parent.mkdir(exist_ok=True)
    TOOL.write_bytes(data)


def wait_for(url, seconds):
    end = time.time() + seconds
    while time.time() < end:
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"}), timeout=5) as r:
                if r.status == 200:
                    return True
        except OSError:
            time.sleep(1)
    return False


def main():
    print(f"누가 쓸 건가요?\n  1. 나 (내 휴대폰에서 내 데이터로)\n  2. 친구 (각자 빈 상태로 새로 시작, AI는 모두 합쳐 {AI_LIMIT}번까지)")
    demo = (sys.argv[1] if len(sys.argv) > 1 else input("번호를 누르고 Enter (그냥 Enter = 2): ").strip()) != "1"
    get_tool()
    code = "".join(secrets.choice("abcdefghjkmnpqrstuvwxyz23456789") for _ in range(10))
    env = {**os.environ, "TIMEPIECE_SHARE_CODE": code, "TIMEPIECE_OPEN": ""}
    visitors = Path(tempfile.gettempdir()) / f"timepiece-visitors-{os.getpid()}"
    if demo:  # 내 일정이 보이지 않게 하고, AI는 내 키로 정해진 횟수만 쓰게 한다. 키 자체는 화면으로 나가지 않는다
        visitors.mkdir(exist_ok=True)
        env |= {"TIMEPIECE_VISITORS": str(visitors), "TIMEPIECE_AI_LIMIT": AI_LIMIT, "SUPABASE_URL": "", "SUPABASE_KEY": ""}
    running, card = [], Path(tempfile.gettempdir()) / f"timepiece-share-{os.getpid()}.html"
    log = card.with_suffix(".log")  # 연결이 자꾸 끊길 때 원인을 볼 수 있는 기록
    try:
        running.append(subprocess.Popen([sys.executable, "-m", "uvicorn", "main:app", "--app-dir", str(HERE), "--host",
                                         "127.0.0.1", "--port", str(PORT), "--log-level", "warning"], env=env))
        if not wait_for(f"http://127.0.0.1:{PORT}/", 60) or running[0].poll() is not None:
            raise RuntimeError("앱을 켜지 못했어요. 이미 열린 공유 창이 있으면 닫고 다시 실행해 주세요.")
        for old in Path(tempfile.gettempdir()).glob("timepiece-visitors-*"):  # 창을 그냥 닫아 남은 지난 기록
            if old != visitors:
                shutil.rmtree(old, ignore_errors=True)
        for old in Path(tempfile.gettempdir()).glob("timepiece-share-*.*"):
            if old.stem != card.stem:
                old.unlink(missing_ok=True)
        print("임시 주소를 만드는 중이에요...")
        tunnel = subprocess.Popen([str(TOOL), "tunnel", "--no-autoupdate", "--protocol", "http2", "--logfile", str(log),
                                   "--url", f"http://127.0.0.1:{PORT}"],
                                  stderr=subprocess.PIPE, stdout=subprocess.DEVNULL, text=True, encoding="utf-8", errors="replace")
        running.append(tunnel)
        found, ready = [], threading.Event()

        def read():  # 끝까지 읽어 주지 않으면 도구가 멈춘다
            for line in tunnel.stderr:
                m = re.search(r"https://[a-z0-9-]+\.trycloudflare\.com", line)
                if m and not found:
                    found.append(m[0])
                if "Registered tunnel connection" in line:
                    ready.set()
        threading.Thread(target=read, daemon=True).start()
        if not ready.wait(60) or not found:
            raise RuntimeError("임시 주소를 만들지 못했어요. 인터넷 연결을 확인하거나 다른 와이파이에서 해 보세요.")
        url = found[0]
        time.sleep(4)  # 새 주소가 인터넷에 퍼질 시간
        link = f"{url}/#code={code}"
        card.write_text(CARD % {**(FRIENDS if demo else MINE), "link": link,
                                "qr": segno.make(link, error="m").svg_inline(scale=5, omitsize=True)}, encoding="utf-8")
        print(f"\n  링크: {link}\n\n이 창을 닫으면 접속이 끊겨요.", flush=True)
        if not os.getenv("TIMEPIECE_NO_BROWSER"):
            webbrowser.open(card.as_uri())
        while all(p.poll() is None for p in running):
            time.sleep(1)
        print("연결이 끊겼어요. 다시 실행해 주세요.", [p.poll() for p in running])
    finally:
        for p in running:
            p.terminate()
            p.wait(10)
        shutil.rmtree(visitors, ignore_errors=True)
        card.unlink(missing_ok=True)


if __name__ == "__main__":
    try:
        main()
    except KeyboardInterrupt:
        pass
    except (RuntimeError, OSError, StopIteration, KeyError) as e:
        print("오류:", e)
        sys.exit(1)
