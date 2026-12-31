import { useEffect, useState } from 'react'
import { Megaphone, Pause, Play } from 'lucide-react'
import { api, dayString, localNow } from './api'
import { alertMode, announce, askPopup, buzz, popup, ring, setAlertMode, unlock } from './alarm'
import { Choices } from './ui'

const clock = (s) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`

const DONE = [660, 880, 1100], NEXT = [880, 660, 880, 660]
const spoken = (hhmm) => { // 15:30 → 오후 3시 30분
  const [h, m] = hhmm.split(':').map(Number)
  return `${h < 12 ? '오전' : '오후'} ${h % 12 || 12}시${m ? ` ${m}분` : ''}`
}

export default function Timer({ session, setSession, analysis, onDone, onQuit }) {
  const { item, since, spent } = session
  const [, tick] = useState(0)
  const [ask, setAsk] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [mode, setMode] = useState(alertMode)
  const sound = mode !== 'off'
  const [demo, setDemo] = useState(false) // 무음 알림 미리 보기
  const [heard, setHeard] = useState('') // 확인을 누른 알림
  useEffect(() => { const id = setInterval(() => tick((n) => n + 1), 500); return () => clearInterval(id) }, [])

  // 화면이 꺼지거나 새로고침해도 맞도록 시작 시각으로 계산한다
  const ms = spent + (since ? Date.now() - since : 0)
  const used = Math.floor(ms / 1000), total = item.minutes * 60, left = total - used
  const over = left <= 0

  // 다음 일정을 준비할 시각. 타이머를 켠 뒤에 다가온 것만 알린다
  const event = analysis?.current ?? analysis?.next
  const prepAt = event ? new Date(`${dayString()}T${event.start_at}`).getTime() - event.prep * 60000 : null
  const coming = prepAt > new Date(session.startedAt).getTime()
  const prepare = coming && Date.now() >= prepAt

  useEffect(() => {
    const wait = total * 1000 - spent - (since ? Date.now() - since : 0)
    if (sound && since && wait > 0) return ring(wait, DONE)
  }, [sound, since, spent, total])
  useEffect(() => {
    const wait = prepAt - Date.now()
    if (sound && coming && wait > 0) return ring(wait, NEXT)
  }, [sound, coming, prepAt])
  useEffect(() => { if (over) buzz() }, [over])
  useEffect(() => { if (prepare) buzz() }, [prepare])
  const alarm = prepare ? `다음 일정을 수행해야 해요. ${event.start_at} ${event.title}` : over ? '시간이 다 됐어요. 끝냈다면 기록해 주세요.' : ''
  useEffect(() => {
    if (!alarm) return
    const title = document.title
    document.title = prepare ? '다음 일정을 수행해야 해요' : '시간이 다 됐어요'
    return () => { document.title = title }
  }, [alarm])

  // 집중하느라 못 들을 수 있어서, 확인을 누를 때까지 말로 다섯 번 알린다. 멈춰 둔 타이머는 시간이 다 됐다고 조르지 않는다
  const words = prepare ? `다음 일정을 수행해야 해요. ${spoken(event.start_at)}, ${event.title}.` : alarm
  const calling = !!alarm && heard !== alarm && (prepare || !!since)
  useEffect(() => {
    if (!calling) return
    return sound ? announce(words, prepare ? NEXT : DONE, { voice: mode === 'voice', times: 5, chimed: true }) : popup(alarm)
  }, [mode, calling, words])
  useEffect(() => {
    if (!demo) return
    const close = popup('다음 일정을 수행해야 해요.'), id = setTimeout(() => setDemo(false), 4000)
    return () => { clearTimeout(id); close() }
  }, [demo])

  const pause = () => setSession({ ...session, spent: ms, since: null })
  const resume = () => setSession({ ...session, since: Date.now() })

  async function save(completed, rating = null) {
    setBusy(true); setError('')
    try {
      const r = await api('POST', '/records', { title: item.title, category: item.category, step_id: item.step_id, planned: item.minutes,
        actual: Math.min(1440, completed ? Math.max(1, Math.round(used / 60)) : Math.floor(used / 60)),
        completed, partial: !!item.partial, rating, started_at: session.startedAt, now: localNow() })
      if (completed) onDone(r)
      else onQuit()
    } catch (e) { setError(e.message); setBusy(false) }
  }
  const R = 130, C = 2 * Math.PI * R
  return (
    <main className={calling || demo ? 'timer calling' : 'timer'} onPointerDown={unlock}>
      <p className="meta">{item.goal && item.goal !== item.title ? item.goal : item.category}</p>
      <h1>{item.title}</h1>
      <div className="dial">
        <svg viewBox="0 0 280 280" aria-hidden="true"><circle cx="140" cy="140" r={R} />
          <circle className="go" cx="140" cy="140" r={R} strokeDasharray={C} strokeDashoffset={C * Math.min(1, used / total)} /></svg>
        <div role="timer"><strong>{left >= 0 ? clock(left) : `+${clock(-left)}`}</strong>
          <span>{!since ? '잠시 멈춤' : left >= 0 ? `${item.minutes}분 중` : '예상보다 지났어요'}</span></div>
      </div>
      <div role="alert">{alarm && <p className="alarm">{alarm}</p>}</div>
      {calling && <button className="btn soft" onClick={() => setHeard(alarm)}>확인했어요</button>}
      {ask ? <div className="rating"><h2>이 활동은 어땠나요?</h2>
        <div className="row">{[[3, '좋았어요'], [2, '보통이에요'], [1, '별로예요']].map(([v, t]) =>
          <button key={v} className="btn soft" disabled={busy} onClick={() => save(true, v)}>{t}</button>)}</div>
        <button className="text-btn" disabled={busy} onClick={() => { setAsk(false); resume() }}>계속하기</button></div>
        : <><div className="row">
          <button className="btn soft" onClick={since ? pause : resume}>{since ? <><Pause size={17} />일시정지</> : <><Play size={17} />계속하기</>}</button>
          <button className="btn" onClick={() => { pause(); setAsk(true) }}>끝냈어요</button></div>
          <button className="text-btn" disabled={busy} onClick={() => used < 30 ? onQuit() : save(false)}>그만하기</button></>}
      <Choices label="알림 방법" value={mode} onChange={(m) => { setAlertMode(m); setMode(m); if (m === 'off') askPopup() }}
        options={[['voice', '음성'], ['beep', '알림음'], ['off', '무음']]} />
      {!calling && <button className="text-btn sound" onClick={() => sound ? announce('다음 일정을 수행해야 해요.', NEXT, { voice: mode === 'voice' }) : setDemo(true)}>
        <Megaphone size={17} />알림 미리 보기</button>}
      {error && <p className="error" role="alert">{error}</p>}
    </main>
  )
}
