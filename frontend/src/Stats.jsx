import { duration } from './api'
import { Empty } from './ui'

export default function Stats({ state: { stats: s } }) {
  if (!s.total) return <><div className="head"><h1>분석</h1></div>
    <Empty icon="chart" title="아직 기록이 없어요"><p>추천 활동을 하나 끝내면 여기에 시간이 쌓여요.</p><a className="btn" href="#home">지금 활동 고르기</a></Empty></>
  const max = Math.max(...s.days.map((d) => d.minutes), 1)
  const catMax = Math.max(...s.categories.map((c) => c.minutes), 1)
  const diff = s.week_minutes - s.last_minutes
  return <>
    <div className="head"><h1>분석</h1></div>
    <div className="stats">
      <section className="card week-card">
        <h2 className="label"><img src="icons/chart.png" alt="" />이번 주에 채운 시간</h2>
        <p className="big">{s.week_minutes >= 60 && <>{Math.floor(s.week_minutes / 60)}<small>시간 </small></>}{s.week_minutes % 60}<small>분</small></p>
        <p className="note">활동 {s.done}개를 끝냈어요{s.rate != null && `. 완료율 ${s.rate}%`}
          {s.last_minutes > 0 && `. 지난주 전체보다 ${duration(Math.abs(diff))} ${diff >= 0 ? '많아요' : '적어요'}`}</p>
        <ol className="chart">{s.days.map((d) => <li key={d.label} className={d.today ? 'today' : ''} aria-label={`${d.label}요일 ${d.minutes}분`}>
          <span>{d.minutes || ''}</span><i style={{ height: `${(d.minutes / max) * 100}%` }} /><b>{d.label}</b></li>)}</ol>
      </section>
      <section className="card"><h2 className="label">나의 패턴</h2>
        {s.insights.length ? <ul className="insights">{s.insights.map((t) => <li key={t}>{t}</li>)}</ul>
          : <p className="wait">같은 시간대나 종류의 기록이 3개씩 모이면 패턴을 알려 드려요.</p>}
        <h3>시간대별 완료율</h3>
        <ul className="meters">{s.buckets.map((b) => <li key={b.label}><span>{b.label}</span><i><u style={{ width: `${b.rate ?? 0}%` }} /></i><b>{b.count ? `${b.rate}%` : '기록 없음'}</b></li>)}</ul>
      </section>
      <section className="card"><h2 className="label">이번 주 활동 종류</h2>
        {s.categories.length ? <ul className="meters">{s.categories.map((c) => <li key={c.label}><span>{c.label}</span><i><u style={{ width: `${(c.minutes / catMax) * 100}%` }} /></i><b>{duration(c.minutes)}</b></li>)}</ul>
          : <p className="wait">이번 주에는 아직 기록이 없어요.</p>}</section>
      <section className="card"><h2 className="label">최근 기록</h2>
        <ul className="recent">{s.recent.map((r) => <li key={r.id}><time>{r.started_at.slice(5, 10).replace('-', '.')}</time><span>{r.title}</span><b>{r.completed ? `${r.actual}분` : '중단'}</b></li>)}</ul></section>
    </div>
  </>
}
