import { useEffect, useRef, useState } from 'react'
import { Gift } from 'lucide-react'
import { api, dayString } from './api'
import { Form } from './ui'

// 30조각(6x5)은 그림을 채우고, 마지막 31번째는 시계에서 빠져 있던 퍼즐 조각이다.
const W = 6, H = 5, S = 100
const ORDER = [14, 3, 22, 8, 27, 11, 0, 19, 25, 6, 16, 29, 9, 2, 20, 12, 24, 5, 17, 28, 7, 13, 23, 1, 18, 10, 26, 4, 21, 15]
const COLORS = ['#cfe0fd', '#dcd6fb', '#c9ecec', '#fbdcd6', '#fbeac4', '#d3efd0']

function edge([x, y], [x2, y2], nx, ny, out) {
  if (!out) return `L${x2} ${y2}`
  const p = (t, h) => `${x + (x2 - x) * t + nx * h * S * out} ${y + (y2 - y) * t + ny * h * S * out}`
  return `L${p(.4, 0)}C${p(.4, .04)} ${p(.34, .07)} ${p(.34, .12)}C${p(.34, .24)} ${p(.66, .24)} ${p(.66, .12)}C${p(.66, .07)} ${p(.6, .04)} ${p(.6, 0)}L${x2} ${y2}`
}
const across = (c, r) => (r <= 0 || r >= H ? 0 : (c + r) % 2 ? 1 : -1) // 위아래로 맞닿는 변
const down = (c, r) => (c <= 0 || c >= W ? 0 : (c * 2 + r) % 3 ? 1 : -1) // 좌우로 맞닿는 변
const SHAPES = Array.from({ length: W * H }, (_, i) => {
  const c = i % W, r = Math.floor(i / W), x = c * S, y = r * S
  return `M${x} ${y}` + edge([x, y], [x + S, y], 0, 1, across(c, r)) + edge([x + S, y], [x + S, y + S], 1, 0, down(c + 1, r))
    + edge([x + S, y + S], [x, y + S], 0, 1, across(c, r + 1)) + edge([x, y + S], [x, y], 1, 0, down(c, r)) + 'Z'
})

export function Picture({ pieces, number, size, fresh }) {
  const id = `cut-${number}-${pieces}-${fresh ? 'f' : 's'}`
  const got = ORDER.slice(0, pieces)
  const whole = pieces >= size
  const flying = fresh && !whole && pieces > 0 ? got.at(-1) : -1 // 방금 받은 조각은 멀리서 날아온다
  const color = COLORS[(number - 1) % COLORS.length], center = `${(flying % W) * S + S / 2}px ${Math.floor(flying / W) * S + S / 2}px`
  return (
    <svg className="picture" viewBox="-3 -3 606 506" role="img" aria-label={`퍼즐 ${size}조각 중 ${pieces}조각을 모았어요`}>
      <clipPath id={id}>{got.filter((i) => i !== flying).map((i) => <path key={i} d={SHAPES[i]} />)}</clipPath>
      {SHAPES.map((d, i) => <path key={i} d={d} fill={got.includes(i) && i !== flying ? color : '#f3f7ff'} />)}
      <image href="icons/puzzle-picture.png" x="14" y="8" width="572" height="484" clipPath={`url(#${id})`} />
      {whole && <image className={fresh ? 'drop' : ''} href="icons/puzzle-last.png" x="14" y="8" width="572" height="484" />}
      {SHAPES.map((d, i) => <path key={i} d={d} fill="none" stroke={got.includes(i) ? '#ffffffb0' : '#c3d2ec'} strokeWidth="2" />)}
      {flying >= 0 && <g className="fly" style={{ transformOrigin: center }}>
        <clipPath id={`${id}-new`}><path d={SHAPES[flying]} /></clipPath>
        <path d={SHAPES[flying]} fill={color} />
        <image href="icons/puzzle-picture.png" x="14" y="8" width="572" height="484" clipPath={`url(#${id}-new)`} />
        <path className="new" d={SHAPES[flying]} fill="none" stroke="#2f66e0" strokeWidth="5" strokeLinejoin="round" />
      </g>}
    </svg>
  )
}

export function GiftForm({ number, value = '', label, onSaved }) {
  const [title, setTitle] = useState(value)
  return (
    <Form submit="선물 정하기" onSubmit={async () => { await api('PUT', `/rewards/${number}`, { title }); await onSaved() }}>
      <label>{label}<input required maxLength={60} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="예: 갖고 싶던 운동화 사기" /></label>
    </Form>
  )
}

// 오늘 받은 조각은 하루에 한 번, 그림이 화면에 보일 때 날아온다. 휴대폰에서는 그림이 달력 아래에 있어서 보일 때까지 기다린다.
function Arriving({ pieces, ...rest }) {
  const box = useRef()
  const [state, setState] = useState(() => (localStorage.getItem('flown') === dayString() ? 'done' : 'waiting'))
  useEffect(() => {
    if (state !== 'waiting') return
    const watch = new IntersectionObserver(([e]) => {
      if (!e.isIntersecting) return
      localStorage.setItem('flown', dayString())
      setState('fly')
    }, { threshold: .6 })
    watch.observe(box.current)
    return () => watch.disconnect()
  }, [state])
  return <div ref={box} className="arriving"><Picture {...rest} pieces={state === 'waiting' ? pieces - 1 : pieces} fresh={state === 'fly'} /></div>
}

export function PuzzleCard({ state, refresh, act }) {
  const { total, size, stamped } = state.progress
  const done = Math.floor(total / size), pieces = total % size, number = done + 1
  const reward = (n) => state.rewards.find((r) => r.id === String(n))
  const mine = reward(number)
  const [editing, setEditing] = useState(false)
  const left = size - pieces
  return <>
    <section className="card puzzle">
      <h2 className="label"><img src="icons/puzzle.png" alt="" />{number}번째 퍼즐<em>{pieces}/{size}조각</em></h2>
      {stamped && pieces > 0 ? <Arriving pieces={pieces} number={number} size={size} /> : <Picture pieces={pieces} number={number} size={size} />}
      {mine && !editing ? <div className="gift"><Gift size={20} /><p><b>{mine.title}</b><small>{left}조각을 더 모으면 받는 선물</small></p>
        <button className="text-btn" onClick={() => setEditing(true)}>바꾸기</button></div>
        : <GiftForm key={number} number={number} value={mine?.title} label="이 퍼즐을 완성하면 나에게 줄 선물"
          onSaved={async () => { await refresh(); setEditing(false) }} />}
    </section>
    {done > 0 && <section className="card"><h2 className="label">완성작</h2>
      <ul className="gallery">{Array.from({ length: done }, (_, i) => done - i).map((n) => { const r = reward(n); return <li key={n}>
        {stamped && !pieces && n === done ? <Arriving pieces={size} number={n} size={size} /> : <Picture pieces={size} number={n} size={size} />}
        <div><b>{n}번째 퍼즐</b><span>{r ? r.title : '정해 둔 선물이 없어요'}</span>
          {r && (r.claimed ? <small>{r.claimed_on.slice(5).replace('-', '.')}에 받았어요</small>
            : <button className="btn soft" onClick={() => act('POST', `/rewards/${n}/claim`)}>선물 받았어요</button>)}</div></li> })}</ul>
    </section>}
  </>
}
