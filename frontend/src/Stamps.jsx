import { useEffect, useState } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { api, DAYS, dayString } from './api'
import { PuzzleCard } from './Puzzle'

export default function Stamps({ state, refresh, act }) {
  const { progress: p } = state
  const today = dayString()
  const [month, setMonth] = useState(today.slice(0, 7))
  const [day, setDay] = useState(today)
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  useEffect(() => {
    let live = true
    api('GET', `/calendar?month=${month}`).then((d) => { if (live) { setData({ ...d, month }); setError('') } })
      .catch((e) => live && setError(e.message))
    return () => { live = false }
  }, [month, p.count, p.stamped])

  const [y, m] = month.split('-').map(Number)
  const move = (n) => {
    const next = dayString(new Date(y, m - 1 + n, 1)).slice(0, 7)
    setMonth(next); setDay(next === today.slice(0, 7) ? today : `${next}-01`)
  }
  const blanks = (new Date(y, m - 1, 1).getDay() + 6) % 7
  const days = Array.from({ length: new Date(y, m, 0).getDate() }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`)
  const shown = data?.month === month ? data : { stamps: [], items: [] }
  const stamped = new Set(shown.stamps.map((s) => s.id))
  const count = (d) => shown.items.filter((i) => i.date === d && i.completed).length
  const items = shown.items.filter((i) => i.date === day)

  return <>
    <div className="head"><h1>스탬프</h1></div>
    <div className="stats">
      <div className="side">
      <section className="card calendar">
        <div className="cal-head">
          <button className="icon-btn" aria-label="이전 달" onClick={() => move(-1)}><ChevronLeft size={20} /></button>
          <h2>{y}년 {m}월</h2>
          <button className="icon-btn" aria-label="다음 달" disabled={month >= today.slice(0, 7)} onClick={() => move(1)}><ChevronRight size={20} /></button>
        </div>
        <div className="grid" aria-hidden="true">{DAYS.map((d) => <span key={d}>{d}</span>)}</div>
        <div className="grid">{days.map((d, i) => {
          const n = count(d)
          return <button key={d} style={i ? undefined : { gridColumnStart: blanks + 1 }} className={d === today ? 'today' : ''}
            aria-pressed={d === day} disabled={d > today} onClick={() => setDay(d)}
            aria-label={`${i + 1}일${stamped.has(d) ? ', 스탬프 받음' : n ? `, ${n}개 완료` : ''}`}>
            {stamped.has(d) && <img src="icons/puzzle.png" alt="" />}<b>{i + 1}</b>
            {!stamped.has(d) && n > 0 && <small>{n}개</small>}</button>
        })}</div>
        {error && <p className="error" role="alert">{error}</p>}
      </section>
        <section className="card">
          <h2 className="label">{Number(day.slice(5, 7))}월 {Number(day.slice(8))}일{stamped.has(day) && <em>할당량 달성</em>}</h2>
          {items.length ? <ul className="recent">{items.map((r, i) => <li key={i}><span>{r.title}</span>
            <b>{!r.completed ? '중단' : r.minutes == null ? '완료' : `${r.minutes}분`}</b></li>)}</ul>
            : <p className="wait">{day === today ? `아직 끝낸 활동이 없어요. ${p.quota}개를 끝내면 스탬프가 찍혀요.` : '이날은 기록이 없어요.'}</p>}
        </section>
      </div>
      <div className="side">
        <PuzzleCard {...{ state, refresh, act }} />
        <section className="card tally">
          <div><b>{p.streak}<small>일</small></b><span>연속 달성</span></div>
          <div><b>{stamped.size}<small>개</small></b><span>{m}월 스탬프</span></div>
          <div><b>{p.total}<small>개</small></b><span>모은 스탬프</span></div>
        </section>
      </div>
    </div>
  </>
}
