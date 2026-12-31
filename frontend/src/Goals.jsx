import { useState } from 'react'
import { Check, ChevronDown, Play, Plus, X } from 'lucide-react'
import { api, CATEGORIES, dayString, duration, localNow } from './api'
import { Choices, Empty, Form, PlacePicker, Sheet } from './ui'
import { Remove } from './Schedule'
import { LEVELS } from './Nudge'

const UNITS = ['개', '페이지', '문제', '강', '챕터', '분']

export default function Goals({ state, refresh, act, setToast, start }) {
  const [adding, setAdding] = useState(false)
  const [open, setOpen] = useState(null)
  return <>
    <div className="head"><h1>목표</h1><button className="btn" onClick={() => setAdding(true)}><Plus size={17} />목표 추가</button></div>
    {state.goals.length ? <ul className="list">{state.goals.map((g) =>
      <Goal key={g.id} g={g} open={open === g.id} toggle={() => setOpen(open === g.id ? null : g.id)} {...{ act, refresh, start }} />)}</ul>
      : <Empty icon="checklist" title="큰 목표를 조각으로 나눠 보세요"><p>목표를 적으면 자투리 시간에 할 수 있는 크기로 나눠 드려요.</p></Empty>}
    {adding && <NewGoal ai={state.ai} onClose={() => setAdding(false)} done={async (r) => {
      await refresh(); setAdding(false); setOpen(r.goal.id); if (r.notice) setToast(r.notice)
    }} />}
  </>
}

function Goal({ g, open, toggle, act, refresh, start }) {
  const [text, setText] = useState('')
  const [mins, setMins] = useState(10)
  const [editing, setEditing] = useState(false)
  const [step, setStep] = useState(null) // 고치고 있는 작업
  const done = g.steps.filter((s) => s.done).length
  const left = g.steps.filter((s) => !s.done).reduce((n, s) => n + s.minutes, 0)
  const late = g.due && g.due < dayString() && left > 0
  return (
    <li className="card goal">
      <button className="goal-head" aria-expanded={open} onClick={toggle}>
        <span className="what"><b>{g.title}</b>
          <small>{g.category}, {LEVELS[g.difficulty]}{g.places && `, ${g.places.replaceAll(',', '·')}에서`}{g.due && <>, <span className={late ? 'late' : ''}>{g.due.slice(5).replace('-', '.')}까지</span></>}{left ? `, ${duration(left)} 남음` : g.steps.length ? ', 모두 끝냈어요' : ''}</small></span>
        <span className="count">{done}/{g.steps.length}</span><ChevronDown size={18} />
      </button>
      <progress max={g.steps.length || 1} value={done} aria-label="진행률" />
      {open && <div className="steps">
        <ul>{g.steps.map((s) => step?.id === s.id ? <li key={s.id}>
          <form className="add-step" onSubmit={async (e) => { e.preventDefault(); await act('PUT', `/steps/${s.id}`, { title: step.title, minutes: Number(step.minutes) }); setStep(null) }}>
            <input aria-label="작업 이름" autoFocus required maxLength={100} value={step.title} onChange={(e) => setStep({ ...step, title: e.target.value })} />
            <input aria-label="예상 시간(분)" type="number" min="1" max="240" required value={step.minutes} onChange={(e) => setStep({ ...step, minutes: e.target.value })} />
            <button className="btn soft">저장</button>
            <button type="button" className="icon-btn" aria-label="수정 취소" onClick={() => setStep(null)}><X size={16} /></button></form>
        </li> : <li key={s.id} className={s.done ? 'done' : ''}>
          <button className="check" role="checkbox" aria-checked={!!s.done} aria-label={s.title}
            onClick={() => act('PATCH', `/steps/${s.id}`, { done: !s.done, now: localNow() })}>{!!s.done && <Check size={14} strokeWidth={3} />}</button>
          <button className="step-name" title="눌러서 수정" aria-label={`${s.title} 수정`} onClick={() => setStep(s)}><span>{s.title}</span><small>{s.minutes}분</small></button>
          {!s.done && <button className="icon-btn" aria-label={`${s.title} 시작`} onClick={() => start({ step_id: s.id, title: s.title, key: `step:${s.id}`, goal: g.title, category: g.category, minutes: s.minutes, partial: false })}><Play size={16} /></button>}
          <button className="icon-btn" aria-label={`${s.title} 삭제`} onClick={() => act('DELETE', `/steps/${s.id}`)}><X size={16} /></button>
        </li>)}</ul>
        <form className="add-step" onSubmit={async (e) => { e.preventDefault(); await act('POST', `/goals/${g.id}/steps`, { title: text, minutes: Number(mins) }); setText('') }}>
          <input aria-label="새 작업" required maxLength={100} placeholder="작업 직접 추가" value={text} onChange={(e) => setText(e.target.value)} />
          <input aria-label="예상 시간(분)" type="number" min="1" max="240" required value={mins} onChange={(e) => setMins(e.target.value)} />
          <button className="btn soft">추가</button></form>
        <button className="text-btn edit-goal" onClick={() => setEditing(true)}>목표 수정</button>
        <Remove label="목표 삭제" path={`/goals/${g.id}`} done={refresh} />
        {editing && <EditGoal g={g} refresh={refresh} onClose={() => setEditing(false)} />}
      </div>}
    </li>
  )
}

const LEVEL = [[1, '쉬움'], [2, '보통'], [3, '어려움']]
const PRIORITY = [[1, '낮음'], [2, '보통'], [3, '높음']]

function EditGoal({ g, refresh, onClose }) {
  const [f, setF] = useState({ title: g.title, category: g.category, due: g.due ?? '', difficulty: g.difficulty, priority: g.priority, places: g.places ? g.places.split(',') : [] })
  const put = (k, v) => setF({ ...f, [k]: v })
  return (
    <Sheet title="목표 수정" onClose={onClose}>
      <Form submit="저장" onSubmit={async () => { await api('PUT', `/goals/${g.id}`, { ...f, due: f.due || null }); await refresh(); onClose() }}>
        <label>목표 이름<input required maxLength={100} value={f.title} onChange={(e) => put('title', e.target.value)} />
          <small>나눠 둔 작업과 진행 상황은 그대로 남아요. 작업은 목록에서 이름을 눌러 고칠 수 있어요.</small></label>
        <fieldset><legend>종류</legend><Choices label="종류" options={CATEGORIES} value={f.category} onChange={(v) => put('category', v)} /></fieldset>
        <label>마감일 (선택)<input type="date" value={f.due} onChange={(e) => put('due', e.target.value)} /></label>
        <PlacePicker value={f.places} onChange={(v) => put('places', v)} />
        <fieldset><legend>난이도</legend><Choices label="난이도" value={f.difficulty} onChange={(v) => put('difficulty', v)} options={LEVEL} /></fieldset>
        <fieldset><legend>중요도</legend><Choices label="중요도" value={f.priority} onChange={(v) => put('priority', v)} options={PRIORITY} /></fieldset>
      </Form>
    </Sheet>
  )
}

function NewGoal({ ai, onClose, done }) {
  const [f, setF] = useState({ title: '', category: '공부', priority: 2, difficulty: 2, places: [], due: '', amount: '', unit: '페이지', piece: 15 })
  const put = (k, v) => setF({ ...f, [k]: v })
  return (
    <Sheet title="목표 추가" onClose={onClose}>
      <Form submit="작은 작업으로 나누기" busyLabel={ai ? 'AI가 나누는 중' : '나누는 중'} onSubmit={async () => done(await api('POST', '/goals', {
        ...f, due: f.due || null, amount: f.amount ? Number(f.amount) : null, unit: f.amount ? f.unit : null }))}>
        <label>무엇을 이루고 싶나요?<input required maxLength={100} value={f.title} onChange={(e) => put('title', e.target.value)} placeholder="예: 강의자료 읽기" /></label>
        <fieldset><legend>종류</legend><Choices label="종류" options={CATEGORIES} value={f.category} onChange={(v) => put('category', v)} /></fieldset>
        <div className="pair"><label>전체 분량 (선택)<input type="number" min="1" max="1000" value={f.amount} onChange={(e) => put('amount', e.target.value)} placeholder="예: 40" /></label>
          <label>단위<select value={f.unit} onChange={(e) => put('unit', e.target.value)}>{UNITS.map((u) => <option key={u}>{u}</option>)}</select></label></div>
        <label>마감일 (선택)<input type="date" value={f.due} onChange={(e) => put('due', e.target.value)} /></label>
        <PlacePicker value={f.places} onChange={(v) => put('places', v)} />
        <fieldset><legend>난이도</legend><Choices label="난이도" value={f.difficulty} onChange={(v) => put('difficulty', v)} options={LEVEL} />
          <small>부담스러운 날에는 쉬운 목표부터 권해 드려요.</small></fieldset>
        <fieldset><legend>중요도</legend><Choices label="중요도" value={f.priority} onChange={(v) => put('priority', v)} options={PRIORITY} /></fieldset>
        <fieldset><legend>한 조각의 최대 길이</legend><Choices label="한 조각의 최대 길이" value={f.piece} onChange={(v) => put('piece', v)} options={[[5, '5분'], [10, '10분'], [15, '15분'], [25, '25분']]} /></fieldset>
      </Form>
    </Sheet>
  )
}
