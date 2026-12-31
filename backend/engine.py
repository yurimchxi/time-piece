"""Time Piece의 핵심 계산: 잔여시간 분석, 추천 점수, 목표 세분화, 기록 분석.

여기 함수들은 DB나 네트워크를 쓰지 않으므로 따로 테스트할 수 있다.
"""
import math
import random
from datetime import date, datetime, time, timedelta
from statistics import median

CATEGORIES = ("공부", "과제", "업무", "건강", "취미", "생활", "휴식")
MIN_USABLE = 3  # 이보다 짧으면 활동을 권하지 않는다


# ---------- 01 실시간 잔여시간 분석 ----------
def at(day: date, hhmm: str) -> datetime:
    return datetime.combine(day, time.fromisoformat(hhmm))


def events_on(events, day):
    found = [e for e in events
             if e["date"] == day.isoformat() or str(day.weekday()) in e["days"].split(",")]
    return sorted(found, key=lambda e: (e["start_at"], e["end_at"]))


def minutes_between(a, b):
    return max(0, math.floor((b - a).total_seconds() / 60))


def analyze(events, now: datetime, day_end="23:00"):
    """지금이 빈 시간인지, 준비시간을 빼고 실제로 몇 분을 쓸 수 있는지 계산한다."""
    now = now.replace(second=0, microsecond=0)  # 화면의 시계와 같은 분 단위로 센다
    today = events_on(events, now.date())
    current, busy_until = None, now
    for e in today:  # 겹치거나 바로 이어지는 일정은 하나로 본다
        if at(now.date(), e["start_at"]) <= busy_until < at(now.date(), e["end_at"]):
            current = current or e
            busy_until = at(now.date(), e["end_at"])
    upcoming = next((e for e in today if at(now.date(), e["start_at"]) >= busy_until
                     and at(now.date(), e["start_at"]) > now), None)
    if current:
        return {"status": "busy", "current": current, "next": upcoming, "gap": 0, "prep": 0,
                "usable": 0, "until": busy_until.strftime("%H:%M"),
                "left": math.ceil((busy_until - now).total_seconds() / 60)}
    end = at(now.date(), upcoming["start_at"] if upcoming else day_end)
    gap = minutes_between(now, end)
    prep = min(gap, upcoming["prep"]) if upcoming else 0
    return {"status": "free" if gap else "over", "current": None, "next": upcoming, "gap": gap,
            "prep": prep, "usable": gap - prep, "until": end.strftime("%H:%M"), "left": gap}


# ---------- 04 개인별 시간 활용 분석 ----------
BUCKETS = ("오전", "오후", "저녁", "밤")


def bucket(hour):
    return "밤" if hour < 5 or hour >= 22 else "오전" if hour < 12 else "오후" if hour < 18 else "저녁"


def rate(rows):
    return round(100 * sum(r["completed"] for r in rows) / len(rows)) if rows else None


def pace(records, category):
    """예상보다 얼마나 더/덜 걸리는지. 기록이 3개 미만이면 보정하지 않는다."""
    r = [x["actual"] / x["planned"] for x in records
         if x["category"] == category and x["completed"] and x["planned"] and x["actual"]]
    return min(2.0, max(0.5, median(r))) if len(r) >= 3 else 1.0


def stats(records, now: datetime):
    monday = now.date() - timedelta(days=now.weekday())

    def day(r):
        return datetime.fromisoformat(r["started_at"]).date()

    week = [r for r in records if monday <= day(r) <= now.date()]
    last = [r for r in records if monday - timedelta(days=7) <= day(r) < monday]
    days = [{"label": "월화수목금토일"[i],
             "minutes": sum(r["actual"] for r in week if day(r) == monday + timedelta(days=i)),
             "today": i == now.weekday()} for i in range(7)]
    cats = {}
    for r in week:
        cats[r["category"]] = cats.get(r["category"], 0) + r["actual"]
    buckets = []
    for b in BUCKETS:
        rows = [r for r in records if bucket(datetime.fromisoformat(r["started_at"]).hour) == b]
        buckets.append({"label": b, "count": len(rows), "rate": rate(rows)})

    insights = []
    known = [b for b in buckets if b["count"] >= 3]
    if len(known) >= 2:
        best, worst = max(known, key=lambda b: b["rate"]), min(known, key=lambda b: b["rate"])
        if best["rate"] > worst["rate"]:
            insights.append(f"{best['label']}에 가장 잘 끝내요. 완료율 {best['rate']}%예요.")
            insights.append(f"{worst['label']}에는 완료율이 {worst['rate']}%라서 더 가벼운 활동을 먼저 추천해요.")
    for c in CATEGORIES:
        p = pace(records, c)
        if p >= 1.15 or p <= 0.85:
            insights.append(f"{c} 활동은 예상보다 {abs(round((p - 1) * 100))}% "
                            f"{'더' if p > 1 else '덜'} 걸려요. 추천 시간에 반영하고 있어요.")
    return {"week_minutes": sum(r["actual"] for r in week), "last_minutes": sum(r["actual"] for r in last),
            "done": sum(r["completed"] for r in week), "rate": rate(week), "total": len(records),
            "days": days, "buckets": buckets, "insights": insights,
            "categories": [{"label": k, "minutes": v} for k, v in sorted(cats.items(), key=lambda x: -x[1])],
            "recent": sorted(records, key=lambda r: r["started_at"], reverse=True)[:8]}


# ---------- 02 맞춤형 활동 추천 ----------
PLACES = ("집", "학교", "회사", "카페", "이동 중")
# 장소마다 어떤 종류의 활동이 어울리는지. 점수가 클수록 먼저 추천한다.
PLACE_FIT = {
    "집": {"건강": 14, "생활": 12, "취미": 10, "휴식": 8, "공부": 4, "과제": 4, "업무": 0},
    "학교": {"공부": 14, "과제": 14, "업무": 0, "취미": 0, "생활": 0, "휴식": 0, "건강": -12},
    "회사": {"업무": 18, "생활": 4, "공부": 2, "과제": 0, "휴식": 0, "취미": -6, "건강": -12},
    "카페": {"취미": 12, "공부": 10, "과제": 8, "업무": 8, "휴식": 4, "생활": 0, "건강": -16},
    "이동 중": {},
}
GOOD_FIT = 8  # 이 점수부터 "집에서 하기 좋아요"라고 알려 준다

# (제목, 분, 카테고리, 이동 중 가능, 필요한 에너지 1~3, 어울리는 장소. 비어 있으면 어디서나)
QUICK = (
    ("목과 어깨 스트레칭하기", 5, "휴식", 0, 1, ()),
    ("눈 감고 천천히 호흡하기", 3, "휴식", 1, 1, ()),
    ("좋아하는 음악 들으며 쉬기", 10, "휴식", 1, 1, ()),
    ("가볍게 산책하기", 15, "건강", 0, 2, ()),
    ("오늘 배운 것 세 줄로 정리하기", 5, "공부", 1, 2, ()),
    ("관심 있는 기사 하나 읽기", 10, "취미", 1, 2, ()),
    ("밀린 메시지와 메일 답장하기", 10, "생활", 1, 2, ()),
    ("책상과 가방 정리하기", 8, "생활", 0, 1, ("집", "학교", "회사")),
    ("맨몸 운동 한 세트 하기", 10, "건강", 0, 2, ("집",)),
    ("설거지나 빨래 정리하기", 10, "생활", 0, 1, ("집",)),
    ("다음 수업 범위 미리 훑어보기", 10, "공부", 0, 2, ("학교",)),
    ("오늘 수업 필기 다시 보기", 5, "공부", 0, 1, ("학교",)),
    ("오늘 할 일 세 가지 순서 정하기", 5, "업무", 0, 1, ("회사",)),
    ("다음 회의에서 물어볼 것 적기", 10, "업무", 0, 2, ("회사",)),
    ("읽던 책 이어서 읽기", 15, "취미", 0, 1, ("카페",)),
    ("이번 주 계획 적어 보기", 10, "생활", 0, 2, ("카페", "집")),
)


def doable(goal, step, place):
    """이 장소에서 할 수 있는 작업인지. 목표에 장소를 정해 두었으면 그 장소만 따른다."""
    if goal["places"]:
        return place in goal["places"].split(",")
    return bool(step["mobile"]) or place != "이동 중"


def candidates(goals, steps, records, now, usable, place, energy):
    """쓸 수 있는 시간과 장소에 맞는 활동만 남겨 점수가 높은 순으로 돌려준다."""
    if usable < MIN_USABLE:
        return []
    here = bucket(now.hour)
    moving = place == "이동 중"
    found = []

    def score(category, minutes, need):
        s, why = 25 * min(1, minutes / min(usable, 40)), []
        gap = need - energy
        s += 15 if gap == 0 else 6 if gap < 0 else -18 * gap
        if energy == 1 and need == 1:
            s += 25
            why.append("지금 컨디션에 부담이 없어요")
        past = [r for r in records if r["category"] == category
                and bucket(datetime.fromisoformat(r["started_at"]).hour) == here]
        if len(past) >= 3:
            s += (rate(past) - 50) / 4
            if rate(past) >= 70:
                why.append(f"{here} {category} 완료율이 {rate(past)}%예요")
        rated = [r["rating"] for r in records if r["category"] == category and r["rating"]]
        if len(rated) >= 3:
            s += 6 * (sum(rated) / len(rated) - 2)
        fit = PLACE_FIT[place].get(category, 0)
        s += fit
        if moving:
            why.insert(0, "이동하면서 할 수 있어요")
        elif fit >= GOOD_FIT:
            why.insert(0, f"{place}에서 하기 좋아요")
        return s, why

    for g in goals:
        todo = [s for s in sorted(steps, key=lambda s: s["position"])
                if s["goal_id"] == g["id"] and not s["done"] and doable(g, s, place)]
        if not todo:
            continue
        p = pace(records, g["category"])
        need = [max(1, math.ceil(s["minutes"] * p)) for s in todo]
        hard = g["difficulty"]
        i = next((i for i, m in enumerate(need) if m <= usable), None)
        partial = i is None
        i = 0 if partial else i
        step, minutes = todo[i], min(need[i], usable)
        s, why = score(g["category"], minutes, min(3, max(1, step["energy"] + hard - 2)))
        s += 20 + 10 * g["priority"]
        if g["due"]:
            left = (date.fromisoformat(g["due"]) - now.date()).days
            if left <= 7:
                s += 30 - 3 * max(0, left)
                why.insert(0, "마감이 지났어요" if left < 0 else "오늘이 마감이에요" if left == 0
                           else f"마감이 {left}일 남았어요")
        if g["priority"] == 3:
            why.append("중요한 목표예요")
        if partial:
            s -= 8
            why.insert(0, f"{need[i]}분짜리 작업을 {minutes}분만 먼저 해요")
        elif minutes != step["minutes"]:
            why.append(f"내 기록에 맞춰 {step['minutes']}분을 {minutes}분으로 조정했어요")
        found.append({"key": "step:" + step["id"], "step_id": step["id"], "title": step["title"],
                      "goal": g["title"], "category": g["category"], "minutes": minutes, "difficulty": hard, "priority": g["priority"], "due": g["due"],
                      "partial": partial, "score": s, "reasons": why})
    for i, (title, minutes, category, mobile, need, places) in enumerate(QUICK):
        if minutes > usable or (moving and not mobile) or (places and place not in places):
            continue
        s, why = score(category, minutes, need)
        found.append({"key": f"quick:{i}", "step_id": None, "title": title, "goal": None,
                      "category": category, "minutes": minutes, "difficulty": need, "partial": False, "score": s,
                      "reasons": why})
    for c in found:
        c["reasons"] = c["reasons"][:2] or [f"{usable}분 안에 끝낼 수 있어요" if usable <= 60 else "여유 있게 끝낼 수 있어요"]
    return sorted(found, key=lambda c: -c["score"])


EASY_MINUTES = 10


def easy_pick(goals, steps, records, now, usable, place, exclude=None):
    """부담스러울 때 권할 활동 하나. 쉬운 목표를 먼저 보고, 없으면 가벼운 기본 활동을 고른다."""
    limit = min(usable, EASY_MINUTES)
    light = [g for g in goals if g["difficulty"] <= 2]
    by_id = {g["id"]: g for g in light}
    first = {}  # 순서를 건너뛰지 않도록 목표마다 다음 작업 하나만 본다
    for s in sorted(steps, key=lambda s: s["position"]):
        if not s["done"] and s["goal_id"] in by_id and doable(by_id[s["goal_id"]], s, place):
            first.setdefault(s["goal_id"], s)
    todo = [s for s in first.values() if by_id[s["goal_id"]]["difficulty"] == 1 or s["energy"] <= 2]
    options = [c for c in candidates(light, todo, records, now, limit, place, 1) if c["key"] != exclude]
    mine = [c for c in options if c["step_id"]]
    rest = [c for c in options if not c["step_id"] and c["difficulty"] == 1]
    pick = min(mine, key=lambda c: (c["difficulty"], -c["score"])) if mine else rest[0] if rest else None
    if pick and pick["partial"]:
        pick["reasons"] = [f"끝까지 안 해도 돼요. {pick['minutes']}분만 해 보세요"]
    return pick


# ---------- 하루 할당량과 스탬프 ----------
def count_done(records, steps, day):
    """그날 끝낸 활동 수. 타이머로 끝낸 작업과 목표에서 바로 체크한 작업을 겹치지 않게 센다."""
    done = [r for r in records if r["completed"] and r["started_at"][:10] == day]
    timed = {r["step_id"] for r in done}
    return len(done) + sum(1 for s in steps if s["done"] and s["done_on"] == day and s["id"] not in timed)


PUZZLE_SIZE = 31  # 스탬프 몇 개로 퍼즐 하나를 완성하는지. 화면의 그림도 31조각이다


def streak(stamped, today: date):
    """이어지고 있는 연속 일수. 오늘 아직 못 채웠어도 어제까지의 기록은 살아 있다."""
    day = today if today.isoformat() in stamped else today - timedelta(days=1)
    n = 0
    while day.isoformat() in stamped:
        n, day = n + 1, day - timedelta(days=1)
    return n


# ---------- 미룰 때 건네는 말 ----------
# any는 어느 상황에서나 섞여 나온다. 멘트는 여기에 한 줄씩 더하거나 고치면 된다.
NUDGES = {
    "carrot": {
        "any": (
            "나는 네가 끝내 웃었으면 좋겠어.",
            "꿈꾸는 것을 포기하지 말자.",
            "느려도 괜찮아. 멈추지만 않으면 돼.",
            "너는 생각보다 훨씬 잘하고 있어.",
            "오늘의 작은 한 걸음을 내일의 네가 고마워할 거야.",
            "완벽하지 않아도 돼. 해 보는 것만으로 충분히 멋져.",
        ),
        "idle": (
            "아직 시작 전이어도 괜찮아요. 딱 5분만 해도 오늘의 조각이 하나 생겨요.",
            "시작이 제일 어려운 법이에요. 첫 줄만 같이 해 볼까요?",
            "지금까지 쉬었다면 충전은 끝났어요. 가볍게 하나만 해 봐요.",
            "늦은 시작은 없어요. 지금이 딱 좋은 때예요.",
            "준비가 다 안 됐어도 괜찮아요. 하다 보면 마음이 따라와요.",
            "잘하려고 하지 말고 일단 펼쳐만 볼까요?",
        ),
        "skip": (
            "딱 맞는 활동을 찾고 있군요. 고민되면 제일 쉬운 것부터 해도 좋아요.",
            "꼼꼼하게 고르는 모습도 좋아요. 이번엔 끌리는 걸로 하나만 해 볼까요?",
            "마음이 안 가는 날도 있죠. 그럴 땐 가장 짧은 걸 골라 봐요.",
            "어떤 걸 골라도 잘한 선택이에요. 편하게 하나만 집어 보세요.",
            "고르기 어려우면 제가 하나 골라 드릴게요. 아래 활동은 어때요?",
        ),
        "quit": (
            "시작한 것만으로도 잘했어요. 조금 쉬었다가 더 가벼운 걸로 이어 가요.",
            "오늘은 여기까지도 충분히 애썼어요. 작은 것 하나로 기분 좋게 마무리해 볼까요?",
            "멈춰도 괜찮아요. 다시 시작할 수 있다는 게 중요해요.",
            "해 본 만큼은 이미 내 것이에요. 숨 한번 고르고 다시 가요.",
            "잘 안되는 날도 있어요. 그런 날 해낸 작은 하나가 더 값져요.",
        ),
        "heavy": (
            "솔직하게 말해 줘서 고마워요. 부담은 덜고 작은 것부터 해요.",
            "컨디션에 맞추는 것도 실력이에요. 쉬운 걸로 바꿔 볼게요.",
            "무거우면 나눠 들면 돼요. 오늘은 한 조각만 해요.",
            "다 하지 않아도 괜찮아요. 할 수 있는 만큼만 해 봐요.",
            "마음이 힘든 날엔 쉬운 것 하나면 충분해요.",
        ),
    },
    "stick": {
        "any": (
            "정신 차리고 하자.",
            "하면 안 되는 건 없어.",
            "그냥 하자.",
            "핑계는 그만. 지금 하자.",
            "생각은 충분히 했어. 이제 움직여.",
            "할 거면 지금 해. 나중은 안 와.",
        ),
        "idle": (
            "하기 싫어? 그럼 왜 앉아 있어? 나와.",
            "추천을 받고 {waited}분이 지났어요. 쓸 수 있는 시간은 이제 {usable}이에요. 지금 시작하세요.",
            "기다린다고 할 일이 줄지는 않아요. 하나만 끝내세요.",
            "계획만으로는 아무것도 끝나지 않아요. 남은 {usable}을 그냥 보낼 건가요?",
            "하고 싶어질 때를 기다리면 오늘은 끝나요. 일단 시작하세요.",
            "{waited}분이면 벌써 하나는 끝냈을 시간이에요. 지금부터라도 하세요.",
        ),
        "skip": (
            "하기 싫어? 그럼 왜 앉아 있어? 나와.",
            "벌써 여러 번 넘겼어요. 고르는 동안에도 시간은 줄어요. 하나로 정하세요.",
            "완벽한 활동은 없어요. 지금 보이는 걸로 시작하세요.",
            "뭘 할지가 문제가 아니라 안 하는 게 문제예요. 아무거나 하나 하세요.",
            "더 넘겨도 쉬운 답은 안 나와요. 여기서 고르세요.",
        ),
        "quit": (
            "중간에 멈췄네요. 여기서 끝내면 이 활동은 미완료예요. 더 짧은 것 하나는 끝내세요.",
            "멈추는 게 버릇이 되면 목표는 그대로 남아요. 작은 것 하나로 만회하세요.",
            "여기서 그만두면 내일 똑같은 걸 또 해야 해요.",
            "힘든 건 알겠어요. 그래도 끝까지 한 사람만 결과를 가져가요.",
            "시작했으면 끝을 봐야죠. 5분만 더 버티세요.",
        ),
        "heavy": (
            "부담스러울 수 있어요. 그래도 0개와 1개는 달라요. 쉬운 것 하나는 하세요.",
            "어려우면 줄이면 돼요. 안 하는 것만 고르지 마세요.",
            "미루면 부담은 더 커져요. 지금 조금이라도 덜어 내세요.",
            "다 하라는 게 아니에요. 하나만 하라는 거예요.",
            "부담스러운 건 아직 시작을 안 해서예요. 5분만 해 보세요.",
        ),
    },
}


def pick_line(tone, reason, recent=()):
    """최근에 나온 말을 피해 하나를 무작위로 고른다. (번호, 멘트)를 돌려준다."""
    pool = [(f"{tone}:{group}:{i}", line) for group in (reason, "any")
            for i, line in enumerate(NUDGES[tone][group])]
    return random.choice([x for x in pool if x[0] not in recent] or pool)


def spell(minutes):
    h, m = divmod(minutes, 60)
    return f"{h}시간" * bool(h) + " " * bool(h and m) + f"{m}분" * bool(m or not h)


def nudge(tone, reason, recent, waited, usable, left, run, goals, today: date):
    """성향에 맞는 한마디와, 실제 기록에 근거한 덧붙임 한 줄."""
    line_id, line = pick_line(tone, reason, recent)
    text = line.format(waited=waited, usable=spell(usable))
    due = sorted((g["due"], g["title"]) for g in goals if g["due"] and g["open"])
    days = (date.fromisoformat(due[0][0]) - today).days if due else None
    if tone == "stick":
        if days is not None and days <= 3:
            when = "이미 지났어요" if days < 0 else "오늘이에요" if days == 0 else f"{days}일 남았어요"
            fact = f"'{due[0][1]}' 마감이 {when}."
        elif run:
            fact = f"오늘 {left}개를 못 채우면 {run}일 연속 기록이 끊겨요."
        else:
            fact = f"오늘 할당량까지 {left}개 남았어요."
    else:
        fact = f"오늘 {left}개만 더 하면 {run + 1}일 연속이에요." if run else f"{left}개만 더 하면 오늘의 스탬프를 받아요."
    return {"id": line_id, "message": text, "fact": fact}


# ---------- 03 목표 세분화 ----------
UNIT_MINUTES = {"개": 0.7, "페이지": 3, "문제": 4, "강": 30, "챕터": 40, "분": 1}
TEMPLATES = {
    "공부": [("목차 훑고 오늘 볼 범위 정하기", 5, 1, 1), ("핵심 개념 세 개 읽고 표시하기", 15, 1, 2),
           ("표시한 개념을 내 말로 정리하기", 15, 0, 3), ("예제 문제 풀어 보기", 15, 0, 3),
           ("틀린 부분만 다시 보기", 10, 1, 2)],
    "과제": [("요구사항 읽고 할 일 적기", 5, 1, 1), ("참고 자료 세 개 찾기", 10, 1, 2), ("개요 잡기", 10, 0, 3),
           ("앞부분 초안 쓰기", 20, 0, 3), ("뒷부분 초안 쓰기", 20, 0, 3), ("검토하고 제출 준비하기", 10, 0, 2)],
    "업무": [("필요한 결과물 한 줄로 적기", 5, 1, 1), ("관련 자료 모으기", 10, 1, 2), ("초안 만들기", 20, 0, 3),
           ("다듬고 공유하기", 10, 0, 2)],
    "건강": [("운동복과 물 준비하기", 3, 0, 1), ("준비 운동하기", 5, 0, 1), ("본 운동하기", 20, 0, 3),
           ("마무리 스트레칭하기", 5, 0, 1)],
}
DEFAULT_TEMPLATE = [("필요한 것 적어 보기", 5, 1, 1), ("준비물 챙기기", 5, 0, 1), ("첫 부분 해 보기", 15, 0, 2),
                    ("이어서 마무리하기", 15, 0, 2), ("결과 확인하고 정리하기", 5, 1, 1)]


def split_goal(title, category, piece, amount=None, unit=None):
    """목표를 piece분 이내의 작은 작업으로 나눈다."""
    def step(t, m, mobile, energy):
        return {"title": t, "minutes": max(1, math.ceil(m)), "mobile": mobile, "energy": energy}

    if amount and unit in UNIT_MINUTES:
        each = UNIT_MINUTES[unit]
        mobile = int(unit in ("개", "페이지", "강"))
        if each > piece:  # 한 단위가 한 조각보다 크면 단위 자체를 나눈다
            parts = math.ceil(each / piece)
            return [step(f"{title} {n}{unit} ({k}/{parts})", each / parts, mobile, 2)
                    for n in range(1, amount + 1) for k in range(1, parts + 1)]
        size = max(1, int(piece / each))
        out = []
        for a in range(1, amount + 1, size):
            b = min(amount, a + size - 1)
            out.append(step(f"{title} {a}{unit}" if a == b else f"{title} {a}~{b}{unit}",
                            (b - a + 1) * each, mobile, 2))
        return out
    out = []
    for t, m, mobile, energy in TEMPLATES.get(category, DEFAULT_TEMPLATE):
        parts = math.ceil(m / piece)
        out += [step(t if parts == 1 else f"{t} ({k}/{parts})", m / parts, mobile, energy)
                for k in range(1, parts + 1)]
    return out
