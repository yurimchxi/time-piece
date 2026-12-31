import { useState } from 'react'
import { Camera } from 'lucide-react'
import { api, DAYS } from './api'
import { Form, Sheet } from './ui'

// 큰 사진은 줄여서 보낸다. 다시 그리면서 위치 같은 사진 속 정보도 빠진다.
async function shrink(file) {
  let img
  try { img = await createImageBitmap(file) } catch { throw new Error('이 사진은 열 수 없어요. JPG나 PNG로 올려 주세요.') }
  const k = Math.min(1, 2000 / Math.max(img.width, img.height)), c = document.createElement('canvas')
  c.width = Math.max(1, Math.round(img.width * k)); c.height = Math.max(1, Math.round(img.height * k))
  const g = c.getContext('2d')
  g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height)
  g.drawImage(img, 0, 0, c.width, c.height)
  return c.toDataURL('image/jpeg', .9)
}

export default function Scan({ state, refresh, setToast, onClose }) {
  const [file, setFile] = useState(null)
  const [rows, setRows] = useState(null)
  const [prep, setPrep] = useState(10)
  const had = (r) => state.events.some((e) => e.title === r.title && e.start_at === r.start_at && r.days.some((d) => e.days.split(',').includes(String(d))))
  const put = (i, v) => setRows(rows.map((r, n) => (n === i ? { ...r, ...v } : r)))
  const picked = rows?.filter((r) => r.on) ?? []

  if (!rows) return (
    <Sheet title="시간표 사진으로 넣기" onClose={onClose}>
      <Form key="photo" submit="일정으로 바꾸기" busyLabel="AI가 시간표를 읽는 중" onSubmit={async () => {
        const r = await api('POST', '/events/scan', { image: await shrink(file) })
        setRows(r.events.map((e) => ({ ...e, on: !had(e), had: had(e) })))
      }}>
        <label className="photo"><Camera size={26} /><span>{file ? file.name : '시간표 사진 고르기'}</span>
          <input type="file" accept="image/*" required onChange={(e) => setFile(e.target.files[0] ?? null)} /></label>
        <p className="hint">사진은 AI 회사로 전송되고 이 앱에는 저장하지 않아요. AI 요금이 들 수 있어요. 이름이나 학번이 보이면 가리고 올려 주세요.</p>
      </Form>
    </Sheet>
  )
  return (
    <Sheet title="맞는지 확인해 주세요" onClose={onClose}>
      <Form key="check" submit={`${picked.length}개 저장`} onSubmit={async () => {
        if (!picked.length) throw new Error('저장할 일정을 하나 이상 골라 주세요.')
        await api('POST', '/events/batch', picked.map(({ title, days, start_at, end_at, place }) => ({ title, days, start_at, end_at, place, prep: Number(prep) })))
        await refresh(); setToast(`일정 ${picked.length}개를 넣었어요.`); onClose()
      }}>
        <p className="wait">AI가 잘못 읽을 수 있어요. 틀린 곳은 고치고, 필요 없는 일정은 체크를 풀어 주세요.</p>
        <ul className="scan">{rows.map((r, i) => <li key={i}>
          <label className="use"><input type="checkbox" checked={r.on} onChange={(e) => put(i, { on: e.target.checked })} />
            {r.had ? '이미 있는 일정이에요' : `일정 ${i + 1}`}</label>
          <fieldset disabled={!r.on}>
            <input aria-label="이름" required maxLength={100} value={r.title} onChange={(e) => put(i, { title: e.target.value })} />
            <div className="choices days" role="group" aria-label="반복 요일">{DAYS.map((d, n) =>
              <button type="button" key={d} aria-pressed={r.days.includes(n)}
                onClick={() => put(i, { days: r.days.includes(n) ? r.days.filter((x) => x !== n) : [...r.days, n] })}>{d}</button>)}</div>
            <div className="pair"><input aria-label="시작" type="time" required value={r.start_at} onChange={(e) => put(i, { start_at: e.target.value })} />
              <input aria-label="종료" type="time" required value={r.end_at} onChange={(e) => put(i, { end_at: e.target.value })} /></div>
            <input aria-label="장소 (선택)" placeholder="장소 (선택)" maxLength={50} value={r.place} onChange={(e) => put(i, { place: e.target.value })} />
          </fieldset></li>)}</ul>
        <label>준비·이동 시간 (분)<input type="number" min="0" max="180" required value={prep} onChange={(e) => setPrep(e.target.value)} />
          <small>모든 일정에 똑같이 넣어요. 나중에 하나씩 바꿀 수 있어요.</small></label>
      </Form>
    </Sheet>
  )
}
