import { ArrowRight } from 'lucide-react'

export const LEVELS = { 1: '쉬움', 2: '보통', 3: '어려움' }

export default function Nudge({ data, name, tone, start, back, rest }) {
  const e = data.easy
  return (
    <div className={`nudge ${tone}`}>
      <p className="from">{name}님에게</p>
      <h3>{data.message}</h3>
      <p>{data.fact}</p>
      {e && <div className="easy">
        <h4>부담스러우시다면 이건 어때요?</h4>
        <p className="title">{e.title}</p>
        <p className="meta"><b>{e.minutes}분</b><span>난이도 {LEVELS[e.difficulty]}</span>{e.goal && e.goal !== e.title && <span>{e.goal}</span>}</p>
        {e.partial && <p className="note">{e.reasons[0]}</p>}
        <button className="btn" onClick={() => start(e)}>이걸로 할게요 <ArrowRight size={17} /></button>
      </div>}
      <div className="row">
        <button className="btn soft" onClick={back}>원래 추천 보기</button>
        <button className="text-btn" onClick={rest}>오늘은 쉴게요</button>
      </div>
    </div>
  )
}
