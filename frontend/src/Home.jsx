import { useEffect, useRef, useState } from 'react'
import { ArrowRight, Clock, MapPin, RefreshCw, Sparkles } from 'lucide-react'
import { api, dayString, duration, localNow, PLACES } from './api'
import { Choices } from './ui'
import Nudge from './Nudge'

const ENERGY = [[1, '지쳤어요'], [2, '보통이에요'], [3, '집중돼요']]

const WAIT = 10 * 60 * 1000 // 추천을 보고 이만큼 시작하지 않으면 말을 건다
const read = () => { try { return JSON.parse(localStorage.getItem('waiting')) } catch { return null } }
// 최근에 나온 멘트 번호. 같은 말이 금방 되풀이되지 않게 한다.
const said = () => { try { return JSON.parse(localStorage.getItem('said')) ?? [] } catch { return [] } }

export default function Home({ state, act, start, quit, clearQuit }) {
  const { analysis: a, settings, progress: p } = state
  const [nudge, setNudge] = useState(null)
  const [resting, setResting] = useState(() => localStorage.getItem('rest') === dayString())
  const skips = useRef(0)
  const [place, setPlace] = useState(() => PLACES.find((v) => v === localStorage.getItem('place')) ?? '학교')
  const [energy, setEnergy] = useState(2)
  const [minutes, setMinutes] = useState(null) // 갑자기 생긴 시간을 직접 고른 경우
  const [rec, setRec] = useState(null)
  const [at, setAt] = useState(0)
  const [asking, setAsking] = useState(false)
  const [error, setError] = useState('')
  const seq = useRef(0)
  const usable = minutes ?? a.usable
  const empty = !state.events.length && !state.goals.length && !state.stats.total

  async function load(use_ai = false) {
    const n = ++seq.current
    setNudge(null)
    setAsking(use_ai)
    try {
      const r = await api('POST', '/recommend', { now: localNow(), place, energy, minutes, use_ai })
      if (n === seq.current) { setRec(r); setAt(0); setError('') }
    } catch (e) { if (n === seq.current) setError(e.message) }
    if (n === seq.current) setAsking(false)
  }
  // 상황이 바뀌면 다시 추천한다. 1분마다 바뀌는 잔여시간은 지금 카드가 안 맞을 때만 반영한다.
  const goalsKey = state.goals.map((g) => g.id + g.steps.filter((s) => !s.done).length).join()
  useEffect(() => { load() }, [place, energy, minutes, goalsKey, state.events.length, a.status, a.until, state.stats.total])
  const fits = !rec || (rec.items[at] ? rec.items[at].minutes <= usable : usable < 3)
  useEffect(() => { if (!fits) load() }, [fits])

  const pick = rec?.items[at]

  // 추천을 처음 본 시각을 빈 시간마다 기억한다. 탭을 옮기거나 새로고침해도 이어진다.
  const slot = `${dayString()}|${a.until}|${minutes ?? ''}`
  const wait = () => localStorage.setItem('waiting', JSON.stringify({ slot, at: Date.now() }))
  async function speak(reason, item = pick) {
    const w = read(), n = seq.current
    try {
      const r = await api('POST', '/nudge', { now: localNow(), place, energy, minutes, reason, recent: said(),
        waited: w ? Math.floor((Date.now() - w.at) / 60000) : 0, exclude: item?.key ?? null })
      if (n === seq.current) {
        setNudge(r)
        localStorage.setItem('said', JSON.stringify([r.id, ...said()].slice(0, 8)))
      }
      wait()
    } catch (e) { setError(e.message) }
  }
  useEffect(() => {
    if (!pick || nudge || asking) return
    if (quit) { clearQuit(); speak('quit', quit); return }
    const w = read()
    if (w?.slot !== slot) wait()
    else if (!p.stamped && !resting && Date.now() - w.at >= WAIT) speak('idle')
  }, [state, rec])

  function skip() {
    skips.current += 1
    if (skips.current % 3 === 0 && !p.stamped) speak('skip')
    else setAt((at + 1) % rec.items.length)
  }
  function rest() {
    localStorage.setItem('rest', dayString())
    setResting(true); setNudge(null)
  }
  return (
    <div className="home">
      <section className="hello">
        <h1>{settings.name ? `${settings.name}님, 지금 무엇을 할까요?` : '지금, 무엇을 할까요?'}</h1>
        <p>{new Date().toLocaleDateString('ko-KR', { month: 'long', day: 'numeric', weekday: 'long' })}</p>
      </section>

      <a className="card quota" href="#stamps">
        <span className="pieces" aria-hidden="true">{Array.from({ length: p.quota }, (_, i) =>
          <img key={i} src="icons/puzzle.png" alt="" className={i < p.count ? 'got' : ''} />)}</span>
        <span><b>{p.stamped ? '오늘 스탬프를 받았어요' : `오늘 할당량 ${p.count}/${p.quota}`}</b>
          <small>{p.streak ? `${p.streak}일 연속 달성 중, ` : ''}퍼즐 {p.total % p.size}/{p.size}조각</small></span>
      </a>

      <section className="card now" aria-label="남은 시간">
        <img className="art" src="icons/clock.png" alt="" />
        <Now a={a} minutes={minutes} />
        <div className="sudden">
          <span id="sudden">시간이 갑자기 생겼나요?</span>
          <Choices label="직접 고른 빈 시간" value={minutes} options={[[10, '10분'], [20, '20분'], [30, '30분'], [60, '1시간']]}
            onChange={(v) => setMinutes(v === minutes ? null : v)} />
        </div>
      </section>

      <section className="context" aria-label="지금 상황">
        <div><h2><MapPin size={15} />지금 있는 곳</h2>
          <Choices label="지금 있는 곳" options={PLACES} value={place}
            onChange={(v) => { setPlace(v); skips.current = 0; localStorage.setItem('place', v) }} /></div>
        <div><h2><Sparkles size={15} />컨디션</h2>
          <Choices label="컨디션" options={ENERGY} value={energy} onChange={setEnergy} /></div>
      </section>

      <section className="card pick" aria-label="추천 활동" aria-live="polite" aria-busy={asking}>
        <h2 className="label"><Sparkles size={16} />{rec?.source === 'ai' ? 'AI 추천' : '맞춤 추천'}</h2>
        {error ? <p className="error" role="alert">{error}</p>
          : asking ? <p className="wait">AI가 일정과 기록을 보고 고르는 중이에요</p>
          : nudge ? <Nudge data={nudge} name={settings.name} tone={settings.tone} start={start} back={() => setNudge(null)} rest={rest} />
          : pick ? <>
            <h3>{pick.title}</h3>
            <p className="meta"><b>{pick.minutes}분</b>{pick.goal && pick.goal !== pick.title && <span>{pick.goal}</span>}<span>{pick.category}</span></p>
            <ul>{pick.reasons.map((r) => <li key={r}>{r}</li>)}</ul>
            <div className="row">
              <button className="btn" onClick={() => start(pick)}>바로 시작하기 <ArrowRight size={17} /></button>
              {rec.items.length > 1 && <button className="btn soft" onClick={skip}>
                <RefreshCw size={16} />다른 활동</button>}
            </div>
            <img className="art" src="icons/puzzle-spark.png" alt="" />
          </> : rec && <p className="wait">{a.status === 'busy' ? '일정이 끝나면 빈 시간에 맞는 활동을 추천할게요. 일찍 끝났다면 위에서 시간을 골라 주세요.'
              : a.next ? '다음 일정을 준비할 시간이에요.' : '오늘은 여기까지예요. 푹 쉬세요.'}</p>}
        {pick && !nudge && !asking && !error && <button className="text-btn heavy" onClick={() => speak('heavy')}>지금은 부담돼요</button>}
        {resting && !p.stamped && !nudge && <p className="hint">오늘은 먼저 말을 걸지 않을게요. 하고 싶어지면 언제든 시작하세요.</p>}
        {rec?.notice && !asking && <p className="hint">{rec.notice}</p>}
        {state.ai && pick && !asking && !nudge && <button className="text-btn" onClick={() => load(true)}>AI에게 추천받기</button>}
      </section>

      <section className="card today">
        <h2 className="label"><img src="icons/calendar.png" alt="" />오늘의 일정<a href="#schedule">모두 보기</a></h2>
        {state.today.length ? <ol className="timeline">{state.today.map((e) => {
          const now = localNow().slice(11, 16)
          const mark = e.start_at <= now && now < e.end_at ? 'on' : e.end_at <= now ? 'past' : e.id === a.next?.id ? 'next' : ''
          return <li key={e.id} className={mark}><time>{e.start_at}</time><span>{e.title}</span>
            {mark === 'on' ? <em>진행 중</em> : mark === 'next' ? <em>다음</em> : null}</li>
        })}</ol>
          : <p className="wait">오늘은 등록된 일정이 없어요. <a href="#schedule">일정 추가하기</a></p>}
        {empty && <div className="sample"><p>처음이라면 예시 일정, 목표, 기록으로 먼저 둘러볼 수 있어요. 설정에서 언제든 지울 수 있어요.</p>
          <button className="btn soft" onClick={() => act('POST', `/sample?now=${localNow()}`)}>예시로 둘러보기</button></div>}
      </section>
    </div>
  )
}

function Now({ a, minutes }) {
  if (minutes) return <Big label="직접 고른 시간" value={minutes} note="이 시간에 맞춰 추천할게요." />
  if (a.status === 'busy') return <Big label={`${a.current.title} 진행 중`} value={a.left} suffix=" 뒤 끝나요"
    note={a.next ? `다음 일정은 ${a.next.start_at} ${a.next.title}` : '이후에는 일정이 없어요.'} />
  if (a.status === 'over') return <Big label="오늘 하루 끝" value={0} note="내일의 빈틈에서 다시 만나요." />
  return <>
    <Big label={a.next ? `${a.next.title}까지` : `하루를 마치는 ${a.until}까지`} value={a.gap} />
    {a.prep > 0 ? <div className="split">
      <div className="bar" aria-hidden="true"><i style={{ flexGrow: a.usable }} /><i style={{ flexGrow: a.prep }} /></div>
      <p><b>활용 {duration(a.usable)}</b><span>준비·이동 {duration(a.prep)}</span></p></div>
      : <p className="note">모두 활용할 수 있는 시간이에요.</p>}
  </>
}

function Big({ label, value, suffix, note }) {
  const h = Math.floor(value / 60), m = value % 60
  return <>
    <h2 className="label"><Clock size={16} /><span>{label}</span></h2>
    <p className="big">{h > 0 && <>{h}<small>시간 </small></>}{(m > 0 || !h) && <>{m}<small>분</small></>}{suffix && <small className="suffix">{suffix}</small>}</p>
    {note && <p className="note">{note}</p>}
  </>
}
