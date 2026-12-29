import { describe, expect, it } from 'vitest'

import { createAudioOwners } from '../../audio/audio-owners.js'
import { createWebSpeechOutput, type BrowserSpeech, type WebUtterance } from '../kit-speech-web.js'
import { createSpeechLog } from '../kit-speech-log.js'
import { fakeClock, type LoggedLine } from './kit-speech-fakes.js'

interface Fake {
  readonly browser: BrowserSpeech
  readonly spoken: WebUtterance[]
  readonly cancelled: { count: number }
}

function fakeBrowser(): Fake {
  const spoken: WebUtterance[] = []
  const cancelled = { count: 0 }
  const synth = {
    getVoices: () => [],
    speak: (u: WebUtterance) => {
      spoken.push(u)
    },
    cancel: () => {
      cancelled.count++
      spoken.at(-1)?.onerror?.({ error: 'canceled' })
    },
  }
  const makeUtterance = (text: string): WebUtterance => ({ text, lang: '', rate: 1, voice: null, onend: null, onerror: null })
  return { spoken, cancelled, browser: { synth, makeUtterance } }
}

function setup() {
  const f = fakeBrowser()
  const owners = createAudioOwners()
  const clock = fakeClock()
  const lines: LoggedLine[] = []
  const speechLog = createSpeechLog('web', (message, data) => lines.push({ message, data }))
  return { f, owners, clock, lines, out: createWebSpeechOutput(f.browser, owners, clock, speechLog) }
}

const say = { text: 'hi', language: 'de-DE' }

describe('web speech output', () => {
  it('without a browser voice it is not supported and speaking errors', async () => {
    const out = createWebSpeechOutput(null, createAudioOwners(), fakeClock(), createSpeechLog('web', () => undefined))
    expect(await out.availability('de-DE')).toBe('not-supported')
    expect(await out.speak(say)).toBe('error')
  })

  it('is busy while the audio registry is held', async () => {
    const { f, owners, out } = setup()
    owners.claim('live')
    expect(await out.speak(say)).toBe('busy')
    expect(f.spoken).toHaveLength(0)
  })

  it('a second speak stops the first, which resolves stopped once', async () => {
    const { f, out } = setup()
    const first = out.speak(say)
    const second = out.speak({ ...say, text: 'two' })
    expect(await first).toBe('stopped')
    f.spoken.at(-1)?.onend?.()
    expect(await second).toBe('done')
  })

  it('a browser that never fires an event is ended by the watchdog with error', async () => {
    const { clock, out } = setup()
    const run = out.speak(say)
    clock.advance(120_000)
    expect(await run).toBe('error')
  })

  it('a claim while speaking stops it with busy', async () => {
    const { f, owners, out } = setup()
    const run = out.speak(say)
    owners.claim('call')
    expect(await run).toBe('busy')
    expect(f.cancelled.count).toBeGreaterThan(0)
  })

  it("stop(owner) leaves another owner's utterance alone", async () => {
    const { f, out } = setup()
    const a = {}
    const b = {}
    const run = out.speak(say, b)
    const before = f.cancelled.count
    out.stop(a)
    expect(f.cancelled.count).toBe(before)
    out.stop(b)
    expect(await run).toBe('stopped')
  })
})
