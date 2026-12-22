import { describe, expect, it } from 'vitest'

import { createWebSpeechOutput, type BrowserSpeech, type WebUtterance } from '../kit-speech-web.js'

interface Fake {
  readonly browser: BrowserSpeech
  readonly spoken: WebUtterance[]
}

function fakeBrowser(): Fake {
  const spoken: WebUtterance[] = []
  const synth = {
    getVoices: () => [],
    speak: (u: WebUtterance) => {
      spoken.push(u)
    },
    cancel: () => {
      spoken.at(-1)?.onerror?.({ error: 'canceled' })
    },
  }
  const makeUtterance = (text: string): WebUtterance => ({ text, lang: '', rate: 1, voice: null, onend: null, onerror: null })
  return { spoken, browser: { synth, makeUtterance } }
}

describe('web speech output', () => {
  it('without a browser voice it is not supported and speaking errors', async () => {
    const out = createWebSpeechOutput(null, { isBusy: () => false })
    expect(await out.availability('de-DE')).toBe('not-supported')
    expect(await out.speak({ text: 'hi', language: 'de-DE' })).toBe('error')
  })

  it('is busy while the audio registry is held', async () => {
    const f = fakeBrowser()
    const out = createWebSpeechOutput(f.browser, { isBusy: () => true })
    expect(await out.speak({ text: 'hi', language: 'de-DE' })).toBe('busy')
    expect(f.spoken).toHaveLength(0)
  })

  it('a second speak stops the first, which resolves stopped once', async () => {
    const f = fakeBrowser()
    const out = createWebSpeechOutput(f.browser, { isBusy: () => false })
    const first = out.speak({ text: 'one', language: 'de-DE' })
    const second = out.speak({ text: 'two', language: 'de-DE' })
    expect(await first).toBe('stopped')
    f.spoken.at(-1)?.onend?.()
    expect(await second).toBe('done')
  })
})
