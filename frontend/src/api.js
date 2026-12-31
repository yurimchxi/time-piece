const pad = (n) => String(n).padStart(2, '0')
export const dayString = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
// 서버는 사용자의 현지 시각을 그대로 쓴다 (시간대 표시 없음)
export const localNow = (d = new Date()) => `${dayString(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`

// 임시 주소로 쓸 때 연결이 잠깐 끊기면 서버까지 닿지 않은 요청(530)만 다시 보낸다
async function send(url, options, tries = 3) {
  const res = await fetch(url, options)
  if (res.status !== 530 || tries <= 1) return res
  await new Promise((done) => setTimeout(done, 1200))
  return send(url, options, tries - 1)
}

export async function api(method, path, body) {
  if (import.meta.env.VITE_LOCAL) { // 웹 버전: 서버 없이 이 브라우저에서 처리한다
    const { handle } = await import('./local/server.js')
    return handle(method, path, body, dayString())
  }
  let res
  try {
    res = await send('/api' + path, {
      method,
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    })
  } catch {
    throw new Error('서버에 연결하지 못했어요. 앱을 켠 컴퓨터의 검은 창이 열려 있는지 확인해 주세요.')
  }
  if (res.status === 204) return null
  const data = await res.json().catch(() => null)
  if (res.status === 530) throw new Error('앱을 켠 컴퓨터와 연결이 끊겼어요. 공유가 켜져 있는지 확인해 주세요.')
  if (!res.ok) {
    const d = data?.detail
    const own = Array.isArray(d) && d.find((x) => x.type === 'value_error')
    throw new Error(own ? own.msg.replace('Value error, ', '')
      : typeof d === 'string' ? d
      : res.status === 422 ? '입력한 내용을 다시 확인해 주세요.' : '요청을 처리하지 못했어요. 잠시 후 다시 시도해 주세요.')
  }
  return data
}

export function duration(min) {
  if (min < 60) return `${min}분`
  return `${Math.floor(min / 60)}시간${min % 60 ? ` ${min % 60}분` : ''}`
}
export const DAYS = ['월', '화', '수', '목', '금', '토', '일']
export const PLACES = ['집', '학교', '회사', '카페', '이동 중']
export const CATEGORIES = ['공부', '과제', '업무', '건강', '취미', '생활', '휴식']
