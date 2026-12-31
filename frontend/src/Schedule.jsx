import { useState } from 'react'
import { Camera, Plus } from 'lucide-react'
import { api, DAYS, dayString } from './api'
import { Choices, Empty, Form, Sheet } from './ui'
import Scan from './Scan'

const todayIndex = () => (new Date().getDay() + 6) % 7

export default function Schedule({ state, refresh, setToast }) {
  const [day, setDay] = useState(todayIndex)
  const [edit, setEdit] = useState(null)
  const [scan, setScan] = useState(false)
  const date = new Date()
  date.setDate(date.getDate() + day - todayIndex())
  const list = state.events.filter((e) => e.date === dayString(date) || e.days.split(',').includes(String(day)))
    .sort((a, b) => a.start_at.localeCompare(b.start_at))
  const later = state.events.filter((e) => e.date && !(e.date >= shift(-todayIndex()) && e.date <= shift(6 - todayIndex())) && e.date >= dayString())

  return <>
    <div className="head"><h1>일정</h1><div className="actions">
      {state.ai && <button className="btn soft" onClick={() => setScan(true)}><Camera size={17} />사진으로 넣기</button>}
      <button className="btn" onClick={() => setEdit({})}><Plus size={17} />일정 추가</button></div></div>
    <div className="week" role="group" aria-label="이번 주 요일">{DAYS.map((d, i) =>
      <button key={d} aria-pressed={i === day} onClick={() => setDay(i)}>{d}<b>{Number(shift(i - todayIndex()).slice(8))}</b></button>)}</div>
    {list.length ? <ul className="list">{list.map((e) => <Item key={e.id} e={e} onClick={() => setEdit(e)} />)}</ul>
      : <Empty icon="calendar" title={`${DAYS[day]}요일은 비어 있어요`}><p>수업이나 약속을 넣으면 그 사이의 빈 시간을 계산해 드려요.</p></Empty>}
    {later.length > 0 && <><h2 className="sub">다가오는 일정</h2>
      <ul className="list">{later.map((e) => <Item key={e.id} e={e} onClick={() => setEdit(e)} />)}</ul></>}
    {scan && <Scan {...{ state, refresh, setToast }} onClose={() => setScan(false)} />}
    {edit && <Editor e={edit} day={day} date={dayString(date)} onClose={() => setEdit(null)} refresh={refresh} />}
  </>
}

function shift(n) { const d = new Date(); d.setDate(d.getDate() + n); return dayString(d) }

function Item({ e, onClick }) {
  return <li><button className="card event" onClick={onClick}>
    <span className="when"><b>{e.start_at}</b>{e.end_at}</span>
    <span className="what"><b>{e.title}</b>
      <small>{[e.date ? e.date.slice(5).replace('-', '.') : `매주 ${e.days.split(',').map((d) => DAYS[d]).join('·')}`, e.place, e.prep > 0 && `준비 ${e.prep}분`].filter(Boolean).join(', ')}</small></span>
  </button></li>
}

function Editor({ e, day, date, onClose, refresh }) {
  const [f, setF] = useState(() => ({ title: '', start_at: '09:00', end_at: '10:00', place: '', prep: 10, ...e,
    date: e.date || date, days: e.days ? e.days.split(',').map(Number) : [day] }))
  const [weekly, setWeekly] = useState(e.id ? !e.date : true)
  const set = (k) => (ev) => setF({ ...f, [k]: ev.target.value })
  return (
    <Sheet title={e.id ? '일정 수정' : '일정 추가'} onClose={onClose}>
      <Form submit="저장" onSubmit={async () => {
        await api(e.id ? 'PUT' : 'POST', e.id ? `/events/${e.id}` : '/events', {
          title: f.title, start_at: f.start_at, end_at: f.end_at, place: f.place, prep: Number(f.prep),
          date: weekly ? null : f.date, days: weekly ? f.days : [] })
        await refresh(); onClose()
      }}>
        <label>이름<input required maxLength={100} value={f.title} onChange={set('title')} placeholder="예: 인공지능개론" /></label>
        <Choices label="반복" value={weekly} onChange={setWeekly} options={[[true, '매주 반복'], [false, '하루만']]} />
        {weekly ? <div className="choices days" role="group" aria-label="반복 요일">{DAYS.map((d, i) =>
          <button type="button" key={d} aria-pressed={f.days.includes(i)}
            onClick={() => setF({ ...f, days: f.days.includes(i) ? f.days.filter((x) => x !== i) : [...f.days, i] })}>{d}</button>)}</div>
          : <label>날짜<input type="date" required value={f.date} onChange={set('date')} /></label>}
        <div className="pair"><label>시작<input type="time" required value={f.start_at} onChange={set('start_at')} /></label>
          <label>종료<input type="time" required value={f.end_at} onChange={set('end_at')} /></label></div>
        <label>장소 (선택)<input maxLength={50} value={f.place} onChange={set('place')} /></label>
        <label>준비·이동 시간 (분)<input type="number" min="0" max="180" required value={f.prep} onChange={set('prep')} />
          <small>빈 시간에서 이만큼을 빼고 추천해요.</small></label>
      </Form>
      {e.id && <Remove label="일정 삭제" path={`/events/${e.id}`} done={async () => { await refresh(); onClose() }} />}
    </Sheet>
  )
}

export function Remove({ label, path, done }) {
  const [sure, setSure] = useState(false)
  const [error, setError] = useState('')
  return <>
    <button className="text-btn danger" onClick={async () => {
      if (!sure) return setSure(true)
      try { await api('DELETE', path); await done() } catch (e) { setError(e.message) }
    }}>{sure ? '한 번 더 누르면 삭제돼요' : label}</button>
    {error && <p className="error" role="alert">{error}</p>}
  </>
}
