import { describe, it, expect } from 'vitest'
import {
  createHighlightLog,
  emitHighlightFeedback,
  type FeedbackOutDeps,
} from '../highlight-feedback-out'
import { playHighlightTone, resetHighlightSoundForTest, type ToneContext } from '../highlight-sound'

interface Logged {
  msg: string
  data?: Record<string, unknown>
}

function deps(over: Partial<FeedbackOutDeps> = {}) {
  const posted: unknown[] = []
  const logged: Logged[] = []
  const played: string[] = []
  const d: FeedbackOutDeps = {
    hasNativeHost: () => true,
    post: (m) => posted.push(m),
    playLocal: (tone) => {
      played.push(tone)
      return 'played'
    },
    log: (msg, data) => logged.push({ msg, data }),
    ...over,
  }
  return { d, posted, logged, played }
}

const plan = (vibrate: boolean, sound: boolean) => ({ vibrate, sound })
const cfg = { vibrationIntensity: 'heavy' as const, soundTone: 'chime' as const, soundVolume: 'high' as const }

describe('a sound trigger inside the native app', () => {
  it('asks the HOST to play it and does not touch WebAudio', () => {
    const { d, posted, played, logged } = deps()
    emitHighlightFeedback(7, plan(false, true), cfg, d)
    expect(posted).toEqual([{ type: 'highlightSound', deviceId: 7, tone: 'chime', volume: 'high' }])
    expect(played).toEqual([])
    expect(logged.map((l) => l.msg)).toContain('sound requested from host')
  })
})

describe('a sound trigger on the plain web build', () => {
  it('plays locally and logs the played tone', () => {
    const { d, posted, played, logged } = deps({ hasNativeHost: () => false })
    emitHighlightFeedback(7, plan(false, true), cfg, d)
    expect(posted).toEqual([])
    expect(played).toEqual(['chime'])
    expect(logged.map((l) => l.msg)).toContain('tone played')
  })
  it('logs a skip with its reason when the audio context is locked', () => {
    const { d, logged } = deps({ hasNativeHost: () => false, playLocal: () => 'locked' })
    emitHighlightFeedback(7, plan(false, true), cfg, d)
    const skip = logged.find((l) => l.msg === 'tone skipped')
    expect(skip?.data).toMatchObject({ deviceId: 7, reason: 'audio-locked' })
  })
})

describe('vibration', () => {
  it('is posted and logged as requested', () => {
    const { d, posted, logged } = deps()
    emitHighlightFeedback(7, plan(true, false), cfg, d)
    expect(posted).toEqual([{ type: 'highlightVibrate', deviceId: 7, intensity: 'heavy' }])
    expect(logged.map((l) => l.msg)).toContain('vibration requested')
  })
})

describe('the trigger rising', () => {
  it('is logged once per firing, with what it will do', () => {
    const { d, logged } = deps()
    emitHighlightFeedback(7, plan(true, true), cfg, d)
    expect(logged[0]).toEqual({ msg: 'trigger rose', data: { deviceId: 7, vibrate: true, sound: true } })
  })
})

describe('the rate limit on the log', () => {
  it('lets one line per key through per window', () => {
    let now = 0
    const out: string[] = []
    const log = createHighlightLog((msg) => out.push(msg), () => now, 10_000)
    log('tone skipped', { deviceId: 1, reason: 'audio-locked' })
    log('tone skipped', { deviceId: 1, reason: 'audio-locked' })
    log('tone skipped', { deviceId: 2, reason: 'audio-locked' })
    now = 10_001
    log('tone skipped', { deviceId: 1, reason: 'audio-locked' })
    expect(out).toHaveLength(3)
  })
})

describe('playHighlightTone result', () => {
  it('reports locked when the context is suspended, and says nothing on the console', () => {
    const ctx = {
      state: 'suspended',
      currentTime: 0,
      destination: {} as AudioNode,
      resume: () => Promise.resolve(),
      createOscillator: () => ({}) as OscillatorNode,
      createGain: () => ({}) as GainNode,
    } satisfies ToneContext
    resetHighlightSoundForTest(ctx)
    expect(playHighlightTone('beep', 'mid')).toBe('locked')
  })
})

describe('nativeHost', () => {
  it('is null on the plain web build and the bridge inside the app', async () => {
    const { nativeHost } = await import('../host-bridge')
    expect(nativeHost()).toBeNull()
    const posted: string[] = []
    Reflect.set(window, 'ReactNativeWebView', { postMessage: (s: string) => posted.push(s) })
    try {
      nativeHost()?.postMessage('x')
      expect(posted).toEqual(['x'])
    } finally {
      Reflect.deleteProperty(window, 'ReactNativeWebView')
    }
  })
})
