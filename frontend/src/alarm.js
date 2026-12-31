// 타이머 알림: 소리와 진동. 소리는 오디오 시계에 미리 예약해서, 다른 탭을 보고 있어도 제때 울린다.
let ctx = null

export const soundOn = () => localStorage.getItem('sound') !== 'off'
export const setSound = (on) => localStorage.setItem('sound', on ? 'on' : 'off')

// 브라우저는 사용자가 화면을 누른 뒤에만 소리를 허락한다. 누를 때마다 불러 둔다.
export function unlock() {
  try {
    ctx ??= new AudioContext()
    return ctx.resume().catch(() => {})
  } catch { return Promise.resolve() } // 소리를 못 내는 브라우저에서도 타이머는 돌아간다
}

/** ms 뒤에 소리를 울린다. 돌려주는 함수를 부르면 취소된다. */
export function ring(ms, notes) {
  const at = Date.now() + ms, playing = []
  let off = false
  unlock().then(() => {
    const wait = at - Date.now()
    if (off || !ctx || ctx.state !== 'running' || wait < -1500) return
    notes.forEach((hz, i) => {
      const t = ctx.currentTime + Math.max(0, wait) / 1000 + i * .28, tone = ctx.createOscillator(), gain = ctx.createGain()
      tone.frequency.value = hz
      gain.gain.setValueAtTime(0, t)
      gain.gain.linearRampToValueAtTime(.35, t + .02)
      gain.gain.exponentialRampToValueAtTime(.001, t + .26)
      tone.connect(gain).connect(ctx.destination)
      tone.start(t); tone.stop(t + .28)
      playing.push(tone)
    })
  })
  return () => { off = true; playing.forEach((tone) => { try { tone.stop() } catch { /* 이미 끝난 소리 */ } }) }
}

export const buzz = () => navigator.vibrate?.([250, 120, 250]) // 아이폰은 지원하지 않는다
