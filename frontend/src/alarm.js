// 타이머 알림: 소리와 진동. 소리는 오디오 시계에 미리 예약해서, 다른 탭을 보고 있어도 제때 울린다.
let ctx = null

// 알리는 방법: voice(알림음과 음성), beep(알림음만), off(무음). 예전에 켜 둔 값(on)은 음성으로 본다
export const alertMode = () => { const m = localStorage.getItem('sound'); return m === 'off' || m === 'beep' ? m : 'voice' }
export const setAlertMode = (mode) => localStorage.setItem('sound', mode)

// 무음일 때 다른 창을 보고 있어도 알 수 있게 소리 없는 알림창을 띄운다
export const askPopup = () => { try { if (Notification.permission === 'default') Notification.requestPermission() } catch { /* 지원하지 않는 브라우저 */ } }
export function popup(text) {
  try {
    if (Notification.permission !== 'granted') return () => {}
    const n = new Notification('Time Piece', { body: text, icon: 'icons/clock.png', silent: true, requireInteraction: true })
    n.onclick = () => { window.focus(); n.close() }
    return () => n.close()
  } catch { return () => {} }
}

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

// 기기에 깔린 한국어 음성으로 읽어 준다. 음성이 없는 기기에서는 알림음만 울린다.
let saying = null // 말하는 도중에 지워지지 않게 붙잡아 둔다
export function speak(text) {
  const voices = window.speechSynthesis
  if (!voices) return
  voices.cancel()
  saying = new SpeechSynthesisUtterance(text)
  saying.lang = 'ko-KR'
  const korean = voices.getVoices().find((v) => v.lang.replace('_', '-').startsWith('ko'))
  if (korean) saying.voice = korean
  voices.speak(saying)
}

/** 알림음을 울리고 이어서 말한다. 못 들었을 수 있으니 every ms마다 모두 times번 되풀이한다. 돌려주는 함수를 부르면 멈춘다. */
export function announce(text, notes, { voice = true, times = 1, every = 20000, chimed = false } = {}) {
  let n = 0, stopRing = null, talk, next
  const once = () => {
    const quiet = chimed && n === 0 // 첫 알림음은 미리 예약해 둔 것이 울린다
    if (!quiet) stopRing = ring(0, notes)
    if (voice) talk = setTimeout(() => speak(text), notes.length * 280 + 200)
    if (++n < times) next = setTimeout(once, every)
  }
  once()
  return () => { clearTimeout(talk); clearTimeout(next); stopRing?.(); window.speechSynthesis?.cancel() }
}

export const buzz = () => navigator.vibrate?.([250, 120, 250]) // 아이폰은 지원하지 않는다
