// 웹 버전의 서버 역할. backend/main.py와 같은 요청에 같은 답을 하고, 데이터는 이 브라우저에만 저장한다.
import * as E from './engine.js'
import D from './data.json' with { type: 'json' }

const KEY = 'timepiece'
const TABLES = ['events', 'goals', 'steps', 'records', 'settings', 'stamps', 'rewards']
const UNITS = Object.keys(D.UNIT_MINUTES)

export const fail = (message = '입력한 내용을 다시 확인해 주세요.') => { throw new Error(message) }
const must = (found) => found || fail('이미 삭제되었거나 없는 항목이에요.')
const newId = () => [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('')
const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0)
const dayOf = (iso) => iso.slice(0, 10)

// 입력 검사
const text = (v, max) => { const t = String(v ?? '').trim(); return t && t.length <= max ? t : fail() }
const int = (v, min, max) => (Number.isInteger(v) && v >= min && v <= max ? v : fail())
const oneOf = (v, list) => (list.includes(v) ? v : fail())
const day = (v) => (v == null ? null : /^\d{4}-\d\d-\d\d$/.test(v) ? v : fail())
const clock = (v) => (/^([01]\d|2[0-3]):[0-5]\d$/.test(v) ? v : fail())
const places = (v = []) => v.map((p) => oneOf(p, D.PLACES)).join(',')

function load() {
  let saved = null
  try { saved = JSON.parse(localStorage.getItem(KEY)) } catch { fail('이 브라우저에 저장된 데이터를 읽지 못했어요.') }
  return Object.fromEntries(TABLES.map((t) => [t, saved?.[t] ?? []]))
}

function save(db) {
  try { localStorage.setItem(KEY, JSON.stringify(db)) } catch { fail('이 브라우저에 저장하지 못했어요. 시크릿 모드인지, 저장 공간이 남아 있는지 확인해 주세요.') }
}

const settings = (db) => db.settings[0] ?? { id: 'me', name: '', day_end: '23:00', tone: '', quota: 3 }

function progress(db, now, award = false) {
  const today = dayOf(now), { quota } = settings(db)
  const count = E.countDone(db.records, db.steps, today), stamps = new Set(db.stamps.map((s) => s.id))
  const earned = award && count >= quota && !stamps.has(today)
  if (earned) { db.stamps.push({ id: today, count, quota }); stamps.add(today) }
  return { count, quota, stamped: stamps.has(today), earned, streak: E.streak(stamps, today), total: stamps.size, size: E.PUZZLE_SIZE }
}

function eventRow(e) {
  const start_at = clock(e.start_at), end_at = clock(e.end_at), days = [...new Set(e.days ?? [])].sort().map((d) => int(d, 0, 6))
  if (end_at <= start_at) fail('끝나는 시간은 시작 시간보다 늦어야 해요.')
  if (!!e.date === !!days.length) fail('날짜나 반복 요일 가운데 하나를 골라 주세요.')
  return { title: text(e.title, 100), date: day(e.date), days: days.join(','), start_at, end_at,
    place: String(e.place ?? '').slice(0, 50), prep: int(e.prep ?? 10, 0, 180) }
}

const goalRow = (g) => ({ title: text(g.title, 100), category: oneOf(g.category ?? '공부', D.CATEGORIES), priority: int(g.priority ?? 2, 1, 3),
  difficulty: int(g.difficulty ?? 2, 1, 3), places: places(g.places), due: day(g.due) })

function addGoal(db, g) {
  const goal = { id: newId(), ...goalRow(g), source: 'rule', created_at: new Date().toISOString() }
  const amount = g.amount == null ? null : int(g.amount, 1, 1000), unit = g.unit == null ? null : oneOf(g.unit, UNITS)
  const pieces = E.splitGoal(goal.title, goal.category, int(g.piece ?? 15, 5, 60), amount, unit)
  db.goals.push(goal)
  db.steps.push(...pieces.map((s, position) => ({ id: newId(), goal_id: goal.id, position, done: 0, done_on: null, ...s })))
  return goal
}

function edit(rows, id, values) {
  const row = rows.find((r) => r.id === id)
  if (row) Object.assign(row, values)
  return !!row
}

function remove(db, table, id) {
  must(db[table].some((r) => r.id === id))
  db[table] = db[table].filter((r) => r.id !== id)
}

const usableTime = (db, q) => q.minutes || E.analyze(db.events, q.now, settings(db).day_end).usable

const routes = {
  'GET /state': (db, { now }) => ({
    settings: settings(db), analysis: E.analyze(db.events, now, settings(db).day_end), today: E.eventsOn(db.events, dayOf(now)),
    events: [...db.events].sort((a, b) => cmp(a.date ?? '', b.date ?? '') || cmp(a.start_at, b.start_at)),
    goals: [...db.goals].reverse() // 최근에 만든 목표가 위로
      .map((g) => ({ ...g, steps: db.steps.filter((s) => s.goal_id === g.id).sort((a, b) => a.position - b.position) })),
    stats: E.stats(db.records, now), progress: progress(db, now), rewards: db.rewards, ai: false, storage: 'browser',
  }),

  'POST /recommend': (db, q) => {
    const usable = usableTime(db, q)
    return { usable, source: 'rule', notice: null, items: E.candidates(db.goals, db.steps, db.records, q.now, usable, q.place, q.energy).slice(0, 8) }
  },

  'POST /nudge': (db, q) => {
    const usable = usableTime(db, q), open = new Set(db.steps.filter((s) => !s.done).map((s) => s.goal_id)), p = progress(db, q.now)
    const goals = db.goals.map((g) => ({ ...g, open: open.has(g.id) }))
    return { ...E.nudge(settings(db).tone || 'carrot', q.reason, q.recent ?? [], q.waited ?? 0, usable, Math.max(1, p.quota - p.count), p.streak, goals, dayOf(q.now)),
      easy: E.easyPick(goals, db.steps, db.records, q.now, usable, q.place, q.exclude ?? null) }
  },

  'GET /calendar': (db, { month }) => {
    const titles = new Set(db.goals.map((g) => g.id)), timed = new Set(db.records.filter((r) => r.completed).map((r) => r.step_id + dayOf(r.started_at)))
    return {
      stamps: db.stamps.filter((s) => s.id.startsWith(month)),
      items: [
        ...db.records.filter((r) => r.started_at.startsWith(month)).sort((a, b) => cmp(a.started_at, b.started_at))
          .map((r) => ({ date: dayOf(r.started_at), title: r.title, minutes: r.actual, completed: r.completed })),
        ...db.steps.filter((s) => s.done && s.done_on?.startsWith(month) && titles.has(s.goal_id) && !timed.has(s.id + s.done_on))
          .map((s) => ({ date: s.done_on, title: s.title, minutes: null, completed: 1 })),
      ],
    }
  },

  'POST /events': (db, e) => { const row = { id: newId(), ...eventRow(e) }; db.events.push(row); return row },
  'PUT /events/:id': (db, e, id) => { const row = eventRow(e); must(edit(db.events, id, row)); return { id, ...row } },
  'DELETE /events/:id': (db, _, id) => remove(db, 'events', id),

  'POST /goals': (db, g) => ({ goal: addGoal(db, g), notice: null }),
  'PUT /goals/:id': (db, g, id) => { must(edit(db.goals, id, goalRow(g))) },
  'DELETE /goals/:id': (db, _, id) => { remove(db, 'goals', id); db.steps = db.steps.filter((s) => s.goal_id !== id) },

  'POST /goals/:id/steps': (db, s, id) => {
    must(db.goals.some((g) => g.id === id))
    const position = Math.max(-1, ...db.steps.filter((x) => x.goal_id === id).map((x) => x.position)) + 1
    const row = { id: newId(), goal_id: id, position, title: text(s.title, 100), minutes: int(s.minutes, 1, 240), mobile: 0, energy: 2, done: 0, done_on: null }
    db.steps.push(row)
    return row
  },
  'PUT /steps/:id': (db, s, id) => { must(edit(db.steps, id, { title: text(s.title, 100), minutes: int(s.minutes, 1, 240) })) },
  'PATCH /steps/:id': (db, p, id) => {
    const today = dayOf(p.now)
    must(edit(db.steps, id, { done: Number(p.done), done_on: p.done ? today : null }))
    if (!p.done) { // 잘못 누른 체크를 풀어 할당량에 못 미치면 오늘 스탬프도 거둔다
      const stamp = db.stamps.find((s) => s.id === today)
      if (stamp && progress(db, p.now).count < stamp.quota) remove(db, 'stamps', today)
    }
    return progress(db, p.now, p.done)
  },
  'DELETE /steps/:id': (db, _, id) => remove(db, 'steps', id),

  'POST /records': (db, r) => {
    const planned = int(r.planned, 1, 600)
    db.records.push({ id: newId(), title: text(r.title, 100), category: oneOf(r.category, D.CATEGORIES), step_id: r.step_id ?? null, planned,
      actual: int(r.actual, 0, 1440), completed: Number(r.completed), rating: r.rating == null ? null : int(r.rating, 1, 3), started_at: r.started_at })
    const step = db.steps.find((s) => s.id === r.step_id)
    if (step && r.completed) {
      const rest = r.partial ? step.minutes - planned : 0
      Object.assign(step, rest > 0 ? { minutes: rest } : { done: 1, done_on: dayOf(r.started_at) })
    }
    return progress(db, r.now, r.completed)
  },

  'PUT /rewards/:id': (db, r, id) => {
    const title = text(r.title, 60), n = Number(id)
    if (!(n >= 1 && n <= Math.floor(db.stamps.length / E.PUZZLE_SIZE) + 1)) fail('아직 시작하지 않은 퍼즐이에요.')
    const old = db.rewards.find((x) => x.id === id)
    if (old?.claimed) fail('이미 받은 선물은 바꿀 수 없어요.')
    if (old) old.title = title
    else db.rewards.push({ id, title, claimed: 0, claimed_on: null })
  },
  'POST /rewards/:id/claim': (db, _, id, today) => {
    if (db.stamps.length < Number(id) * E.PUZZLE_SIZE) fail('퍼즐을 완성하면 받을 수 있어요.')
    must(edit(db.rewards, id, { claimed: 1, claimed_on: today }))
  },

  'PUT /settings': (db, s) => {
    db.settings = [{ id: 'me', name: text(s.name, 20), day_end: clock(s.day_end ?? '23:00'), tone: oneOf(s.tone, ['carrot', 'stick']), quota: int(s.quota ?? 3, 1, 10) }]
    return progress(db, s.now, true)
  },

  'POST /sample': (db, { now }) => {
    if (db.events.length || db.goals.length || db.records.length) fail('이미 입력한 데이터가 있어서 예시를 넣지 않았어요.')
    const today = dayOf(now), week = [0, 1, 2, 3, 4], weekend = [5, 6]
    for (const [title, days, start_at, end_at, place, prep] of [
      ['수업 (데이터베이스)', week, '09:00', '10:30', '302호', 10], ['점심시간', week, '12:00', '12:50', '학생식당', 5],
      ['수업 (인공지능개론)', week, '13:30', '15:00', '405호', 12], ['팀플 스터디', week, '18:00', '19:30', '도서관', 15],
      ['운동', weekend, '10:00', '11:00', '체육관', 20], ['카페 아르바이트', weekend, '14:00', '18:00', '', 30],
    ]) db.events.push({ id: newId(), ...eventRow({ title, days, start_at, end_at, place, prep }) })
    addGoal(db, { title: '영단어 복습', category: '공부', difficulty: 1, amount: 90, unit: '개', piece: 15 })
    addGoal(db, { title: '데이터베이스 과제', category: '과제', priority: 3, difficulty: 3, due: E.addDays(today, 4), piece: 20 })
    addGoal(db, { title: '강의자료 읽기', category: '공부', amount: 24, unit: '페이지', piece: 10 })
    for (const [ago, hour, title, category, planned, actual, completed, rating] of [
      [1, 11, '영단어 외우기', '공부', 10, 13, 1, 3], [1, 15, '참고 자료 찾기', '과제', 10, 10, 1, 2],
      [2, 11, '강의 노트 정리', '공부', 15, 19, 1, 3], [2, 16, '책상 정리하기', '생활', 8, 7, 1, 2], [2, 20, '본 운동하기', '건강', 20, 8, 0, 1],
      [3, 10, '예제 문제 풀기', '공부', 15, 20, 1, 2], [3, 16, '기사 하나 읽기', '취미', 10, 9, 1, 3],
      [4, 17, '메일 답장하기', '생활', 10, 7, 1, 2], [5, 21, '개요 잡기', '과제', 10, 4, 0, 1],
      [6, 20, '스트레칭하기', '휴식', 5, 5, 1, 3], [8, 11, '영단어 외우기', '공부', 10, 12, 1, 3],
    ]) db.records.push({ id: newId(), title, category, step_id: null, planned, actual, completed, rating, started_at: `${E.addDays(today, -ago)}T${String(hour).padStart(2, '0')}:05:00` })
    for (const ago of [1, 2, 3]) db.stamps.push({ id: E.addDays(today, -ago), count: 2, quota: 2 })
  },
  'DELETE /data': (db) => { for (const t of TABLES) db[t] = [] },
}

/** 요청 하나를 처리한다. 중간에 오류가 나면 아무것도 저장하지 않는다. */
export function handle(method, url, body, today) {
  const { pathname, searchParams } = new URL(url, 'http://local')
  const [, table, id, action] = pathname.split('/')
  const route = routes[`${method} /${[table, id && ':id', action].filter(Boolean).join('/')}`] ?? fail('요청을 처리하지 못했어요.')
  const db = load(), out = route(db, body ?? Object.fromEntries(searchParams), id && decodeURIComponent(id), today)
  if (method !== 'GET') save(db)
  return out ?? null
}
