import { useState } from 'react'
import { api, localNow } from './api'
import { Choices, Form } from './ui'

const TYPES = [
  ['carrot', '당근형', '다정한 격려가 힘이 돼요', '시작한 것만으로도 잘했어요. 5분만 더 해 볼까요?'],
  ['stick', '채찍형', '현실적인 한마디가 필요해요', '계획만으로는 아무것도 끝나지 않아요. 지금 시작하세요.'],
]

export function TypePicker({ value, onChange }) {
  return <div className="types" role="group" aria-label="나의 타입">{TYPES.map(([id, name, desc, line]) =>
    <button type="button" key={id} aria-pressed={value === id} onClick={() => onChange(id)}>
      <b>{name}</b><span>{desc}</span><q>{line}</q></button>)}</div>
}

export function QuotaPicker({ value, onChange }) {
  return <Choices label="하루 할당량" value={value} onChange={onChange} options={[1, 2, 3, 4, 5].map((n) => [n, `${n}개`])} />
}

export default function Onboarding({ settings, done }) {
  const [name, setName] = useState(settings.name)
  const [tone, setTone] = useState('')
  const [gift, setGift] = useState('')
  const [quota, setQuota] = useState(settings.quota)
  return (
    <main className="onboard">
      <img src="icons/hero.png" alt="" />
      <h1>반가워요. 어떻게 도와드릴까요?</h1>
      <Form submit="시작하기" onSubmit={async () => {
        if (!tone) throw new Error('당근형과 채찍형 가운데 하나를 골라 주세요.')
        await api('PUT', '/settings', { name, tone, quota, day_end: settings.day_end, now: localNow() })
        if (gift.trim()) await api('PUT', '/rewards/1', { title: gift })
        await done()
      }}>
        <label>닉네임<input required maxLength={20} value={name} onChange={(e) => setName(e.target.value)} placeholder="뭐라고 불러 드릴까요?" /></label>
        <fieldset><legend>나의 타입</legend><TypePicker value={tone} onChange={setTone} /></fieldset>
        <fieldset><legend>하루 할당량</legend><QuotaPicker value={quota} onChange={setQuota} />
          <small>하루에 이만큼 활동을 끝내면 스탬프를 받아요.</small></fieldset>
        <label>퍼즐을 완성하면 나에게 줄 선물 (선택)<input maxLength={60} value={gift} onChange={(e) => setGift(e.target.value)} placeholder="예: 갖고 싶던 운동화 사기" />
          <small>스탬프 31개를 모으면 퍼즐 하나가 완성돼요. 나중에 정해도 괜찮아요.</small></label>
      </Form>
      <p className="hint">나중에 설정에서 언제든 바꿀 수 있어요.</p>
    </main>
  )
}
