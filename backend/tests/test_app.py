"""실행: backend 폴더에서  python -m unittest discover tests"""
import json
import os
import sys
import tempfile
import unittest
from datetime import datetime
from pathlib import Path
from unittest.mock import patch

import httpx

sys.path.insert(0, str(Path(__file__).parents[1]))
tmp = tempfile.TemporaryDirectory(ignore_cleanup_errors=True)
os.environ["TIMEPIECE_DB"] = str(Path(tmp.name) / "test.db")
os.environ["SUPABASE_URL"] = os.environ["OPENAI_API_KEY"] = os.environ["ANTHROPIC_API_KEY"] = os.environ["ANTHROPIC_AUTH_TOKEN"] = ""
os.environ["TIMEPIECE_AI"] = "off"

from fastapi.testclient import TestClient  # noqa: E402

import ai  # noqa: E402
import engine  # noqa: E402
import main  # noqa: E402
import store  # noqa: E402

NOW = datetime(2026, 12, 28, 12, 48)  # 월요일


def ev(a, b, prep=10, **k):
    return {"id": a, "title": a, "date": None, "days": "0", "start_at": a, "end_at": b, "place": "", "prep": prep, **k}


class Engine(unittest.TestCase):
    def test_gap_minus_prep(self):
        r = engine.analyze([ev("13:30", "15:00", 12)], NOW)
        self.assertEqual((r["status"], r["gap"], r["prep"], r["usable"]), ("free", 42, 12, 30))

    def test_seconds_match_clock(self):
        self.assertEqual(engine.analyze([ev("13:30", "15:00")], NOW.replace(second=59))["gap"], 42)

    def test_busy_merges_overlaps(self):
        r = engine.analyze([ev("12:00", "13:00"), ev("12:30", "14:00"), ev("14:00", "15:00"), ev("16:00", "17:00")], NOW)
        self.assertEqual((r["status"], r["until"], r["next"]["start_at"]), ("busy", "15:00", "16:00"))

    def test_boundaries(self):
        self.assertEqual(engine.analyze([ev("12:00", "12:48")], NOW)["status"], "free")
        self.assertEqual(engine.analyze([ev("12:48", "13:00")], NOW)["status"], "busy")
        self.assertEqual(engine.analyze([ev("12:50", "13:00")], NOW)["usable"], 0)
        self.assertEqual(engine.analyze([], NOW, "12:00")["status"], "over")

    def test_only_today(self):
        self.assertIsNone(engine.analyze([ev("13:00", "14:00", days="1")], NOW)["next"])
        self.assertIsNotNone(engine.analyze([ev("13:00", "14:00", days="", date="2026-12-28")], NOW)["next"])

    def test_split_covers_everything(self):
        s = engine.split_goal("영단어", "공부", 15, 50, "개")
        self.assertEqual(s[0]["title"], "영단어 1~21개")
        self.assertTrue(s[-1]["title"].endswith("50개"))
        for unit in engine.UNIT_MINUTES:
            for piece in (5, 7, 15, 60):
                self.assertTrue(all(1 <= x["minutes"] <= piece for x in engine.split_goal("t", "공부", piece, 9, unit)))
        for c in engine.CATEGORIES:
            self.assertTrue(all(x["minutes"] <= 5 for x in engine.split_goal("t", c, 5)))

    def test_candidates_fit(self):
        goal = {"id": "g", "title": "G", "category": "과제", "priority": 3, "difficulty": 2, "places": "", "due": "2026-12-28"}
        step = {"id": "s", "goal_id": "g", "position": 0, "title": "S", "minutes": 40, "mobile": 0, "energy": 2, "done": 0}
        r = engine.candidates([goal], [step], [], NOW, 20, "집", 2)
        self.assertEqual((r[0]["title"], r[0]["minutes"], r[0]["partial"]), ("S", 20, True))
        moving = engine.candidates([goal], [step], [], NOW, 20, "이동 중", 2)
        self.assertNotIn("S", [x["title"] for x in moving])
        self.assertEqual(engine.candidates([goal], [step], [], NOW, 2, "집", 2), [])

    def test_places(self):
        def goal(i, category, priority=2, due=None, places=""):
            return {"id": i, "title": i, "category": category, "priority": priority, "difficulty": 2, "due": due, "places": places}

        def step(i, mobile=0):
            return {"id": "s" + i, "goal_id": i, "position": 0, "title": i, "minutes": 15, "mobile": mobile, "energy": 2, "done": 0}

        def titles(goals, place):
            return [c["title"] for c in engine.candidates(goals, [step(g["id"]) for g in goals], [], NOW, 30, place, 2)]
        goals = [goal("운동", "건강"), goal("전공", "공부"), goal("보고서", "업무"), goal("독서", "취미")]
        self.assertEqual([titles(goals, p)[0] for p in ("집", "학교", "회사", "카페")], ["운동", "전공", "보고서", "독서"])
        for p in engine.PLACES:  # 할 일이 없어도 장소마다 할 것이 있다
            self.assertTrue(titles([], p))
        self.assertIn("회사에서 하기 좋아요", engine.candidates(goals, [step("보고서")], [], NOW, 30, "회사", 2)[0]["reasons"])
        # 급한 마감은 장소보다 먼저, 정해 둔 장소가 아니면 추천하지 않는다
        self.assertEqual(titles([goal("전공", "공부"), goal("보고서", "업무", due="2026-12-28")], "학교")[0], "보고서")
        only = [goal("헬스", "건강", 3, "2026-12-28", "집")]
        self.assertEqual(titles(only, "집")[0], "헬스")
        self.assertNotIn("헬스", titles(only, "학교"))
        self.assertIsNone(engine.easy_pick(only, [step("헬스")], [], NOW, 30, "회사")["goal"])
        self.assertIn("듣기", titles([goal("듣기", "공부", places="이동 중")], "이동 중"))

    def test_lines(self):
        for tone, groups in engine.NUDGES.items():
            for reason in ("idle", "skip", "quit", "heavy"):
                size, seen = len(groups[reason]) + len(groups["any"]), []
                self.assertGreaterEqual(size, 11)
                for _ in range(size):  # 다 나올 때까지 겹치지 않는다
                    i, line = engine.pick_line(tone, reason, seen)
                    self.assertNotIn(i, seen)
                    self.assertNotIn("{", line.format(waited=12, usable="30분"))
                    seen.append(i)
                engine.pick_line(tone, reason, seen)

    def test_pace_learns(self):
        r = {"category": "과제", "completed": 1, "planned": 10, "actual": 15}
        self.assertEqual(engine.pace([r] * 2, "과제"), 1)
        self.assertEqual(engine.pace([r] * 3, "과제"), 1.5)


class Api(unittest.TestCase):
    def setUp(self):
        self.ctx = TestClient(main.app)
        self.c = self.ctx.__enter__()
        self.addCleanup(self.ctx.__exit__, None, None, None)
        self.c.delete("/api/data")

    def state(self):
        return self.c.get("/api/state", params={"now": NOW.isoformat()}).json()

    def test_full_flow(self):
        self.assertEqual(self.c.post("/api/sample", params={"now": NOW.isoformat()}).status_code, 204)
        self.assertEqual(self.c.post("/api/sample", params={"now": NOW.isoformat()}).status_code, 409)
        self.assertEqual(self.state()["analysis"]["status"], "busy")
        items = self.c.post("/api/recommend", json={"now": "2026-12-28T12:50:00"}).json()
        self.assertEqual(items["usable"], 28)
        self.assertTrue(all(i["minutes"] <= 28 for i in items["items"]))
        pick = next(i for i in items["items"] if i["step_id"])
        r = self.c.post("/api/records", json={"title": pick["title"], "category": pick["category"], "step_id": pick["step_id"],
                        "planned": pick["minutes"], "actual": 9, "completed": True, "rating": 3, "started_at": NOW.isoformat(), "now": NOW.isoformat()})
        self.assertEqual(r.status_code, 201)
        done = [s for g in self.state()["goals"] for s in g["steps"] if s["done"]]
        self.assertEqual([s["id"] for s in done], [pick["step_id"]])

    def test_partial_keeps_rest(self):
        g = self.c.post("/api/goals", json={"title": "x", "piece": 5}).json()["goal"]
        s = self.c.post(f"/api/goals/{g['id']}/steps", json={"title": "긴 작업", "minutes": 40}).json()
        body = {"title": "긴 작업", "category": "공부", "step_id": s["id"], "planned": 15, "actual": 15, "partial": True,
                "completed": True, "started_at": NOW.isoformat(), "now": NOW.isoformat()}
        self.c.post("/api/records", json=body)
        left = next(x for x in self.state()["goals"][0]["steps"] if x["id"] == s["id"])
        self.assertEqual((left["minutes"], left["done"]), (25, 0))
        self.assertEqual(self.c.delete(f"/api/goals/{g['id']}").status_code, 204)
        self.assertEqual(main.db.list("steps"), [])

    def test_stamp_flow(self):
        now = NOW.isoformat()
        conf = {"name": "유림", "tone": "stick", "quota": 2, "now": now}
        self.assertEqual(self.state()["settings"]["tone"], "")
        self.assertEqual(self.c.put("/api/settings", json={**conf, "name": " "}).status_code, 422)
        self.assertFalse(self.c.put("/api/settings", json=conf).json()["earned"])
        self.c.post("/api/goals", json={"title": "x"})
        a, b = [s["id"] for s in self.state()["goals"][0]["steps"]][:2]
        check = lambda i, done: self.c.patch(f"/api/steps/{i}", json={"done": done, "now": now}).json()  # noqa: E731
        self.assertFalse(check(a, True)["earned"])
        r = {"title": "t", "category": "공부", "step_id": a, "planned": 5, "actual": 5, "completed": True,
             "started_at": now, "now": now}
        self.assertEqual(self.c.post("/api/records", json=r).json()["count"], 1)  # 같은 작업은 한 번만
        p = check(b, True)
        self.assertEqual((p["earned"], p["count"], p["streak"], p["total"]), (True, 2, 1, 1))
        self.assertFalse(check(b, True)["earned"])
        cal = self.c.get("/api/calendar", params={"month": "2026-12"}).json()
        self.assertEqual((len(cal["stamps"]), len(cal["items"])), (1, 2))
        self.assertFalse(check(b, False)["stamped"])
        self.assertTrue(self.c.put("/api/settings", json={**conf, "quota": 1}).json()["earned"])
        self.c.put("/api/settings", json={**conf, "quota": 5})
        self.assertTrue(self.state()["progress"]["stamped"])  # 나중에 할당량을 올려도 받은 스탬프는 남는다

    def test_puzzle_rewards(self):
        put = lambda n, t="운동화": self.c.put(f"/api/rewards/{n}", json={"title": t}).status_code  # noqa: E731
        claim = lambda n: self.c.post(f"/api/rewards/{n}/claim").status_code  # noqa: E731
        self.assertEqual((put(1), put(2), put(0), put(1, " "), claim(1)), (204, 409, 409, 422, 409))
        main.db.insert("stamps", [{"id": f"2026-10-{d:02}", "count": 1, "quota": 1} for d in range(1, 31)])
        self.assertEqual((claim(1), put(2)), (409, 409))  # 30개로는 아직
        p = self.c.put("/api/settings", json={"name": "a", "tone": "carrot", "quota": 1, "now": NOW.isoformat()}).json()
        self.assertEqual((p["total"], p["size"]), (30, 31))
        main.db.insert("stamps", [{"id": "2026-10-31", "count": 1, "quota": 1}])
        self.assertEqual((put(1, "여행"), claim(1), put(1), put(2)), (204, 204, 409, 204))
        self.assertEqual({r["id"]: (r["title"], r["claimed"]) for r in self.state()["rewards"]}, {"1": ("여행", 1), "2": ("운동화", 0)})
        self.c.delete("/api/data")
        self.assertEqual(self.state()["rewards"], [])

    def test_nudge(self):
        now = NOW.replace(hour=11).isoformat()
        for title, d in (("어려운 목표", 3), ("쉬운 목표", 1)):
            self.c.post("/api/goals", json={"title": title, "difficulty": d, "due": "2026-12-29"})
        ask = lambda **k: self.c.post("/api/nudge", json={"now": now, "minutes": 30, "reason": "idle", "waited": 12, **k}).json()  # noqa: E731
        r = ask()
        self.assertEqual((r["easy"]["goal"], r["easy"]["difficulty"]), ("쉬운 목표", 1))
        self.assertLessEqual(r["easy"]["minutes"], 10)
        self.assertIn("스탬프", r["fact"])
        self.assertIsNone(ask(exclude=r["easy"]["key"])["easy"]["goal"])
        self.c.put("/api/settings", json={"name": "a", "tone": "stick", "quota": 3, "now": now})
        r = ask()
        self.assertTrue(r["id"].startswith("stick:"))
        self.assertIn("1일 남았어요", r["fact"])
        self.assertIsNone(ask(minutes=2)["easy"])
        easy = next(g for g in self.state()["goals"] if g["title"] == "쉬운 목표")
        self.assertEqual(self.c.post("/api/goals", json={"title": "헬스", "places": ["집", "카페"]}).status_code, 201)
        self.assertEqual(next(g for g in self.state()["goals"] if g["title"] == "헬스")["places"], "집,카페")
        edit = {"title": "바꾼 목표", "category": "업무", "priority": 1, "difficulty": 3, "due": None}
        self.assertEqual(self.c.put(f"/api/goals/{easy['id']}", json=edit).status_code, 204)
        self.assertEqual(self.c.put("/api/goals/none", json=edit).status_code, 404)
        self.assertEqual(self.c.put(f"/api/goals/{easy['id']}", json={**edit, "title": " "}).status_code, 422)
        step = easy["steps"][0]
        self.assertEqual(self.c.put(f"/api/steps/{step['id']}", json={"title": "바꾼 작업", "minutes": 7}).status_code, 204)
        new = next(g for g in self.state()["goals"] if g["id"] == easy["id"])
        self.assertEqual({k: new[k] for k in edit}, edit)
        self.assertEqual((new["steps"][0]["title"], new["steps"][0]["minutes"], len(new["steps"])), ("바꾼 작업", 7, len(easy["steps"])))
        self.assertIsNone(ask()["easy"]["goal"])  # 어려운 목표만 남으면 가벼운 활동을 권한다

    def test_validation(self):
        base = {"title": "a", "start_at": "10:00", "end_at": "11:00", "days": [0]}
        self.assertEqual(self.c.post("/api/events", json=base).status_code, 201)
        for bad in ({"end_at": "09:00"}, {"days": []}, {"date": "2026-12-28"}, {"title": "  "}, {"start_at": "25:00"}):
            self.assertEqual(self.c.post("/api/events", json={**base, **bad}).status_code, 422, bad)
        once = self.c.post("/api/events", json={**base, "days": [], "date": "2026-12-28"})  # 하루만 있는 일정
        self.assertEqual((once.status_code, once.json()["date"]), (201, "2026-12-28"))
        self.assertEqual(self.c.delete("/api/events/none").status_code, 404)

    def test_ai_failure_falls_back(self):
        with patch.object(ai, "enabled", return_value=True), patch.object(ai, "_ask", side_effect=ai.AIError("실패.")):
            g = self.c.post("/api/goals", json={"title": "x"}).json()
            self.assertEqual(g["goal"]["source"], "rule")
            self.assertIn("실패", g["notice"])
            r = self.c.post("/api/recommend", json={"now": NOW.isoformat(), "use_ai": True}).json()
            self.assertEqual(r["source"], "rule")
            self.assertTrue(r["items"])

    def test_ai_limit(self):
        with patch.dict(os.environ, {"TIMEPIECE_AI_LIMIT": "2", "OPENAI_API_KEY": "x"}), \
                patch.object(ai, "_calls", iter(range(1, 9))), patch.object(ai, "_ask_openai", return_value="ok") as sent:
            self.assertEqual([ai._ask("", {}, None) for _ in range(2)], ["ok", "ok"])
            self.assertRaises(ai.AIError, ai._ask, "", {}, None)
            self.assertEqual(sent.call_count, 2)

    def test_ai_output_is_checked(self):
        picks = ai.Picks(items=[ai.Pick(key="nope", title="a", minutes=5, category="공부", reason="r"),
                                ai.Pick(key=None, title="b", minutes=99, category="공부", reason="r"),
                                ai.Pick(key="quick:0", title="c", minutes=99, category="공부", reason="맞춤")])
        with patch.object(ai, "_ask", return_value=picks):
            r = self.c.post("/api/recommend", json={"now": NOW.isoformat(), "minutes": 10, "use_ai": True}).json()
        self.assertEqual([(i["key"], i["minutes"], i["reasons"]) for i in r["items"]], [("quick:0", 5, ["맞춤"])])


    def test_scan(self):
        photo = {"image": "data:image/jpeg;base64,AAAA"}
        self.assertEqual(self.c.post("/api/events/scan", json=photo).status_code, 409)  # AI가 없을 때

        def slot(title, days, a, b, place=""):
            return ai.Slot(title=title, days=days, start_at=a, end_at=b, place=place)
        slots = ai.Slots(events=[slot("수학", [2], "9:00", "10:30", "301호"), slot("수학", [0, 9], "09:00", "10:30", "301호"),
                                 slot("거꾸로", [0], "11:00", "10:00"), slot("이상한 시간", [0], "25:00", "26:00"),
                                 slot("요일 없음", [], "09:00", "10:00"), slot(" ", [0], "09:00", "10:00")])
        with patch.object(ai, "enabled", return_value=True), patch.object(ai, "_ask", return_value=slots) as asked:
            found = self.c.post("/api/events/scan", json=photo).json()["events"]
            self.assertEqual(asked.call_args.args[3], photo["image"])
            self.assertEqual(self.c.post("/api/events/scan", json={"image": "https://x/y.png"}).status_code, 422)
            asked.return_value = ai.Slots(events=[])
            r = self.c.post("/api/events/scan", json=photo)
            self.assertEqual((r.status_code, "찾지 못했어요" in r.json()["detail"]), (422, True))
        self.assertEqual(found, [{"title": "수학", "start_at": "09:00", "end_at": "10:30", "place": "301호", "days": [0, 2]}])
        self.assertEqual(self.state()["events"], [])  # 확인하기 전에는 저장하지 않는다
        bad = {**found[0], "end_at": "08:00"}
        self.assertEqual(self.c.post("/api/events/batch", json=[found[0], bad]).status_code, 422)
        self.assertEqual(self.state()["events"], [])
        self.assertEqual(self.c.post("/api/events/batch", json=[{**found[0], "prep": 5}]).status_code, 201)
        self.assertEqual([(e["title"], e["days"], e["prep"]) for e in self.state()["events"]], [("수학", "0,2", 5)])


class ClaudeRequest(unittest.TestCase):
    def test_request_shape(self):
        """실제 호출 없이, SDK가 보내는 요청과 응답 해석을 확인한다."""
        import anthropic
        import httpx2
        seen = {}

        def reply(req):
            seen.update(json.loads(req.content), beta=req.headers["anthropic-beta"])
            text = json.dumps({"steps": [{"title": "읽기", "minutes": 99, "can_do_while_moving": True, "energy": 9}]})
            return httpx2.Response(200, json={"id": "m", "type": "message", "role": "assistant", "model": ai.MODEL,
                                   "content": [{"type": "text", "text": text}], "stop_reason": "end_turn",
                                   "stop_sequence": None, "usage": {"input_tokens": 1, "output_tokens": 1}})
        fake = anthropic.Anthropic(api_key="x", http_client=anthropic.DefaultHttpxClient(transport=httpx2.MockTransport(reply)))
        with patch.object(ai, "_client", fake):
            steps = ai.split("목표", "공부", 15, None, None, None)
        self.assertEqual(steps, [{"title": "읽기", "minutes": 15, "mobile": 1, "energy": 3}])
        self.assertEqual((seen["model"], seen["fallbacks"], seen["output_config"]["effort"]), ("claude-opus-5-6", "default", "low"))
        self.assertEqual(seen["output_config"]["format"]["type"], "json_schema")
        self.assertIn("server-side-fallback-2026-07-01", seen["beta"])
        with patch.object(ai, "_client", fake):
            ai._ask_claude("s", {}, ai.Steps, "data:image/png;base64,AAAA")
        self.assertEqual(seen["messages"][0]["content"][0]["source"], {"type": "base64", "media_type": "image/png", "data": "AAAA"})


class Gate(unittest.TestCase):
    def test_lock(self):
        from fastapi import FastAPI

        import gate
        app = FastAPI()
        app.get("/api/x")(lambda: "secret")
        gate.lock(app, "abc123")
        c = TestClient(app, base_url="https://t")
        self.assertEqual(c.get("/api/x").status_code, 401)
        for path in ("/", "/docs", "/openapi.json"):
            self.assertIn("접속 코드", c.get(path).text)
        for bad in ({"code": "틀림"}, {}, [], {"code": None}):
            self.assertEqual(c.post("/share-login", json=bad).status_code, 401)
        self.assertEqual(c.get("/api/x", headers={"cookie": "tp_session=x"}).status_code, 401)
        r = c.post("/share-login", json={"code": "abc123"})
        self.assertEqual(r.status_code, 204)
        self.assertTrue(all(w in r.headers["set-cookie"] for w in ("HttpOnly", "Secure")))
        self.assertEqual(c.get("/api/x").json(), "secret")
        other = TestClient(app, base_url="https://t")
        for _ in range(6):
            other.post("/share-login", json={"code": "x"})
        self.assertEqual(other.post("/share-login", json={"code": "abc123"}).status_code, 429)


class Visitors(unittest.TestCase):
    def test_each_friend_has_own_data(self):
        """실제 앱을 공유 모드로 따로 띄워, 두 사람의 데이터가 섞이지 않는지 본다."""
        import subprocess
        code = """
import main
from fastapi.testclient import TestClient
with TestClient(main.app, base_url='https://t') as a:
    b = TestClient(main.app, base_url='https://t')
    now = {'now': '2026-12-28T12:00:00'}
    assert a.get('/api/state', params=now).status_code == 401
    for c in (a, b):
        assert c.post('/share-login', json={'code': 'k'}).status_code == 204
    assert a.post('/api/goals', json={'title': '비밀 목표'}).status_code == 201
    assert len(a.get('/api/state', params=now).json()['goals']) == 1
    s = b.get('/api/state', params=now).json()
    assert s['goals'] == [] and s['ai'] is False
    b.delete('/api/data')
    assert len(a.get('/api/state', params=now).json()['goals']) == 1
"""
        with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as d:
            r = subprocess.run([sys.executable, "-B", "-c", code], cwd=Path(__file__).parents[1], capture_output=True, text=True,
                               env={**os.environ, "TIMEPIECE_VISITORS": d, "TIMEPIECE_SHARE_CODE": "k"})
            self.assertEqual(r.returncode, 0, r.stderr)
            self.assertEqual(len(list(Path(d).glob("*.db"))), 2)


class Upgrade(unittest.TestCase):
    def test_old_database_keeps_data(self):
        import sqlite3
        path = Path(tmp.name) / "old.db"
        with sqlite3.connect(path) as d:
            d.execute("create table goals (id text primary key, title text not null, category text not null, "
                      "priority integer not null default 2, due text, source text not null default 'rule', created_at text not null)")
            d.execute("insert into goals values ('g','옛 목표','공부',2,null,'rule','2026')")
        d.close()
        for _ in range(2):
            s = store.SqliteStore(path)
        self.assertEqual([(g["title"], g["difficulty"]) for g in s.list("goals")], [("옛 목표", 2)])

    def test_streak(self):
        t = NOW.date()
        self.assertEqual(engine.streak({"2026-12-27", "2026-12-26", "2026-12-24"}, t), 2)
        self.assertEqual(engine.streak({"2026-12-28", "2026-12-27"}, t), 2)
        self.assertEqual(engine.streak({"2026-12-26"}, t), 0)


class OpenAIRequest(unittest.TestCase):
    def ask(self, code, body, image=None):
        def reply(req):
            self.seen = json.loads(req.content)
            return httpx.Response(code, json=body)
        with patch.dict(os.environ, {"OPENAI_API_KEY": "x"}):
            return ai._ask_openai("s", {}, ai.Steps, httpx.MockTransport(reply), image)

    def test_request_and_errors(self):
        text = json.dumps({"steps": [{"title": "읽기", "minutes": 5, "can_do_while_moving": True, "energy": 1}]})
        out = [{"type": "reasoning"}, {"type": "message", "content": [{"type": "output_text", "text": text}]}]
        self.assertEqual(self.ask(200, {"status": "completed", "output": out}).steps[0].title, "읽기")
        self.assertFalse(self.seen["store"])
        self.assertEqual(self.seen["input"], "{}")
        self.ask(200, {"status": "completed", "output": out}, "data:image/png;base64,AAAA")
        self.assertEqual(self.seen["input"][0]["content"][1]["image_url"], "data:image/png;base64,AAAA")
        self.assertFalse(self.seen["text"]["format"]["schema"]["additionalProperties"])
        for code, body in ((401, {}), (429, {}), (500, {}), (200, {}), (200, {"status": "incomplete", "output": out})):
            with self.assertRaises(ai.AIError):
                self.ask(code, body)


class Supabase(unittest.TestCase):
    def test_requests(self):
        log = []

        def reply(req):
            log.append((req.method, req.url.path, dict(req.url.params), req.headers.get("authorization")))
            if req.method == "GET":
                n = 1000 if req.url.params["offset"] == "0" else 2
                return httpx.Response(200, json=[{"id": str(i)} for i in range(n)])
            return httpx.Response(200, json=[{"id": "a"}])
        s = store.SupabaseStore("https://x.supabase.co/", "sb_secret_x", httpx.MockTransport(reply))
        self.assertEqual(len(s.list("events")), 1002)
        self.assertTrue(s.update("steps", "a", {"done": 1}))
        self.assertTrue(s.delete("goals", "a"))
        self.assertEqual(log[-1], ("DELETE", "/rest/v1/goals", {"id": "eq.a"}, None))


if __name__ == "__main__":
    unittest.main()
