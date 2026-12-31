"""데이터 저장소. 기본은 SQLite, SUPABASE_URL/KEY가 있으면 Supabase를 쓴다."""
import os
import sqlite3
import threading
from contextlib import closing
from pathlib import Path

import httpx

import gate

TABLES = ("events", "goals", "steps", "records", "settings", "stamps", "rewards")
HERE = Path(__file__).parent
ADDED = (("goals", "difficulty", "integer not null default 2"), ("steps", "done_on", "text"),
         ("goals", "places", "text not null default ''"),
         ("settings", "tone", "text not null default ''"), ("settings", "quota", "integer not null default 3"))


class SqliteStore:
    kind = "sqlite"

    def __init__(self, path):
        self.path = str(path)
        schema = (HERE / "schema.sql").read_text(encoding="utf-8").split("-- 서버의")[0]
        with closing(self._open()) as db, db:
            db.executescript(schema)
            for table, column, kind in ADDED:  # 예전 버전의 DB 파일도 데이터를 지키며 이어 쓴다
                if column not in {r["name"] for r in db.execute(f"pragma table_info({table})")}:
                    db.execute(f"alter table {table} add column {column} {kind}")

    def _open(self):
        db = sqlite3.connect(self.path, timeout=10)
        db.row_factory = sqlite3.Row
        db.execute("pragma foreign_keys = on")
        return db

    def list(self, table):
        assert table in TABLES
        with closing(self._open()) as db:
            return [dict(r) for r in db.execute(f"select * from {table}")]

    def insert(self, table, rows):
        assert table in TABLES
        if not rows:
            return
        cols = list(rows[0])
        sql = f"insert into {table} ({','.join(cols)}) values ({','.join(':' + c for c in cols)})"
        with closing(self._open()) as db, db:
            db.executemany(sql, rows)

    def update(self, table, id, values):
        assert table in TABLES
        sets = ",".join(f"{c}=:{c}" for c in values)
        with closing(self._open()) as db, db:
            return db.execute(f"update {table} set {sets} where id=:id", {**values, "id": id}).rowcount > 0

    def delete(self, table, id):
        assert table in TABLES
        with closing(self._open()) as db, db:
            return db.execute(f"delete from {table} where id=?", (id,)).rowcount > 0

    def clear(self):
        with closing(self._open()) as db, db:
            for t in ("records", "steps", "goals", "events", "settings", "stamps", "rewards"):
                db.execute(f"delete from {t}")


class VisitorStore:
    """친구에게 공유할 때: 들어온 사람마다 빈 DB 파일을 하나씩 따로 쓴다."""
    kind = "visitor"

    def __init__(self, folder, who):
        self.folder, self.who, self.stores, self.lock = Path(folder), who, {}, threading.Lock()

    def __getattr__(self, name):
        who = self.who()
        if not who:
            raise RuntimeError("방문자를 알 수 없어요.")
        with self.lock:
            if who not in self.stores:
                self.stores[who] = SqliteStore(self.folder / f"{who}.db")
        return getattr(self.stores[who], name)


class SupabaseStore:
    """Supabase REST(PostgREST) API. secret 키는 서버에서만 사용한다."""
    kind = "supabase"
    PAGE = 1000

    def __init__(self, url, key, transport=None):
        headers = {"apikey": key}
        if key.startswith("eyJ"):  # 예전 형식(JWT) service_role 키
            headers["Authorization"] = f"Bearer {key}"
        self.http = httpx.Client(base_url=url.rstrip("/") + "/rest/v1", headers=headers,
                                 timeout=15, transport=transport)

    def _send(self, method, table, **kw):
        assert table in TABLES
        r = self.http.request(method, f"/{table}", **kw)
        r.raise_for_status()
        return r

    def list(self, table):
        rows = []
        while True:
            page = self._send("GET", table, params={
                "select": "*", "order": "id", "limit": self.PAGE, "offset": len(rows)}).json()
            rows += page
            if len(page) < self.PAGE:
                return rows

    def insert(self, table, rows):
        if rows:
            self._send("POST", table, json=rows, headers={"Prefer": "return=minimal"})

    def update(self, table, id, values):
        r = self._send("PATCH", table, params={"id": f"eq.{id}"}, json=values,
                       headers={"Prefer": "return=representation"})
        return bool(r.json())

    def delete(self, table, id):
        r = self._send("DELETE", table, params={"id": f"eq.{id}"},
                       headers={"Prefer": "return=representation"})
        return bool(r.json())

    def clear(self):
        for t in ("records", "steps", "goals", "events", "settings", "stamps", "rewards"):
            self._send("DELETE", t, params={"id": "not.is.null"})


def open_store():
    if folder := os.getenv("TIMEPIECE_VISITORS"):
        return VisitorStore(folder, gate.visitor.get)
    url, key = os.getenv("SUPABASE_URL"), os.getenv("SUPABASE_KEY")
    if url and key:
        return SupabaseStore(url, key)
    return SqliteStore(os.getenv("TIMEPIECE_DB") or HERE / "timepiece.db")
