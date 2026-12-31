"""Time Piece API 서버. 빌드된 React 화면도 함께 내보낸다."""
import os
import threading
import uuid
import webbrowser
from contextlib import asynccontextmanager
from datetime import date, datetime, time, timedelta
from pathlib import Path
from typing import Annotated, List, Literal, Optional

import httpx
from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException, Query
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import AfterValidator, BaseModel, Field, NaiveDatetime, StringConstraints, model_validator

import ai
import engine
import gate
import store

HERE = Path(__file__).parent
load_dotenv(HERE / ".env")
db = None


@asynccontextmanager
async def lifespan(app):
    global db
    db = store.open_store()
    if url := os.getenv("TIMEPIECE_OPEN"):  # start.bat으로 켰을 때 브라우저를 연다
        threading.Timer(1, webbrowser.open, [url]).start()
    yield


app = FastAPI(title="Time Piece", lifespan=lifespan)
if code := os.getenv("TIMEPIECE_SHARE_CODE"):
    gate.lock(app, code)


@app.exception_handler(httpx.HTTPError)
def storage_error(request, exc):
    return JSONResponse({"detail": "Supabase에 연결하지 못했어요. .env 설정과 schema.sql 실행 여부를 확인해 주세요."}, 502)


def hhmm(v):
    return time.fromisoformat(v).strftime("%H:%M")


Day = date  # 필드 이름이 date인 클래스에서는 date가 필드 값(None)으로 읽혀서 다른 이름을 쓴다
Title = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)]
Clock = Annotated[str, StringConstraints(pattern=r"^\d\d:\d\d$"), AfterValidator(hhmm)]
Place = Literal["집", "학교", "회사", "카페", "이동 중"]
Category = Literal["공부", "과제", "업무", "건강", "취미", "생활", "휴식"]


class EventIn(BaseModel):
    title: Title
    date: Optional[Day] = None
    days: List[Annotated[int, Field(ge=0, le=6)]] = []
    start_at: Clock
    end_at: Clock
    place: str = Field("", max_length=50)
    prep: int = Field(10, ge=0, le=180)

    @model_validator(mode="after")
    def check(self):
        if self.end_at <= self.start_at:
            raise ValueError("끝나는 시간은 시작 시간보다 늦어야 해요.")
        if bool(self.date) == bool(self.days):
            raise ValueError("날짜나 반복 요일 가운데 하나를 골라 주세요.")
        return self

    def row(self):
        return {**self.model_dump(), "date": self.date.isoformat() if self.date else None,
                "days": ",".join(map(str, sorted(set(self.days))))}


class ScanIn(BaseModel):
    image: Annotated[str, StringConstraints(max_length=8_000_000, pattern=r"^data:image/(jpeg|png|webp);base64,[A-Za-z0-9+/]+=*$")]


class GoalIn(BaseModel):
    title: Title
    category: Category = "공부"
    priority: int = Field(2, ge=1, le=3)
    difficulty: int = Field(2, ge=1, le=3)
    places: List[Place] = []  # 비어 있으면 어디서나
    due: Optional[date] = None
    amount: Optional[int] = Field(None, ge=1, le=1000)
    unit: Optional[Literal["개", "페이지", "문제", "강", "챕터", "분"]] = None
    piece: int = Field(15, ge=5, le=60)
    use_ai: bool = True


class GoalEdit(BaseModel):
    title: Title
    category: Category
    priority: int = Field(ge=1, le=3)
    difficulty: int = Field(ge=1, le=3)
    places: List[Place] = []
    due: Optional[date] = None


class StepIn(BaseModel):
    title: Title
    minutes: int = Field(ge=1, le=240)


class StepPatch(BaseModel):
    done: bool
    now: NaiveDatetime


class RecommendIn(BaseModel):
    now: NaiveDatetime
    place: Place = "학교"
    energy: int = Field(2, ge=1, le=3)
    minutes: Optional[int] = Field(None, ge=1, le=600)
    use_ai: bool = False


class NudgeIn(RecommendIn):
    reason: Literal["idle", "skip", "quit", "heavy"]
    recent: List[str] = Field([], max_length=20)  # 최근에 나온 멘트 번호
    waited: int = Field(0, ge=0)
    exclude: Optional[str] = None


class RewardIn(BaseModel):
    title: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=60)]


class RecordIn(BaseModel):
    title: Title
    category: Category
    step_id: Optional[str] = None
    planned: int = Field(ge=1, le=600)
    actual: int = Field(ge=0, le=1440)
    completed: bool
    partial: bool = False
    rating: Optional[int] = Field(None, ge=1, le=3)
    started_at: NaiveDatetime
    now: NaiveDatetime


class SettingsIn(BaseModel):
    name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=20)]
    day_end: Clock = "23:00"
    tone: Literal["carrot", "stick"]
    quota: int = Field(3, ge=1, le=10)
    now: NaiveDatetime


def new_id():
    return uuid.uuid4().hex


def must(found):
    if not found:
        raise HTTPException(404, "이미 삭제되었거나 없는 항목이에요.")


def settings():
    return next(iter(db.list("settings")), {"id": "me", "name": "", "day_end": "23:00", "tone": "", "quota": 3})


def progress(now, award=False):
    """오늘 할당량을 얼마나 채웠는지. award면 다 채웠을 때 스탬프를 찍는다."""
    day, quota = now.date().isoformat(), settings()["quota"]
    count = engine.count_done(db.list("records"), db.list("steps"), day)
    stamps = {s["id"]: s for s in db.list("stamps")}
    earned = award and count >= quota and day not in stamps
    if earned:
        db.insert("stamps", [{"id": day, "count": count, "quota": quota}])
        stamps[day] = {}
    return {"count": count, "quota": quota, "stamped": day in stamps, "earned": earned,
            "streak": engine.streak(stamps, now.date()), "total": len(stamps),
            "size": engine.PUZZLE_SIZE}


@app.get("/api/state")
def state(now: NaiveDatetime):
    events, steps, conf = db.list("events"), db.list("steps"), settings()
    goals = sorted(db.list("goals"), key=lambda g: g["created_at"], reverse=True)
    for g in goals:
        g["steps"] = sorted((s for s in steps if s["goal_id"] == g["id"]), key=lambda s: s["position"])
    return {"settings": conf, "analysis": engine.analyze(events, now, conf["day_end"]),
            "today": engine.events_on(events, now.date()),
            "events": sorted(events, key=lambda e: (e["date"] or "", e["start_at"])),
            "goals": goals, "stats": engine.stats(db.list("records"), now),
            "progress": progress(now), "rewards": db.list("rewards"),
            "ai": ai.enabled(), "storage": db.kind}


@app.post("/api/recommend")
def recommend(q: RecommendIn):
    records = db.list("records")
    conf = settings()
    info = engine.analyze(db.list("events"), q.now, conf["day_end"])
    usable = q.minutes or info["usable"]
    found = engine.candidates(db.list("goals"), db.list("steps"), records, q.now, usable, q.place, q.energy)
    notice = None
    if q.use_ai and found:
        s = engine.stats(records, q.now)
        context = {"now": q.now.strftime("%H:%M"), "place": q.place, "energy_1_to_3": q.energy,
                   "user_type": "채찍형" if conf["tone"] == "stick" else "당근형",
                   "next_event": info["next"] and info["next"]["title"], "insights": s["insights"],
                   "recent": [{k: r[k] for k in ("title", "category", "actual", "completed", "rating")}
                              for r in s["recent"]]}
        try:
            return {"usable": usable, "source": "ai", "notice": None,
                    "items": ai.recommend(context, found[:10], usable)}
        except ai.AIError as e:
            notice = f"{e} 기록을 바탕으로 한 추천을 보여 드려요."
    return {"usable": usable, "source": "rule", "notice": notice, "items": found[:8]}


@app.post("/api/nudge")
def nudge(q: NudgeIn):
    """추천을 미루거나 그만뒀을 때 건넬 말과 더 쉬운 활동."""
    conf, goals, steps, records = settings(), db.list("goals"), db.list("steps"), db.list("records")
    usable = q.minutes or engine.analyze(db.list("events"), q.now, conf["day_end"])["usable"]
    still_open = {s["goal_id"] for s in steps if not s["done"]}
    for g in goals:
        g["open"] = g["id"] in still_open
    p = progress(q.now)
    return {**engine.nudge(conf["tone"] or "carrot", q.reason, q.recent, q.waited, usable,
                           max(1, p["quota"] - p["count"]), p["streak"], goals, q.now.date()),
            "easy": engine.easy_pick(goals, steps, records, q.now, usable, q.place, q.exclude)}


@app.get("/api/calendar")
def calendar(month: Annotated[str, Query(pattern=r"^\d{4}-\d\d$")]):
    records, titles = db.list("records"), {g["id"]: g["title"] for g in db.list("goals")}
    items = [{"date": r["started_at"][:10], "title": r["title"], "minutes": r["actual"], "completed": r["completed"]}
             for r in sorted(records, key=lambda r: r["started_at"]) if r["started_at"].startswith(month)]
    timed = {(r["step_id"], r["started_at"][:10]) for r in records if r["completed"]}
    items += [{"date": s["done_on"], "title": s["title"], "minutes": None, "completed": 1}
              for s in db.list("steps") if s["done"] and (s["done_on"] or "").startswith(month)
              and s["goal_id"] in titles and (s["id"], s["done_on"]) not in timed]
    return {"stamps": [s for s in db.list("stamps") if s["id"].startswith(month)], "items": items}


@app.post("/api/events", status_code=201)
def add_event(e: EventIn):
    row = {"id": new_id(), **e.row()}
    db.insert("events", [row])
    return row


@app.post("/api/events/scan")
def scan_events(q: ScanIn):
    """시간표 사진을 읽어 일정 후보만 돌려준다. 사진도 일정도 저장하지 않는다."""
    if not ai.enabled():
        raise HTTPException(409, "AI를 연결하면 쓸 수 있어요.")
    try:
        return {"events": ai.read_timetable(q.image)}
    except ai.AIError as e:
        raise HTTPException(422, str(e)) from e


@app.post("/api/events/batch", status_code=201)
def add_events(items: Annotated[List[EventIn], Field(min_length=1, max_length=60)]):
    """확인을 마친 일정을 한 번에 넣는다. 하나라도 잘못되면 아무것도 넣지 않는다."""
    db.insert("events", [{"id": new_id(), **e.row()} for e in items])
    return {"count": len(items)}


@app.put("/api/events/{id}")
def edit_event(id: str, e: EventIn):
    must(db.update("events", id, e.row()))
    return {"id": id, **e.row()}


@app.delete("/api/events/{id}", status_code=204)
def remove_event(id: str):
    must(db.delete("events", id))


def save_goal(g: GoalIn, pieces, source):
    goal = {"id": new_id(), "title": g.title, "category": g.category, "priority": g.priority,
            "difficulty": g.difficulty, "places": ",".join(g.places),
            "due": g.due.isoformat() if g.due else None, "source": source,
            "created_at": datetime.now().isoformat()}
    db.insert("goals", [goal])
    try:
        db.insert("steps", [{"id": new_id(), "goal_id": goal["id"], "position": i, "done": 0, **s}
                            for i, s in enumerate(pieces)])
    except Exception:
        db.delete("goals", goal["id"])  # 작업 없는 목표가 남지 않게 한다
        raise
    return goal


@app.post("/api/goals", status_code=201)
def add_goal(g: GoalIn):
    notice = None
    if g.use_ai and ai.enabled():
        try:
            pieces = ai.split(g.title, g.category, g.piece, g.amount, g.unit, g.due and g.due.isoformat(),
                              g.difficulty)
            return {"goal": save_goal(g, pieces, "ai"), "notice": None}
        except ai.AIError as e:
            notice = f"{e} 기본 방식으로 나눴어요."
    pieces = engine.split_goal(g.title, g.category, g.piece, g.amount, g.unit)
    return {"goal": save_goal(g, pieces, "rule"), "notice": notice}


@app.put("/api/goals/{id}", status_code=204)
def edit_goal(id: str, g: GoalEdit):
    must(db.update("goals", id, {**g.model_dump(mode="json"), "places": ",".join(g.places)}))


@app.delete("/api/goals/{id}", status_code=204)
def remove_goal(id: str):
    must(db.delete("goals", id))


@app.post("/api/goals/{id}/steps", status_code=201)
def add_step(id: str, s: StepIn):
    must(any(g["id"] == id for g in db.list("goals")))
    position = max((x["position"] for x in db.list("steps") if x["goal_id"] == id), default=-1) + 1
    row = {"id": new_id(), "goal_id": id, "position": position, "title": s.title, "minutes": s.minutes,
           "mobile": 0, "energy": 2, "done": 0}
    db.insert("steps", [row])
    return row


@app.put("/api/steps/{id}", status_code=204)
def edit_step(id: str, s: StepIn):
    must(db.update("steps", id, s.model_dump()))


@app.patch("/api/steps/{id}")
def check_step(id: str, p: StepPatch):
    day = p.now.date().isoformat()
    must(db.update("steps", id, {"done": int(p.done), "done_on": day if p.done else None}))
    if not p.done:  # 잘못 누른 체크를 풀어 할당량에 못 미치면 오늘 스탬프도 거둔다
        stamp = next((s for s in db.list("stamps") if s["id"] == day), None)
        if stamp and progress(p.now)["count"] < stamp["quota"]:
            db.delete("stamps", day)
    return progress(p.now, award=p.done)


@app.delete("/api/steps/{id}", status_code=204)
def remove_step(id: str):
    must(db.delete("steps", id))


@app.post("/api/records", status_code=201)
def add_record(r: RecordIn):
    row = {"id": new_id(), **r.model_dump(exclude={"partial", "started_at", "now"}),
           "completed": int(r.completed), "started_at": r.started_at.isoformat(timespec="seconds")}
    db.insert("records", [row])
    step = next((s for s in db.list("steps") if s["id"] == r.step_id), None)
    if step and r.completed:
        rest = step["minutes"] - r.planned if r.partial else 0
        db.update("steps", step["id"], {"minutes": rest} if rest > 0 else
                  {"done": 1, "done_on": r.started_at.date().isoformat()})
    return progress(r.now, award=r.completed)


@app.put("/api/rewards/{number}", status_code=204)
def set_reward(number: int, r: RewardIn):
    """지금 모으는 퍼즐(이나 이미 완성한 퍼즐)의 선물을 정한다."""
    if not 1 <= number <= len(db.list("stamps")) // engine.PUZZLE_SIZE + 1:
        raise HTTPException(409, "아직 시작하지 않은 퍼즐이에요.")
    old = next((x for x in db.list("rewards") if x["id"] == str(number)), None)
    if old and old["claimed"]:
        raise HTTPException(409, "이미 받은 선물은 바꿀 수 없어요.")
    if old:
        db.update("rewards", str(number), {"title": r.title})
    else:
        db.insert("rewards", [{"id": str(number), "title": r.title, "claimed": 0}])


@app.post("/api/rewards/{number}/claim", status_code=204)
def claim_reward(number: int):
    if len(db.list("stamps")) < number * engine.PUZZLE_SIZE:
        raise HTTPException(409, "퍼즐을 완성하면 받을 수 있어요.")
    must(db.update("rewards", str(number), {"claimed": 1, "claimed_on": date.today().isoformat()}))


@app.put("/api/settings")
def edit_settings(s: SettingsIn):
    row = s.model_dump(exclude={"now"})
    if not db.update("settings", "me", row):
        db.insert("settings", [{"id": "me", **row}])
    return progress(s.now, award=True)


@app.post("/api/sample", status_code=204)
def sample(now: NaiveDatetime):
    """처음 써 보는 사람을 위한 예시. 이미 데이터가 있으면 건드리지 않는다."""
    if any(db.list(t) for t in ("events", "goals", "records")):
        raise HTTPException(409, "이미 입력한 데이터가 있어서 예시를 넣지 않았어요.")
    week, weekend = [0, 1, 2, 3, 4], [5, 6]
    db.insert("events", [{"id": new_id(), **EventIn(title=t, days=d, start_at=a, end_at=b, place=p, prep=m).row()}
              for t, d, a, b, p, m in (
                  ("수업 (데이터베이스)", week, "09:00", "10:30", "302호", 10),
                  ("점심시간", week, "12:00", "12:50", "학생식당", 5),
                  ("수업 (인공지능개론)", week, "13:30", "15:00", "405호", 12),
                  ("팀플 스터디", week, "18:00", "19:30", "도서관", 15),
                  ("운동", weekend, "10:00", "11:00", "체육관", 20),
                  ("카페 아르바이트", weekend, "14:00", "18:00", "", 30))])
    today = now.date()
    for g in (GoalIn(title="영단어 복습", category="공부", priority=2, difficulty=1, amount=90, unit="개", piece=15),
              GoalIn(title="데이터베이스 과제", category="과제", priority=3, difficulty=3, due=today + timedelta(days=4), piece=20),
              GoalIn(title="강의자료 읽기", category="공부", priority=2, amount=24, unit="페이지", piece=10)):
        save_goal(g, engine.split_goal(g.title, g.category, g.piece, g.amount, g.unit), "rule")
    log = [(1, 11, "영단어 외우기", "공부", 10, 13, 1, 3), (1, 15, "참고 자료 찾기", "과제", 10, 10, 1, 2),
           (2, 11, "강의 노트 정리", "공부", 15, 19, 1, 3), (2, 16, "책상 정리하기", "생활", 8, 7, 1, 2), (2, 20, "본 운동하기", "건강", 20, 8, 0, 1),
           (3, 10, "예제 문제 풀기", "공부", 15, 20, 1, 2), (3, 16, "기사 하나 읽기", "취미", 10, 9, 1, 3),
           (4, 17, "메일 답장하기", "생활", 10, 7, 1, 2), (5, 21, "개요 잡기", "과제", 10, 4, 0, 1),
           (6, 20, "스트레칭하기", "휴식", 5, 5, 1, 3), (8, 11, "영단어 외우기", "공부", 10, 12, 1, 3)]
    db.insert("records", [{"id": new_id(), "title": t, "category": c, "step_id": None, "planned": p,
                           "actual": a, "completed": ok, "rating": s,
                           "started_at": datetime.combine(today - timedelta(days=d), time(h, 5)).isoformat()}
                          for d, h, t, c, p, a, ok, s in log])
    db.insert("stamps", [{"id": (today - timedelta(days=d)).isoformat(), "count": 2, "quota": 2} for d in (1, 2, 3)])


@app.delete("/api/data", status_code=204)
def reset():
    db.clear()


class Screen(StaticFiles):
    """첫 화면(html)은 매번 새로 확인하게 해서, 다시 빌드하면 바로 새 화면이 보이게 한다."""
    def file_response(self, *args, **kwargs):
        response = super().file_response(*args, **kwargs)
        if response.headers.get("content-type", "").startswith("text/html"):
            response.headers["Cache-Control"] = "no-cache"
        return response


if (HERE.parent / "frontend" / "dist").is_dir():
    app.mount("/", Screen(directory=HERE.parent / "frontend" / "dist", html=True))
