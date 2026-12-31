"""share.bat으로 인터넷에 열었을 때만 쓰는 접속 코드 잠금."""
import contextvars
import hmac
import secrets
import time

from fastapi import Request
from fastapi.responses import HTMLResponse, JSONResponse, Response

visitor = contextvars.ContextVar("visitor", default="")  # 지금 요청을 보낸 사람의 번호
LIMIT, WINDOW = 10, 600  # 10분 동안 10번 틀리면 잠시 막는다

PAGE = """<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex"><title>Time Piece</title><style>
*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;padding:20px;background:linear-gradient(160deg,#dde5f5,#cbdcf4);color:#1d2433;font-family:Pretendard,'Apple SD Gothic Neo','Malgun Gothic',sans-serif}
form{width:100%;max-width:340px;background:#fff;border-radius:20px;padding:28px;display:grid;gap:14px}h1{font-size:1.4rem;margin:0}label{display:grid;gap:6px;font-weight:600}
input,button{font:inherit;min-height:48px;border-radius:12px;padding:8px 14px}input{border:1px solid #b9c8e2;font-size:1.1rem;letter-spacing:.1em}button{border:0;background:#2f66e0;color:#fff;font-weight:700}p{margin:0;color:#c0323f}</style></head>
<body><form><h1>Time Piece</h1><label>접속 코드<input name="code" autocomplete="off" autocapitalize="none" required></label><p role="alert"></p><button>들어가기</button></form><script>
const f=document.querySelector('form'),p=document.querySelector('p')
async function go(){p.textContent='';try{const r=await fetch('/share-login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({code:f.code.value.trim()})})
if(r.ok)location.replace('/');else p.textContent=(await r.json()).detail}catch{p.textContent='연결하지 못했어요. 컴퓨터에서 공유가 켜져 있는지 확인해 주세요.'}}
f.onsubmit=e=>{e.preventDefault();go()}
const c=new URLSearchParams(location.hash.slice(1)).get('code');if(c){history.replaceState(null,'','/');f.code.value=c;go()}
</script></body></html>"""


def lock(app, code):
    sessions = {}  # 접속 열쇠 -> 사람 번호. 서버를 끄면 모든 접속이 풀린다
    misses = []

    def same(a, b):
        return hmac.compare_digest(str(a).encode(), b.encode())

    @app.middleware("http")
    async def check(request: Request, call_next):
        who = sessions.get(request.cookies.get("tp_session", ""))
        if who:
            visitor.set(who)
            response = await call_next(request)
        elif request.url.path == "/share-login" and request.method == "POST":
            now = time.monotonic()
            misses[:] = [t for t in misses if now - t < WINDOW]
            if len(misses) >= LIMIT:
                return JSONResponse({"detail": "여러 번 틀렸어요. 10분 뒤에 다시 시도해 주세요."}, 429)
            try:
                given = (await request.json())["code"]
            except (ValueError, KeyError, TypeError):
                given = ""
            if not same(given, code):
                misses.append(now)
                return JSONResponse({"detail": "접속 코드가 맞지 않아요."}, 401)
            session = secrets.token_urlsafe(32)
            sessions[session] = secrets.token_hex(8)
            response = Response(status_code=204)
            response.set_cookie("tp_session", session, httponly=True, secure=True, samesite="lax", max_age=86400)
        elif request.url.path.startswith("/api/"):
            return JSONResponse({"detail": "접속이 끝났어요. 새로고침해서 코드를 다시 입력해 주세요."}, 401)
        else:
            response = HTMLResponse(PAGE)
        response.headers["Cache-Control"] = "no-store"
        return response
