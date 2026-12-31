import { useCallback, useEffect, useRef, useState } from 'react'
import { Gift, Settings } from 'lucide-react'
import { api, localNow } from './api'
import { unlock } from './alarm'
import { Form, Sheet } from './ui'
import Home from './Home'
import Schedule from './Schedule'
import Goals from './Goals'
import Stats from './Stats'
import Timer from './Timer'
import Stamps from './Stamps'
import { GiftForm, Picture } from './Puzzle'
import Onboarding, { QuotaPicker, TypePicker } from './Onboarding'

const TABS = [['home', 'clock', '지금'], ['schedule', 'calendar', '일정'], ['goals', 'checklist', '목표'], ['stamps', 'puzzle', '스탬프'], ['stats', 'chart', '분석']]
const readTab = () => TABS.find(([id]) => '#' + id === location.hash)?.[0] ?? 'home'
const saved = () => { try { return JSON.parse(localStorage.getItem('session')) } catch { return null } }

export default function App() {
  const [tab, setTab] = useState(readTab)
  const [state, setState] = useState(null)
  const [error, setError] = useState('')
  const [toast, setToast] = useState('')
  const [session, setSession] = useState(saved)
  const [settings, setSettings] = useState(false)
  const [quit, setQuit] = useState(null) // 방금 그만둔 활동
  const [won, setWon] = useState(null) // 방금 받은 스탬프
  const [filled, setFilled] = useState(null) // 방금 채운 조각
  const seq = useRef(0)

  const refresh = useCallback(async () => {
    const n = ++seq.current
    try {
      const s = await api('GET', `/state?now=${localNow()}`)
      if (n === seq.current) { setState(s); setError('') }
    } catch (e) { if (n === seq.current) setError(e.message) }
  }, [])

  useEffect(() => {
    refresh()
    const id = setInterval(refresh, 20000)
    const onHash = () => { setTab(readTab()); scrollTo(0, 0) }
    addEventListener('hashchange', onHash)
    addEventListener('focus', refresh)
    return () => { clearInterval(id); removeEventListener('hashchange', onHash); removeEventListener('focus', refresh) }
  }, [refresh])

  useEffect(() => {
    if (!toast) return
    const id = setTimeout(() => setToast(''), 4000)
    return () => clearTimeout(id)
  }, [toast])

  useEffect(() => {
    if (!filled) return
    const id = setTimeout(() => setFilled(null), 3600)
    return () => clearTimeout(id)
  }, [filled])

  useEffect(() => {
    if (session) localStorage.setItem('session', JSON.stringify(session))
    else localStorage.removeItem('session')
  }, [session])

  // 버튼 한 번으로 끝나는 작업: 실패하면 알려 주고, 끝나면 새로 불러온다
  const act = useCallback(async (...args) => {
    try {
      const r = await api(...args)
      if (r?.earned) setWon(r)
      else if (args[2]?.done && r) setFilled(r) // 목표에서 바로 체크했을 때
    } catch (e) { setToast(e.message) }
    await refresh()
  }, [refresh])

  const start = (item) => { unlock(); setFilled(null); localStorage.removeItem('waiting'); setQuit(null); setSession({ item, startedAt: localNow(), since: Date.now(), spent: 0 }) }
  const shared = { state, refresh, act, setToast }

  if (state && !state.settings.tone) return <Onboarding settings={state.settings} done={refresh} />
  if (session) return (
    <Timer session={session} setSession={setSession} analysis={state?.analysis}
      onQuit={async () => { setQuit(session.item); setSession(null); location.hash = 'home'; refresh() }}
      onDone={async (r) => {
        await refresh() // 새 할당량을 받아 온 뒤에 첫 화면으로 돌아간다
        setSession(null)
        if (r.earned) setWon(r)
        else setFilled(r)
      }} />
  )
  return (
    <div className="app">
      <header className="top">
        <a href="#home" className="brand"><img src="icons/clock.png" alt="" />Time Piece</a>
        <button className="icon-btn" aria-label="설정" onClick={() => setSettings(true)} disabled={!state}><Settings size={21} /></button>
      </header>
      <nav aria-label="주 메뉴">
        {TABS.map(([id, icon, label]) => (
          <a key={id} href={'#' + id} aria-current={tab === id ? 'page' : undefined}>
            <img src={`icons/${icon}.png`} alt="" />{label}</a>
        ))}
      </nav>
      <main>
        {error && <p className="error banner" role="alert">{error} <button onClick={refresh}>다시 시도</button></p>}
        {!state ? !error && <p className="loading">불러오는 중</p>
          : tab === 'home' ? <Home {...shared} start={start} quit={quit} clearQuit={() => setQuit(null)} />
          : tab === 'schedule' ? <Schedule {...shared} />
          : tab === 'goals' ? <Goals {...shared} start={start} />
          : tab === 'stamps' ? <Stamps {...shared} />
          : <Stats {...shared} />}
      </main>
      {settings && <SettingsSheet {...shared} setWon={setWon} onClose={() => setSettings(false)} />}
      {won && <Won p={won} {...shared} onClose={() => setWon(null)} />}
      <div role="status">{filled && <Filled key={filled.count} p={filled} tone={state?.settings.tone} />}</div>
      <div className="toast" role="status">{toast && <span>{toast}</span>}</div>
    </div>
  )
}

// 활동 하나를 끝낼 때마다 조각이 멀리서 날아와 오늘 할당량의 빈자리에 들어간다. 할당량을 넘기면 자리가 하나씩 늘어난다
function Filled({ p, tone }) {
  const left = p.quota - p.count, all = Math.max(p.quota, p.count), from = Math.max(0, all - 5) // 많으면 마지막 다섯 개만
  return <div className="fill"><div>
    <span className="pieces" aria-hidden="true">{Array.from({ length: all - from }, (_, i) => i + from).map((i) =>
      <span key={i} className={i === p.count - 1 ? 'slot landing' : 'slot'}><img src="icons/puzzle.png" alt="" className={i < p.count - 1 ? 'got' : ''} />
        {i === p.count - 1 && <img src="icons/puzzle.png" alt="" className="got fresh" />}</span>)}</span>
    <b>{p.stamped ? `오늘 ${p.count}번째 조각이에요. 스탬프는 이미 받았어요.` : tone === 'stick' ? `하나 끝냈어요. 할당량까지 ${left}개 남았으니 이어서 하세요.` : `한 조각을 채웠어요! ${left}개만 더 하면 스탬프예요.`}</b>
  </div></div>
}

function Won({ p, state, act, refresh, onClose }) {
  const { settings, rewards } = state
  const number = Math.ceil(p.total / p.size), pieces = p.total - (number - 1) * p.size
  const gift = rewards.find((r) => r.id === String(number))
  const whole = pieces === p.size
  const stick = settings.tone === 'stick'
  const next = rewards.find((r) => r.id === String(number + 1))
  return (
    <Sheet title={whole ? `${number}번째 퍼즐 완성` : '오늘의 스탬프'} onClose={onClose}>
      <div className="won">
        <Picture pieces={pieces} number={number} size={p.size} fresh />
        <h3>{whole ? (stick ? `${settings.name}님, 끝까지 해냈네요. 인정합니다.` : `${settings.name}님, 마지막 조각까지 다 채웠어요!`)
          : stick ? `${settings.name}님, 해냈네요. 내일도 이만큼 하세요.` : `${settings.name}님, 정말 멋져요! 오늘의 조각을 다 채웠어요.`}</h3>
        {whole ? gift && <div className="gift"><Gift size={20} /><p><b>{gift.title}</b><small>약속한 선물을 받을 시간이에요</small></p>
            {gift.claimed ? <small>받았어요</small> : <button className="text-btn" onClick={() => act('POST', `/rewards/${number}/claim`)}>받았어요</button>}</div>
          : <p>{p.streak > 1 && `${p.streak}일 연속으로 채웠어요. `}{p.size - pieces}조각을 더 모으면 {gift ? `선물은 '${gift.title}'이에요.` : '퍼즐이 완성돼요.'}</p>}
      </div>
      {whole && !next && <GiftForm number={number + 1} label="다음 퍼즐을 완성하면 줄 선물" onSaved={refresh} />}
      {!whole && !gift && <GiftForm number={number} label="완성하면 나에게 줄 선물" onSaved={refresh} />}
      <a className="btn soft wide see" href="#stamps" onClick={onClose}>퍼즐과 달력 보기</a>
    </Sheet>
  )
}

function SettingsSheet({ setWon, state, refresh, setToast, onClose }) {
  const [name, setName] = useState(state.settings.name)
  const [end, setEnd] = useState(state.settings.day_end)
  const [tone, setTone] = useState(state.settings.tone)
  const [quota, setQuota] = useState(state.settings.quota)
  const [confirm, setConfirm] = useState(false)
  return (
    <Sheet title="설정" onClose={onClose}>
      <Form submit="저장" onSubmit={async () => {
        await api('PUT', '/settings', { name, tone, quota, day_end: end, now: localNow() }).then((r) => r.earned && setWon(r)); await refresh(); onClose()
      }}>
        <label>닉네임<input required value={name} maxLength={20} onChange={(e) => setName(e.target.value)} /></label>
        <fieldset><legend>나의 타입</legend><TypePicker value={tone} onChange={setTone} /></fieldset>
        <fieldset><legend>하루 할당량</legend><QuotaPicker value={quota} onChange={setQuota} /></fieldset>
        <label>하루를 마치는 시간<input type="time" required value={end} onChange={(e) => setEnd(e.target.value)} />
          <small>남은 일정이 없으면 이 시간까지를 빈 시간으로 계산해요.</small></label>
      </Form>
      <dl className="facts">
        <div><dt>AI 추천</dt><dd>{state.ai ? '연결됨' : '연결 안 됨. 기록을 바탕으로 추천해요.'}</dd></div>
        <div><dt>저장 위치</dt><dd>{{ supabase: 'Supabase', visitor: '체험용 임시 저장. 공유가 끝나면 사라져요.', browser: '이 브라우저. 방문 기록과 사이트 데이터를 지우면 함께 사라져요.' }[state.storage] ?? '이 컴퓨터'}</dd></div>
      </dl>
      {!confirm ? <button className="text-btn danger" onClick={() => setConfirm(true)}>모든 데이터 지우기</button>
        : <div className="confirm"><p>일정, 목표, 활동 기록, 스탬프와 선물이 모두 사라지고 되돌릴 수 없어요.</p>
          <button className="btn soft" onClick={() => setConfirm(false)}>취소</button>
          <button className="btn red" onClick={async () => {
            try { await api('DELETE', '/data'); await refresh(); setToast('모든 데이터를 지웠어요.'); onClose() }
            catch (e) { setToast(e.message); onClose() }
          }}>모두 지우기</button></div>}
    </Sheet>
  )
}
