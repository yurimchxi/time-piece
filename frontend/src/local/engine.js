// 웹 버전의 계산. backend/engine.py를 그대로 옮긴 것이라 한쪽을 고치면 다른 쪽도 고쳐야 한다.
// 시각은 'YYYY-MM-DDTHH:MM:SS' 글자 그대로 다룬다.
import D from './data.json' with { type: 'json' }

export const PUZZLE_SIZE = D.PUZZLE_SIZE
const DAY = 86400000
const toMin = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5))
const toClock = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
const utc = (day) => Date.parse(day + 'T00:00:00Z')
export const addDays = (day, n) => new Date(utc(day) + n * DAY).toISOString().slice(0, 10)
const between = (a, b) => Math.round((utc(b) - utc(a)) / DAY)
const weekday = (day) => (new Date(utc(day)).getUTCDay() + 6) % 7
const dayOf = (iso) => iso.slice(0, 10)
const hourOf = (iso) => Number(iso.slice(11, 13))
const clamp = (v, a, b) => Math.min(b, Math.max(a, v))
const sum = (list) => list.reduce((a, b) => a + b, 0)
function round(x) { // 파이썬처럼 정확히 .5면 짝수로
  const f = Math.floor(x)
  return x - f === 0.5 ? (f % 2 ? f + 1 : f) : Math.round(x)
}
const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0)

export function eventsOn(events, day) {
  const w = String(weekday(day))
  return events.filter((e) => e.date === day || e.days.split(',').includes(w))
    .sort((a, b) => cmp(a.start_at, b.start_at) || cmp(a.end_at, b.end_at))
}

export function analyze(events, now, dayEnd = '23:00') {
  const t = toMin(now.slice(11)), today = eventsOn(events, dayOf(now))
  let current = null, busy = t
  for (const e of today) {
    if (toMin(e.start_at) <= busy && busy < toMin(e.end_at)) { current ??= e; busy = toMin(e.end_at) }
  }
  const next = today.find((e) => toMin(e.start_at) >= busy && toMin(e.start_at) > t) ?? null
  if (current) return { status: 'busy', current, next, gap: 0, prep: 0, usable: 0, until: toClock(busy), left: busy - t }
  const end = toMin(next ? next.start_at : dayEnd), gap = Math.max(0, end - t), prep = next ? Math.min(gap, next.prep) : 0
  return { status: gap ? 'free' : 'over', current: null, next, gap, prep, usable: gap - prep, until: toClock(end), left: gap }
}

const bucket = (h) => (h < 5 || h >= 22 ? '밤' : h < 12 ? '오전' : h < 18 ? '오후' : '저녁')
const rate = (rows) => (rows.length ? round((100 * sum(rows.map((r) => r.completed))) / rows.length) : null)

function pace(records, category) {
  const r = records.filter((x) => x.category === category && x.completed && x.planned && x.actual)
    .map((x) => x.actual / x.planned).sort((a, b) => a - b)
  if (r.length < 3) return 1
  const m = r.length >> 1
  return clamp(r.length % 2 ? r[m] : (r[m - 1] + r[m]) / 2, 0.5, 2)
}

export function stats(records, now) {
  const today = dayOf(now), w = weekday(today), monday = addDays(today, -w), before = addDays(monday, -7)
  const day = (r) => dayOf(r.started_at)
  const week = records.filter((r) => monday <= day(r) && day(r) <= today)
  const last = records.filter((r) => before <= day(r) && day(r) < monday)
  const minutes = (rows) => sum(rows.map((r) => r.actual))
  const cats = new Map()
  for (const r of week) cats.set(r.category, (cats.get(r.category) ?? 0) + r.actual)
  const buckets = D.BUCKETS.map((label) => {
    const rows = records.filter((r) => bucket(hourOf(r.started_at)) === label)
    return { label, count: rows.length, rate: rate(rows) }
  })
  const insights = [], known = buckets.filter((b) => b.count >= 3)
  if (known.length >= 2) {
    const best = known.reduce((a, b) => (b.rate > a.rate ? b : a)), worst = known.reduce((a, b) => (b.rate < a.rate ? b : a))
    if (best.rate > worst.rate) {
      insights.push(`${best.label}에 가장 잘 끝내요. 완료율 ${best.rate}%예요.`)
      insights.push(`${worst.label}에는 완료율이 ${worst.rate}%라서 더 가벼운 활동을 먼저 추천해요.`)
    }
  }
  for (const c of D.CATEGORIES) {
    const p = pace(records, c)
    if (p >= 1.15 || p <= 0.85) insights.push(`${c} 활동은 예상보다 ${Math.abs(round((p - 1) * 100))}% ${p > 1 ? '더' : '덜'} 걸려요. 추천 시간에 반영하고 있어요.`)
  }
  return {
    week_minutes: minutes(week), last_minutes: minutes(last), done: sum(week.map((r) => r.completed)), rate: rate(week),
    total: records.length, buckets, insights,
    days: [...'월화수목금토일'].map((label, i) => ({ label, minutes: minutes(week.filter((r) => day(r) === addDays(monday, i))), today: i === w })),
    categories: [...cats].map(([label, m]) => ({ label, minutes: m })).sort((a, b) => b.minutes - a.minutes),
    recent: [...records].sort((a, b) => cmp(b.started_at, a.started_at)).slice(0, 8),
  }
}

const doable = (goal, step, place) => (goal.places ? goal.places.split(',').includes(place) : !!step.mobile || place !== '이동 중')
const inOrder = (steps) => [...steps].sort((a, b) => a.position - b.position)

export function candidates(goals, steps, records, now, usable, place, energy) {
  if (usable < D.MIN_USABLE) return []
  const here = bucket(hourOf(now)), moving = place === '이동 중', found = [], today = dayOf(now)

  function score(category, minutes, need) {
    const why = [], gap = need - energy
    let s = 25 * Math.min(1, minutes / Math.min(usable, 40))
    s += gap === 0 ? 15 : gap < 0 ? 6 : -18 * gap
    if (energy === 1 && need === 1) { s += 25; why.push('지금 컨디션에 부담이 없어요') }
    const past = records.filter((r) => r.category === category && bucket(hourOf(r.started_at)) === here)
    if (past.length >= 3) {
      s += (rate(past) - 50) / 4
      if (rate(past) >= 70) why.push(`${here} ${category} 완료율이 ${rate(past)}%예요`)
    }
    const rated = records.filter((r) => r.category === category && r.rating).map((r) => r.rating)
    if (rated.length >= 3) s += 6 * (sum(rated) / rated.length - 2)
    const fit = D.PLACE_FIT[place][category] ?? 0
    s += fit
    if (moving) why.unshift('이동하면서 할 수 있어요')
    else if (fit >= D.GOOD_FIT) why.unshift(`${place}에서 하기 좋아요`)
    return [s, why]
  }

  for (const g of goals) {
    const todo = inOrder(steps).filter((s) => s.goal_id === g.id && !s.done && doable(g, s, place))
    if (!todo.length) continue
    const p = pace(records, g.category), need = todo.map((s) => Math.max(1, Math.ceil(s.minutes * p)))
    const at = need.findIndex((m) => m <= usable), partial = at < 0, i = partial ? 0 : at
    const step = todo[i], minutes = Math.min(need[i], usable)
    let [s, why] = score(g.category, minutes, clamp(step.energy + g.difficulty - 2, 1, 3))
    s += 20 + 10 * g.priority
    if (g.due) {
      const left = between(today, g.due)
      if (left <= 7) {
        s += 30 - 3 * Math.max(0, left)
        why.unshift(left < 0 ? '마감이 지났어요' : left === 0 ? '오늘이 마감이에요' : `마감이 ${left}일 남았어요`)
      }
    }
    if (g.priority === 3) why.push('중요한 목표예요')
    if (partial) { s -= 8; why.unshift(`${need[i]}분짜리 작업을 ${minutes}분만 먼저 해요`) }
    else if (minutes !== step.minutes) why.push(`내 기록에 맞춰 ${step.minutes}분을 ${minutes}분으로 조정했어요`)
    found.push({ key: 'step:' + step.id, step_id: step.id, title: step.title, goal: g.title, category: g.category, minutes,
      difficulty: g.difficulty, priority: g.priority, due: g.due, partial, score: s, reasons: why })
  }
  D.QUICK.forEach(([title, minutes, category, mobile, need, places], i) => {
    if (minutes > usable || (moving && !mobile) || (places.length && !places.includes(place))) return
    const [s, why] = score(category, minutes, need)
    found.push({ key: `quick:${i}`, step_id: null, title, goal: null, category, minutes, difficulty: need, partial: false, score: s, reasons: why })
  })
  for (const c of found) {
    c.reasons = c.reasons.slice(0, 2)
    if (!c.reasons.length) c.reasons = [usable <= 60 ? `${usable}분 안에 끝낼 수 있어요` : '여유 있게 끝낼 수 있어요']
  }
  return found.sort((a, b) => b.score - a.score)
}

export function easyPick(goals, steps, records, now, usable, place, exclude = null) {
  const light = goals.filter((g) => g.difficulty <= 2), byId = new Map(light.map((g) => [g.id, g])), first = new Map()
  for (const s of inOrder(steps)) {
    const g = byId.get(s.goal_id)
    if (!s.done && g && doable(g, s, place) && !first.has(g.id)) first.set(g.id, s)
  }
  const todo = [...first.values()].filter((s) => byId.get(s.goal_id).difficulty === 1 || s.energy <= 2)
  const options = candidates(light, todo, records, now, Math.min(usable, D.EASY_MINUTES), place, 1).filter((c) => c.key !== exclude)
  const mine = options.filter((c) => c.step_id).sort((a, b) => a.difficulty - b.difficulty || b.score - a.score)
  const pick = mine[0] ?? options.find((c) => !c.step_id && c.difficulty === 1) ?? null
  if (pick?.partial) pick.reasons = [`끝까지 안 해도 돼요. ${pick.minutes}분만 해 보세요`]
  return pick
}

export function countDone(records, steps, day) {
  const done = records.filter((r) => r.completed && dayOf(r.started_at) === day), timed = new Set(done.map((r) => r.step_id))
  return done.length + steps.filter((s) => s.done && s.done_on === day && !timed.has(s.id)).length
}

export function streak(stamped, today) {
  let day = stamped.has(today) ? today : addDays(today, -1), n = 0
  while (stamped.has(day)) { n += 1; day = addDays(day, -1) }
  return n
}

const spell = (m) => [m >= 60 && `${Math.floor(m / 60)}시간`, (m % 60 || m < 60) && `${m % 60}분`].filter(Boolean).join(' ')

export function nudge(tone, reason, recent, waited, usable, left, run, goals, today) {
  const all = [reason, 'any'].flatMap((g) => D.NUDGES[tone][g].map((line, i) => [`${tone}:${g}:${i}`, line]))
  const fresh = all.filter(([id]) => !recent.includes(id)), pool = fresh.length ? fresh : all
  const [id, line] = pool[Math.floor(Math.random() * pool.length)]
  const due = goals.filter((g) => g.due && g.open).sort((a, b) => cmp(a.due, b.due) || cmp(a.title, b.title))[0]
  const days = due ? between(today, due.due) : null
  const fact = tone === 'stick'
    ? days !== null && days <= 3 ? `'${due.title}' 마감이 ${days < 0 ? '이미 지났어요' : days === 0 ? '오늘이에요' : `${days}일 남았어요`}.`
      : run ? `오늘 ${left}개를 못 채우면 ${run}일 연속 기록이 끊겨요.` : `오늘 할당량까지 ${left}개 남았어요.`
    : run ? `오늘 ${left}개만 더 하면 ${run + 1}일 연속이에요.` : `${left}개만 더 하면 오늘의 스탬프를 받아요.`
  return { id, message: line.replaceAll('{waited}', waited).replaceAll('{usable}', spell(usable)), fact }
}

export function splitGoal(title, category, piece, amount = null, unit = null) {
  const step = (t, m, mobile, energy) => ({ title: t, minutes: Math.max(1, Math.ceil(m)), mobile, energy }), out = []
  if (amount && unit in D.UNIT_MINUTES) {
    const each = D.UNIT_MINUTES[unit], mobile = Number(['개', '페이지', '강'].includes(unit))
    if (each > piece) {
      const parts = Math.ceil(each / piece)
      for (let n = 1; n <= amount; n++) for (let k = 1; k <= parts; k++) out.push(step(`${title} ${n}${unit} (${k}/${parts})`, each / parts, mobile, 2))
      return out
    }
    const size = Math.max(1, Math.trunc(piece / each))
    for (let a = 1; a <= amount; a += size) {
      const b = Math.min(amount, a + size - 1)
      out.push(step(a === b ? `${title} ${a}${unit}` : `${title} ${a}~${b}${unit}`, (b - a + 1) * each, mobile, 2))
    }
    return out
  }
  for (const [t, m, mobile, energy] of D.TEMPLATES[category] ?? D.DEFAULT_TEMPLATE) {
    const parts = Math.ceil(m / piece)
    for (let k = 1; k <= parts; k++) out.push(step(parts === 1 ? t : `${t} (${k}/${parts})`, m / parts, mobile, energy))
  }
  return out
}
