import { describe, expect, it } from 'vitest'

import { createAudioOwners } from '../../live/audio-owners.js'
import { shouldShip } from '../../lib/logger.js'
import { createSpeechEngine, type SpeechPackage, type SpeechPackageOptions } from '../kit-speech-engine.js'
import { createSpeechLog, speakLogLine, VOICE_LOG_CAP, type SpeakLogFacts } from '../kit-speech-log.js'
import { chooseVoice, type PackageVoice, type SpeechPlatform } from '../kit-speech-output-model.js'
import { createWebSpeechOutput, type WebUtterance, type WebVoice } from '../kit-speech-web.js'
import { fakeClock, flush, type LoggedLine } from './kit-speech-fakes.js'

const voice = (identifier: string, language: string, quality = 'Default', name = identifier): PackageVoice => ({
  identifier,
  name,
  quality,
  language,
})

const AVA = voice('com.apple.voice.premium.en-US.Ava', 'en-US', 'Default', 'Ava (Premium)')
const SAMANTHA = voice('com.apple.voice.compact.en-US.Samantha', 'en-US', 'Default', 'Samantha')
const DANIEL = voice('com.apple.voice.enhanced.en-GB.Daniel', 'en-GB', 'Enhanced', 'Daniel')
const ANNA = voice('com.apple.voice.compact.de-DE.Anna', 'de-DE', 'Default', 'Anna')
const INSTALLED = [SAMANTHA, AVA, DANIEL, ANNA]

/** A sentence no id, name or tag contains: a line that carries it carries the spoken text. */
const SECRET = 'the quick zebra jumps over 42 lazy quokkas'

describe('chooseVoice names how the voice was chosen', () => {
  it('asked for: the id the caller named, or none when it is not installed', () => {
    expect(chooseVoice(INSTALLED, 'en-US', SAMANTHA.identifier)).toEqual({ reason: 'asked-for', voice: SAMANTHA, languageVoices: 3 })
    expect(chooseVoice(INSTALLED, 'en-US', 'gone')).toEqual({ reason: 'asked-for', voice: null, languageVoices: 3 })
  })

  it('exact region: the best voice of the region asked for', () => {
    expect(chooseVoice(INSTALLED, 'en-US')).toEqual({ reason: 'exact-region', voice: AVA, languageVoices: 3 })
  })

  it('other region: the language is installed, the region is not', () => {
    expect(chooseVoice(INSTALLED, 'en-AU')).toEqual({ reason: 'other-region', voice: AVA, languageVoices: 3 })
    expect(chooseVoice(INSTALLED, 'de-AT')).toEqual({ reason: 'other-region', voice: ANNA, languageVoices: 1 })
  })

  it('system default: no voice of the language', () => {
    expect(chooseVoice(INSTALLED, 'fr-FR')).toEqual({ reason: 'system-default', voice: null, languageVoices: 0 })
  })
})

const facts = (over: Partial<SpeakLogFacts> = {}): SpeakLogFacts => ({
  status: 'done',
  reason: 'finished',
  language: 'en-US',
  voiceId: undefined,
  choice: chooseVoice(INSTALLED, 'en-US'),
  rate: 1,
  textLength: SECRET.length,
  durationMs: 2310.4,
  ...over,
})

describe('the speak line', () => {
  it('carries every fact in the message and in the data', () => {
    const line = speakLogLine('ios', facts())
    expect(line.message).toBe(
      'speak status=done reason=finished language=en-US askedVoice=false chosen=exact-region ' +
        'voice=com.apple.voice.premium.en-US.Ava name="Ava (Premium)" voiceLanguage=en-US quality=Default ' +
        'family=premium languageVoices=3 rate=1 chars=42 ms=2310 platform=ios',
    )
    expect(line.data).toMatchObject({ chosen: 'exact-region', family: 'premium', quality: 'Default', chars: 42, ms: 2310 })
  })

  it('an unknown asked-for voice is still named, with nothing chosen', () => {
    const line = speakLogLine('android', facts({ status: 'error', reason: 'unknown-voice', voiceId: 'gone', choice: chooseVoice(INSTALLED, 'en-US', 'gone') }))
    expect(line.message).toContain('status=error reason=unknown-voice')
    expect(line.message).toContain('askedVoice=true chosen=asked-for voice=gone languageVoices=3')
    expect(line.message).not.toContain('family=')
  })

  it('a call that ended before the voices were read says so, and who held the audio', () => {
    const line = speakLogLine('ios', facts({ status: 'busy', reason: 'audio-held', choice: null, heldBy: 'live,call' }))
    expect(line.message).toContain('chosen=not-reached')
    expect(line.message).toContain('heldBy=live,call')
    expect(line.message).not.toContain('voice=')
  })

  it('cuts a tag or voice id that is a sentence', () => {
    const line = speakLogLine('ios', facts({ language: SECRET, voiceId: SECRET.repeat(5), choice: null }))
    expect(line.data['language']).toBe(`${SECRET.slice(0, 35)}…`)
    expect(line.data['voice']).toBe(`${SECRET.repeat(5).slice(0, 120)}…`)
    expect(line.message).not.toContain(SECRET.repeat(3))
  })
})

describe('the installed-voices line', () => {
  const setup = () => {
    const lines: LoggedLine[] = []
    return { lines, log: createSpeechLog('ios', (message, data) => lines.push({ message, data })) }
  }

  it('lists the voices of the language with the package label, once', () => {
    const { lines, log } = setup()
    log.voices('en-US', INSTALLED)
    log.voices('en-GB', INSTALLED)
    log.voices('en', [...INSTALLED])
    expect(lines).toHaveLength(1)
    expect(lines[0]?.message).toBe(
      'voices language=en total=3 listed=3 platform=ios ' +
        'com.apple.voice.compact.en-US.Samantha|en-US|Default, com.apple.voice.premium.en-US.Ava|en-US|Default, ' +
        'com.apple.voice.enhanced.en-GB.Daniel|en-GB|Enhanced',
    )
  })

  it('is written again when a voice is installed, relabelled or removed, and per language', () => {
    const { lines, log } = setup()
    log.voices('en-US', INSTALLED)
    log.voices('en-US', [...INSTALLED, voice('com.apple.voice.premium.en-GB.Jamie', 'en-GB')])
    expect(lines).toHaveLength(2)
    log.voices('en-US', INSTALLED.map((v) => (v === SAMANTHA ? { ...v, quality: 'Enhanced' } : v)))
    expect(lines).toHaveLength(3)
    log.voices('en-US', [AVA])
    expect(lines).toHaveLength(4)
    log.voices('en-US', [AVA, voice('new-german', 'de-DE'), ANNA])
    expect(lines).toHaveLength(4)
    log.voices('de-DE', INSTALLED)
    log.voices('de-DE', INSTALLED)
    expect(lines).toHaveLength(5)
  })

  it('an empty list is a line too: no voice for the language is the finding', () => {
    const { lines, log } = setup()
    log.voices('fr-FR', INSTALLED)
    expect(lines.map((l) => l.message)).toEqual(['voices language=fr total=0 listed=0 platform=ios'])
  })

  it('caps the list and still writes the total; a change past the cap is seen', () => {
    const { lines, log } = setup()
    const many = Array.from({ length: VOICE_LOG_CAP + 7 }, (_, i) => voice(`v${i}`, 'en-US'))
    log.voices('en-US', many)
    expect(lines[0]?.message).toContain(`total=${VOICE_LOG_CAP + 7} listed=${VOICE_LOG_CAP} `)
    expect(lines[0]?.message).not.toContain(`v${VOICE_LOG_CAP}|`)
    expect(lines[0]?.data['voices']).toHaveLength(VOICE_LOG_CAP)
    log.voices('en-US', [...many.slice(0, -1), voice('last-changed', 'en-US')])
    expect(lines).toHaveLength(2)
  })
})

it('the speech scope ships at info with debug mode off', () => {
  expect(shouldShip('info', 'speech', false)).toBe(true)
})

interface Native {
  readonly lines: LoggedLine[]
  readonly calls: SpeechPackageOptions[]
  readonly owners: ReturnType<typeof createAudioOwners>
  readonly clock: ReturnType<typeof fakeClock>
  readonly walkie: { holding: boolean }
  readonly engine: ReturnType<typeof createSpeechEngine>
}

interface NativeOptions {
  readonly platform?: SpeechPlatform
  readonly voices?: () => Promise<readonly PackageVoice[]>
  readonly throwOnSpeak?: boolean
  readonly noPackage?: boolean
}

function native(options: NativeOptions = {}): Native {
  const platform = options.platform ?? 'ios'
  const lines: LoggedLine[] = []
  const calls: SpeechPackageOptions[] = []
  const owners = createAudioOwners()
  const clock = fakeClock()
  const walkie = { holding: false }
  const pkg: SpeechPackage = {
    speak: (_text, o) => {
      if (options.throwOnSpeak === true) throw new Error('engine gone')
      calls.push(o)
    },
    stop: () => Promise.resolve(),
    getAvailableVoicesAsync: options.voices ?? (() => Promise.resolve(INSTALLED)),
  }
  const engine = createSpeechEngine({
    platform,
    apiLevel: 34,
    speechPackage: () => (options.noPackage === true ? null : pkg),
    recognitionPackage: () => null,
    support: {
      onDeviceRecognitionSupported: () => Promise.resolve(true),
      textToSpeechLanguageStatus: () => Promise.resolve('engine-not-ready'),
    },
    owners,
    walkieHoldsAudio: () => walkie.holding,
    configureForPlayback: () => Promise.resolve(),
    clock,
    warn: () => undefined,
    speechLog: createSpeechLog(platform, (message, data) => lines.push({ message, data })),
  })
  return { lines, calls, owners, clock, walkie, engine }
}

const speakLines = (lines: readonly LoggedLine[]): readonly string[] =>
  lines.map((l) => l.message).filter((m) => m.startsWith('speak '))

describe('the engine writes one line per speak', () => {
  it('a finished speak: the voice the package was handed, why, and how long it took', async () => {
    const h = native()
    const run = h.engine.speak({ text: SECRET, language: 'en-US', rate: 0.8 })
    await flush()
    h.clock.advance(1500)
    h.calls[0]?.onDone?.()
    expect(await run).toBe('done')
    expect(h.calls[0]?.voice).toBe(AVA.identifier)
    expect(h.lines.map((l) => l.message.split(' ')[0])).toEqual(['voices', 'speak'])
    expect(speakLines(h.lines)[0]).toBe(
      'speak status=done reason=finished language=en-US askedVoice=false chosen=exact-region ' +
        'voice=com.apple.voice.premium.en-US.Ava name="Ava (Premium)" voiceLanguage=en-US quality=Default ' +
        'family=premium languageVoices=3 rate=0.8 chars=42 ms=1500 platform=ios',
    )
  })

  it('names each way the voice was chosen', async () => {
    const cases = [
      [{ language: 'en-US', voiceId: SAMANTHA.identifier }, 'chosen=asked-for voice=com.apple.voice.compact.en-US.Samantha'],
      [{ language: 'en-GB' }, 'chosen=exact-region voice=com.apple.voice.enhanced.en-GB.Daniel'],
      [{ language: 'en-AU' }, 'chosen=other-region voice=com.apple.voice.premium.en-US.Ava'],
      [{ language: 'fr-FR' }, 'chosen=system-default languageVoices=0'],
    ] as const
    for (const [input, expected] of cases) {
      const h = native()
      const run = h.engine.speak({ text: SECRET, ...input })
      await flush()
      h.calls[0]?.onDone?.()
      await run
      expect(speakLines(h.lines)[0]).toContain(expected)
    }
  })

  it('names why nothing was spoken', async () => {
    const refusals: readonly (readonly [string, NativeOptions, { text: string; language: string; voiceId?: string }, (h: Native) => void])[] = [
      ['status=error reason=no-engine', { noPackage: true }, { text: SECRET, language: 'en-US' }, () => undefined],
      ['status=error reason=empty-text', {}, { text: '   ', language: 'en-US' }, () => undefined],
      ['status=error reason=text-too-long', {}, { text: SECRET.repeat(400), language: 'en-US' }, () => undefined],
      ['status=error reason=no-language', {}, { text: SECRET, language: ' ' }, () => undefined],
      ['status=error reason=unknown-voice', {}, { text: SECRET, language: 'en-US', voiceId: 'gone' }, () => undefined],
      ['status=error reason=voices-failed', { voices: () => Promise.reject(new Error('no list')) }, { text: SECRET, language: 'en-US' }, () => undefined],
      ['status=error reason=speak-threw', { throwOnSpeak: true }, { text: SECRET, language: 'en-US' }, () => undefined],
      ['status=busy reason=audio-held', {}, { text: SECRET, language: 'en-US' }, (h) => void h.owners.claim('live')],
      ['heldBy=live,call', {}, { text: SECRET, language: 'en-US' }, (h) => void [h.owners.claim('live'), h.owners.claim('call')]],
      ['heldBy=walkie-unclaimed', {}, { text: SECRET, language: 'en-US' }, (h) => void (h.walkie.holding = true)],
    ]
    for (const [expected, options, input, before] of refusals) {
      const h = native(options)
      before(h)
      await h.engine.speak(input)
      expect(speakLines(h.lines)).toHaveLength(1)
      expect(speakLines(h.lines)[0]).toContain(expected)
    }
  })

  it('names what ended a speak that had started', async () => {
    const ends: readonly (readonly [string, (h: Native) => void])[] = [
      ['status=stopped reason=system-stopped', (h) => h.calls[0]?.onStopped?.()],
      ['status=error reason=system-error', (h) => h.calls[0]?.onError?.(new Error('x'))],
      ['status=error reason=watchdog', (h) => h.clock.advance(600_000)],
      ['status=stopped reason=stop-called', (h) => h.engine.stop()],
      ['status=busy reason=audio-taken', (h) => void h.owners.claim('intercom')],
      ['heldBy=intercom', (h) => void h.owners.claim('intercom')],
      ['status=stopped reason=replaced', (h) => void h.engine.speak({ text: 'next', language: 'en-US' })],
    ]
    for (const [expected, end] of ends) {
      const h = native()
      const run = h.engine.speak({ text: SECRET, language: 'en-US' })
      await flush()
      end(h)
      await run
      expect(speakLines(h.lines)[0]).toContain(expected)
    }
  })

  it('a stop before the voices were read is stop-called, not replaced', async () => {
    const h = native()
    const run = h.engine.speak({ text: SECRET, language: 'en-US' })
    h.engine.stop()
    expect(await run).toBe('stopped')
    expect(speakLines(h.lines)[0]).toContain('reason=stop-called')
  })

  it('writes the installed voices once across speaks and voices(), and again when they change', async () => {
    let installed: readonly PackageVoice[] = [SAMANTHA]
    const h = native({ voices: () => Promise.resolve(installed) })
    const say = async (): Promise<void> => {
      const run = h.engine.speak({ text: SECRET, language: 'en-US' })
      await flush()
      h.calls.at(-1)?.onDone?.()
      await run
    }
    await say()
    await h.engine.voices('en-GB')
    await say()
    installed = [SAMANTHA, AVA]
    await say()
    const voiceLines = h.lines.map((l) => l.message).filter((m) => m.startsWith('voices '))
    expect(voiceLines).toHaveLength(2)
    expect(voiceLines[1]).toContain('total=2')
    expect(speakLines(h.lines).map((m) => /voice=(\S+)/.exec(m)?.[1])).toEqual([SAMANTHA.identifier, SAMANTHA.identifier, AVA.identifier])
  })

  it('never writes the text, whatever the outcome', async () => {
    const h = native()
    const first = h.engine.speak({ text: SECRET, language: 'en-US' })
    await flush()
    const second = h.engine.speak({ text: `${SECRET} again`, language: 'fr-FR', voiceId: 'gone' })
    await first
    await second
    h.owners.claim('live')
    await h.engine.speak({ text: SECRET, language: 'en-US' })
    expect(speakLines(h.lines)).toHaveLength(3)
    const everything = JSON.stringify(h.lines)
    expect(everything).not.toContain('zebra')
    expect(everything).not.toContain('quokka')
  })
})

describe('the browser output writes the same lines', () => {
  function web(voices: readonly WebVoice[]) {
    const lines: LoggedLine[] = []
    const spoken: WebUtterance[] = []
    const owners = createAudioOwners()
    const clock = fakeClock()
    const synth = {
      getVoices: () => voices,
      speak: (u: WebUtterance) => void spoken.push(u),
      cancel: () => spoken.at(-1)?.onerror?.({ error: 'canceled' }),
    }
    const makeUtterance = (text: string): WebUtterance => ({ text, lang: '', rate: 1, voice: null, onend: null, onerror: null })
    const out = createWebSpeechOutput({ synth, makeUtterance }, owners, clock, createSpeechLog('web', (message, data) => lines.push({ message, data })))
    return { lines, spoken, owners, clock, out }
  }
  const WEB_VOICES: readonly WebVoice[] = [
    { voiceURI: SAMANTHA.identifier, name: 'Samantha', lang: 'en-US' },
    { voiceURI: AVA.identifier, name: 'Ava (Premium)', lang: 'en-US' },
  ]

  it('a finished speak names the voice set on the utterance', async () => {
    const h = web(WEB_VOICES)
    const run = h.out.speak({ text: SECRET, language: 'en-US' })
    h.clock.advance(900)
    h.spoken[0]?.onend?.()
    expect(await run).toBe('done')
    expect(h.spoken[0]?.voice?.voiceURI).toBe(AVA.identifier)
    expect(h.lines.map((l) => l.message)).toEqual([
      'voices language=en total=2 listed=2 platform=web ' +
        'com.apple.voice.compact.en-US.Samantha|en-US|Default, com.apple.voice.premium.en-US.Ava|en-US|Default',
      'speak status=done reason=finished language=en-US askedVoice=false chosen=exact-region ' +
        'voice=com.apple.voice.premium.en-US.Ava name="Ava (Premium)" voiceLanguage=en-US quality=Default ' +
        'family=premium languageVoices=2 rate=1 chars=42 ms=900 platform=web',
    ])
  })

  it('names refusals and ends, and never the text', async () => {
    const h = web(WEB_VOICES)
    await h.out.speak({ text: ' ', language: 'en-US' })
    await h.out.speak({ text: SECRET, language: 'en-US', voiceId: 'gone' })
    const first = h.out.speak({ text: SECRET, language: 'fr-FR' })
    const second = h.out.speak({ text: SECRET, language: 'en-US' })
    await first
    h.out.stop()
    await second
    const third = h.out.speak({ text: SECRET, language: 'en-US' })
    h.owners.claim('call')
    await third
    await h.out.speak({ text: SECRET, language: 'en-US' })
    const watched = web(WEB_VOICES)
    const stuck = watched.out.speak({ text: SECRET, language: 'en-US' })
    watched.clock.advance(600_000)
    await stuck
    const reasons = [...speakLines(h.lines), ...speakLines(watched.lines)].map((m) => /status=\S+ reason=\S+/.exec(m)?.[0])
    expect(reasons).toEqual([
      'status=error reason=empty-text',
      'status=error reason=unknown-voice',
      'status=stopped reason=replaced',
      'status=stopped reason=stop-called',
      'status=busy reason=audio-taken',
      'status=busy reason=audio-held',
      'status=error reason=watchdog',
    ])
    expect(speakLines(h.lines)[2]).toContain('chosen=system-default languageVoices=0')
    expect(speakLines(h.lines)[5]).toContain('heldBy=call')
    expect(JSON.stringify([h.lines, watched.lines])).not.toContain('zebra')
  })

  it('a browser without speech says no-engine', async () => {
    const lines: LoggedLine[] = []
    const out = createWebSpeechOutput(null, createAudioOwners(), fakeClock(), createSpeechLog('web', (message, data) => lines.push({ message, data })))
    await out.speak({ text: SECRET, language: 'en-US' })
    expect(speakLines(lines)[0]).toContain('status=error reason=no-engine')
  })
})
