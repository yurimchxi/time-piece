import { useEffect, useState } from 'react'
import { Pause, Play, Volume2, VolumeX } from 'lucide-react'
import { api, dayString, localNow } from './api'
import { buzz, ring, setSound, soundOn, unlock } from './alarm'

const clock = (s) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`

export default function Timer({ session, setSession, analysis, onDone, onQuit }) {
  const { item, since, spent } = session
  const [, tick] = useState(0)
  const [ask, setAsk] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [sound, turn] = useState(soundOn)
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
    if (sound && since && wait > 0) return ring(wait, [660, 880, 1100])
  }, [sound, since, spent, total])
  useEffect(() => {
    const wait = prepAt - Date.now()
    if (sound && coming && wait > 0) return ring(wait, [880, 660, 880, 660])
  }, [sound, coming, prepAt])
  useEffect(() => { if (over) buzz() }, [over])
  useEffect(() => { if (prepare) buzz() }, [prepare])
  const alarm = prepare ? `다음 일정 준비할 시간이에요. ${event.start_at} ${event.title}` : over ? '시간이 다 됐어요. 끝냈다면 기록해 주세요.' : ''
  useEffect(() => {
    if (!alarm) return
    const title = document.title
    document.title = prepare ? '다음 일정 준비할 시간이에요' : '시간이 다 됐어요'
    return () => { document.title = title }
  }, [alarm])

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
    <main className="timer" onPointerDown={unlock}>
      <p className="meta">{item.goal && item.goal !== item.title ? item.goal : item.category}</p>
      <h1>{item.title}</h1>
      <div className="dial">
        <svg viewBox="0 0 280 280" aria-hidden="true"><circle cx="140" cy="140" r={R} />
          <circle className="go" cx="140" cy="140" r={R} strokeDasharray={C} strokeDashoffset={C * Math.min(1, used / total)} /></svg>
        <div role="timer"><strong>{left >= 0 ? clock(left) : `+${clock(-left)}`}</strong>
          <span>{!since ? '잠시 멈춤' : left >= 0 ? `${item.minutes}분 중` : '예상보다 지났어요'}</span></div>
      </div>
      <div role="alert">{alarm && <p className="alarm">{alarm}</p>}</div>
      {ask ? <div className="rating"><h2>이 활동은 어땠나요?</h2>
        <div className="row">{[[3, '좋았어요'], [2, '보통이에요'], [1, '별로예요']].map(([v, t]) =>
          <button key={v} className="btn soft" disabled={busy} onClick={() => save(true, v)}>{t}</button>)}</div>
        <button className="text-btn" disabled={busy} onClick={() => { setAsk(false); resume() }}>계속하기</button></div>
        : <><div className="row">
          <button className="btn soft" onClick={since ? pause : resume}>{since ? <><Pause size={17} />일시정지</> : <><Play size={17} />계속하기</>}</button>
          <button className="btn" onClick={() => { pause(); setAsk(true) }}>끝냈어요</button></div>
          <button className="text-btn" disabled={busy} onClick={() => used < 30 ? onQuit() : save(false)}>그만하기</button></>}
      <button className="text-btn sound" aria-pressed={sound} onClick={() => { setSound(!sound); turn(!sound) }}>
        {sound ? <Volume2 size={17} /> : <VolumeX size={17} />}알림 소리 {sound ? '켜짐' : '꺼짐'}</button>
      {error && <p className="error" role="alert">{error}</p>}
    </main>
  )
}
