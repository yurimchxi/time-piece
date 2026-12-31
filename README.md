# Time Piece

일상의 빈틈을 성장의 조각으로 채우는 자투리 시간 활용 앱입니다. React 화면과 FastAPI 서버로 만들었습니다.

## 실행

`start.bat`을 더블클릭하면 http://127.0.0.1:8000 이 열립니다. 처음 한 번은 패키지를 설치하느라 몇 분 걸릴 수 있습니다.
Python 3.10 이상이 필요하고, `frontend/dist`가 없을 때는 Node.js도 필요합니다. 화면 코드를 고친 뒤에는 `frontend`에서 `npm run build`를 다시 실행하세요.

## 휴대폰이나 다른 컴퓨터에서 잠깐 쓰기

`share.bat`을 더블클릭하면 임시 인터넷 주소와 QR 코드가 나옵니다. 이 컴퓨터가 켜져 있고 창이 열려 있는 동안만 접속할 수 있고, 주소와 접속 코드는 실행할 때마다 바뀝니다. 친구에게 공유할 때는 2번을 고르세요. 들어온 사람마다 빈 데이터로 따로 시작하고, 내 데이터는 보이지 않습니다. AI는 `.env`에 넣은 내 키로 쓰므로 요금이 나에게 청구되고, 공유를 한 번 켤 때마다 모두 합쳐 200번까지만 쓸 수 있습니다(`share.py`의 `AI_LIMIT`). 친구가 입력한 목표와 일정 이름은 OpenAI로 전송됩니다. 친구들이 입력한 내용은 창을 닫으면 사라집니다. 연결에는 Cloudflare Quick Tunnel을 쓰며, 처음 실행할 때 `cloudflared`를 내려받습니다.

## 컴퓨터를 꺼도 되는 웹 버전

`web` 폴더는 서버 없이 브라우저만으로 도는 버전입니다. 폴더를 통째로 Netlify나 GitHub Pages 같은 정적 웹 호스팅에 올리면 링크로 공유할 수 있습니다. 파일을 더블클릭해서는 열리지 않습니다.

- 데이터는 쓰는 사람의 브라우저에만 저장됩니다. 기기 사이에 옮겨지지 않고, PC 앱의 데이터와도 이어지지 않습니다.
- AI 없이 규칙 기반으로 추천하고 목표를 나눕니다. API 키는 들어 있지 않습니다.
- 코드를 고친 뒤에는 `make-web.bat`으로 `web` 폴더를 다시 만들어 올리세요. 계산은 `frontend/src/local/engine.js`, 저장은 `frontend/src/local/server.js`에 있고 `backend/engine.py`, `backend/main.py`를 옮긴 것이라 한쪽의 로직을 바꾸면 다른 쪽도 바꿔야 합니다. 멘트와 장소별 점수표는 자동으로 옮겨집니다.

## 기능

| 기능 | 동작 | 코드 |
| --- | --- | --- |
| 실시간 잔여시간 분석 | 다음 일정까지 남은 시간에서 준비·이동 시간을 뺀다 | `engine.analyze` |
| 맞춤형 활동 추천 | 시간, 장소(집·학교·회사·카페·이동 중), 컨디션, 중요도, 마감일, 기록으로 점수를 매긴다. 장소별 점수는 `PLACE_FIT`에 있다 | `engine.candidates`, `ai.recommend` |
| 목표 세분화 | 목표를 정한 길이 이하의 작업으로 나눈다 | `engine.split_goal`, `ai.split` |
| 스탬프 달력 | 하루 할당량을 채운 날에 스탬프를 찍고 연속 일수를 센다 | `main.progress`, `engine.streak` |
| 퍼즐과 선물 | 스탬프 31개로 퍼즐 하나를 완성하고, 미리 정해 둔 선물을 받는다 | `Puzzle.jsx`, `main.set_reward` |
| 독려와 쉬운 대안 | 10분 동안 시작하지 않거나, 세 번 넘기거나, 그만두거나, "지금은 부담돼요"를 누르면 당근형/채찍형 말투로 말을 걸고 쉬운 목표를 권한다 | `engine.nudge`, `engine.easy_pick` |
| 시간 활용 분석 | 시간대별 완료율과 예상 대비 실제 시간을 구해 추천에 반영한다 | `engine.stats`, `engine.pace` |

## AI 연결 (선택)

`backend/.env`의 `OPENAI_API_KEY`에 OpenAI 키를 넣고 다시 실행하면 AI가 켜집니다. 기본 모델은 `gpt-5.4-mini`이고 `OPENAI_MODEL`로 바꿀 수 있습니다. 키가 없거나 호출에 실패하면 규칙 기반으로 동작합니다.

AI 사용은 유료입니다. "AI에게 추천받기"를 누르면 후보 활동, 다음 일정 이름, 최근 기록이, 목표를 추가하면 목표 내용이 OpenAI로 전송됩니다.

`.env`에는 비밀 키가 들어 있으니 폴더를 압축해 제출하거나 공유할 때는 이 파일을 빼세요. `.gitignore`에는 이미 들어 있습니다.

OpenAI 키를 비우면 Claude도 쓸 수 있습니다(`claude-opus-5-6`, 30일 데이터 보관 필요). 로그인으로 연결했다면 `.env`에 `TIMEPIECE_AI=on`도 적으세요.

    ant auth login   # or set ANTHROPIC_API_KEY, ant CLI: https://platform.claude.com/docs/en/cli-sdks-libraries/cli/quickstart

## Supabase 연결 (선택)

기본 저장 위치는 `backend/timepiece.db`입니다. Supabase를 쓰려면 SQL Editor에서 `backend/schema.sql`을 실행하고(앱을 업데이트했을 때도 다시 실행) `.env`에 `SUPABASE_URL`과 secret 키를 넣으세요. 기존 로컬 데이터는 옮겨지지 않습니다.

로그인 기능이 없는 1인용 앱이라 `start.bat`으로 켠 서버는 이 컴퓨터에서만 접속할 수 있습니다. 계속 공개해서 여러 사람이 쓰게 하려면 로그인과 사용자별 데이터 분리를 먼저 추가해야 합니다.

## 개발과 테스트

    cd backend  && .venv\Scripts\python -m unittest discover tests
    cd backend  && .venv\Scripts\python -m uvicorn main:app --reload
    cd frontend && npm run dev
