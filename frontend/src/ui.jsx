import { useEffect, useRef, useState } from 'react'
import { X } from 'lucide-react'
import { PLACES } from './api'

export function Sheet({ title, onClose, children }) {
  const ref = useRef()
  useEffect(() => {
    const el = ref.current
    el.showModal()
    return () => el.close()
  }, [])
  return (
    <dialog ref={ref} className="sheet" aria-label={title}
      onCancel={(e) => { e.preventDefault(); onClose() }}
      onMouseDown={(e) => e.target === ref.current && onClose()}>
      <div className="sheet-body">
        <header><h2>{title}</h2>
          <button className="icon-btn" aria-label="닫기" onClick={onClose}><X size={20} /></button></header>
        {children}
      </div>
    </dialog>
  )
}

export function Form({ submit, onSubmit, children, busyLabel = '저장하는 중' }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  return (
    <form className="form" onSubmit={async (e) => {
      e.preventDefault()
      setBusy(true); setError('')
      try { await onSubmit() } catch (err) { setError(err.message); setBusy(false) }
    }}>
      {children}
      {error && <p className="error" role="alert">{error}</p>}
      <button className="btn wide" disabled={busy}>{busy ? busyLabel : submit}</button>
    </form>
  )
}

export function Choices({ label, options, value, onChange }) {
  return (
    <div className="choices" role="group" aria-label={label}>
      {options.map((o) => {
        const [v, text] = Array.isArray(o) ? o : [o, o]
        return <button type="button" key={v} aria-pressed={v === value} onClick={() => onChange(v)}>{text}</button>
      })}
    </div>
  )
}

// 여러 개를 고르는 버튼. 아무것도 고르지 않으면 '어디서나'
export function PlacePicker({ value, onChange }) {
  return <fieldset><legend>할 수 있는 장소</legend>
    <div className="choices" role="group" aria-label="할 수 있는 장소">
      <button type="button" aria-pressed={!value.length} onClick={() => onChange([])}>어디서나</button>
      {PLACES.map((p) => <button type="button" key={p} aria-pressed={value.includes(p)}
        onClick={() => onChange(PLACES.filter((x) => (x === p) !== value.includes(x)))}>{p}</button>)}
    </div>
    <small>장소를 고르면 그곳에 있을 때만 추천해요.</small></fieldset>
}

export function Empty({ icon, title, children }) {
  return <div className="empty"><img src={`icons/${icon}.png`} alt="" /><h2>{title}</h2>{children}</div>
}
