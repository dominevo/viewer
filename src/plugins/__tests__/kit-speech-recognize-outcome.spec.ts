/**
 * What a `recognizeOnce` leaves behind (planning#1532): one log line per outcome with the phone's own answers and
 * never what was said, the `not-ready` reason beside a status an older app already knows, and a second attempt that
 * reads the phone again.
 */
import type { ExpoSpeechRecognitionErrorCode, ExpoSpeechRecognitionErrorEvent, ExpoSpeechRecognitionResultEvent } from 'expo-speech-recognition'
import { describe, expect, it } from 'vitest'

import { createAudioOwners } from '../../audio/audio-owners.js'
import type { SpeechSupport } from '../../speech/speech-support.js'
import { createSpeechEngine, type RecognitionPackage, type SpeechEngine } from '../kit-speech-engine.js'
import type { SupportedLocales } from '../kit-speech-input-model.js'
import { AVAILABILITY_MEMORY_MAX, createSpeechLog, inputAvailabilityLogLine, recognizeLogLine, type RecognizeLogFacts } from '../kit-speech-log.js'
import type { SpeechPlatform } from '../kit-speech-output-model.js'
import { fakeClock, flush, type LoggedLine } from './kit-speech-fakes.js'

/** A sentence no tag, status or error word contains: a line that carries it carries what was said or expected. */
const SECRET = 'seven purple walruses hum quietly'

/** What the package sends on each event, as the engine's `RecognitionPackage` declares it. */
interface PackageEvents {
  readonly result: ExpoSpeechRecognitionResultEvent
  readonly error: ExpoSpeechRecognitionErrorEvent
  readonly end: null
}

type PackageEvent = keyof PackageEvents

type Listeners = { readonly [K in PackageEvent]: Set<(event: PackageEvents[K]) => void> }

/** A result event carrying these transcripts, best first. */
function said(isFinal: boolean, ...transcripts: readonly string[]): ExpoSpeechRecognitionResultEvent {
  return { isFinal, results: transcripts.map((transcript) => ({ transcript, confidence: 1, segments: [] })) }
}

/** What the phone answers; a spec changes it between two attempts, as a person does in the settings. */
interface Phone {
  permission: string
  requestStatus: string
  microphone: string | Error
  speech: string
  onDevice: boolean
  supported: SupportedLocales
  serviceAvailable: boolean
}

interface Harness {
  readonly engine: SpeechEngine
  readonly phone: Phone
  readonly owners: ReturnType<typeof createAudioOwners>
  readonly clock: ReturnType<typeof fakeClock>
  readonly lines: LoggedLine[]
  readonly started: Parameters<RecognitionPackage['start']>[0][]
  readonly asked: { onDevice: number; locales: number; permission: number; request: number }
  emit<K extends PackageEvent>(event: K, body: PackageEvents[K]): void
  recognizeLines(): LoggedLine[]
}

interface Options {
  readonly platform?: SpeechPlatform
  readonly noPackage?: boolean
  readonly phone?: Partial<Phone>
}

function harness(options: Options = {}): Harness {
  const platform = options.platform ?? 'ios'
  const phone: Phone = {
    permission: 'granted',
    requestStatus: 'granted',
    microphone: 'granted',
    speech: 'granted',
    onDevice: true,
    supported: { locales: ['de-DE', 'en-US'], installedLocales: ['de-DE', 'en-US'] },
    serviceAvailable: true,
    ...options.phone,
  }
  const live: Listeners = { result: new Set(), error: new Set(), end: new Set() }
  const started: Harness['started'] = []
  const asked = { onDevice: 0, locales: 0, permission: 0, request: 0 }
  const owners = createAudioOwners()
  const clock = fakeClock()
  const lines: LoggedLine[] = []
  const pkg: RecognitionPackage = {
    start: (o) => {
      started.push(o)
    },
    abort: () => undefined,
    getPermissionsAsync: () => {
      asked.permission++
      return Promise.resolve({ status: phone.permission })
    },
    requestPermissionsAsync: () => {
      asked.request++
      return Promise.resolve({ status: phone.requestStatus })
    },
    getMicrophonePermissionsAsync: () =>
      phone.microphone instanceof Error ? Promise.reject(phone.microphone) : Promise.resolve({ status: phone.microphone }),
    getSpeechRecognizerPermissionsAsync: () => Promise.resolve({ status: phone.speech }),
    isRecognitionAvailable: () => phone.serviceAvailable,
    getSupportedLocales: () => {
      asked.locales++
      return Promise.resolve(phone.supported)
    },
    supportsOnDeviceRecognition: () => phone.onDevice,
    setAudioSessionActiveIOS: () => undefined,
    addListener: <K extends PackageEvent>(event: K, listener: (body: PackageEvents[K]) => void) => {
      const set: Set<(body: PackageEvents[K]) => void> = live[event]
      set.add(listener)
      return { remove: () => set.delete(listener) }
    },
  }
  const support: SpeechSupport = {
    onDeviceRecognitionSupported: () => {
      asked.onDevice++
      return Promise.resolve(phone.onDevice)
    },
    textToSpeechLanguageStatus: () => Promise.resolve('engine-not-ready'),
  }
  const engine = createSpeechEngine({
    platform,
    apiLevel: 34,
    speechPackage: () => null,
    recognitionPackage: () => (options.noPackage === true ? null : pkg),
    support,
    owners,
    walkieHoldsAudio: () => false,
    configureForPlayback: () => Promise.resolve(),
    clock,
    warn: () => undefined,
    speechLog: createSpeechLog(platform, (message, data) => lines.push({ message, data })),
  })
  return {
    engine,
    phone,
    owners,
    clock,
    lines,
    started,
    asked,
    emit: <K extends PackageEvent>(event: K, body: PackageEvents[K]) => {
      const set: Set<(body: PackageEvents[K]) => void> = live[event]
      ;[...set].forEach((listener) => listener(body))
    },
    recognizeLines: () => lines.filter((l) => l.message.startsWith('recognize ')),
  }
}

const hear = { language: 'de-DE' }
const NOT_READY = { status: 'not-supported', reason: 'not-ready' }

/** Starts a recognition for the app `lessons` and waits until the system was asked to start. */
async function listen(h: Harness, input: Parameters<SpeechEngine['recognizeOnce']>[0] = hear) {
  const pending = h.engine.recognizeOnce(input, undefined, 'lessons')
  await flush()
  return pending
}

/** Ends the run the way the package does after an error: the error, then `end`. */
function fail(h: Harness, error: ExpoSpeechRecognitionErrorCode, code?: number): void {
  h.emit('error', { error, message: `package sentence for ${error}`, ...(code === undefined ? {} : { code }) })
  h.emit('end', null)
}

describe('recognition outcome: the reason beside the status', () => {
  it('iOS service-not-allowed is not-supported with the reason not-ready, and the line names the package word', async () => {
    const h = harness()
    const pending = h.engine.recognizeOnce(hear, undefined, 'lessons')
    await flush()
    h.clock.advance(420)
    fail(h, 'service-not-allowed')
    expect(await pending).toEqual(NOT_READY)
    const [line, ...rest] = h.recognizeLines()
    expect(rest).toHaveLength(0)
    expect(line?.data).toMatchObject({
      status: 'not-supported',
      reason: 'not-ready',
      end: 'engine-error',
      error: 'service-not-allowed',
      language: 'de-DE',
      locale: 'de-DE',
      permission: 'granted',
      microphone: 'granted',
      speech: 'granted',
      onDevice: true,
      listed: true,
      installed: null,
      serviceAvailable: true,
      ms: 420,
      app: 'lessons',
      platform: 'ios',
      detail: 'package sentence for service-not-allowed',
    })
    expect(line?.message).toContain('status=not-supported reason=not-ready end=engine-error error=service-not-allowed')
    expect(line?.message).toContain('ms=420 app=lessons')
  })

  it('iOS not-allowed with everything granted is the same answer', async () => {
    const h = harness()
    const pending = listen(h)
    await flush()
    fail(h, 'not-allowed')
    expect(await pending).toEqual(NOT_READY)
    expect(h.recognizeLines()[0]?.data).toMatchObject({ error: 'not-allowed', reason: 'not-ready' })
  })

  it('Android: a model that is not downloaded is language-missing with the same reason, and the code is logged', async () => {
    const h = harness({ platform: 'android' })
    const pending = listen(h)
    await flush()
    fail(h, 'language-not-supported', 13)
    expect(await pending).toEqual({ status: 'language-missing', reason: 'not-ready' })
    expect(h.recognizeLines()[0]?.data).toMatchObject({ error: 'language-not-supported', code: 13, speech: null, installed: true, platform: 'android' })
  })

  it('Android: a missing model is told before the system is asked to start', async () => {
    const h = harness({ platform: 'android', phone: { supported: { locales: ['de-DE'], installedLocales: [] } } })
    expect(await h.engine.recognizeOnce(hear)).toEqual({ status: 'language-missing', reason: 'not-ready' })
    expect(h.started).toHaveLength(0)
    expect(h.recognizeLines()[0]?.data).toMatchObject({ end: 'not-available', listed: true, installed: false, locale: null })
  })

  it('a language the phone does not list stays plain not-supported', async () => {
    const h = harness({ phone: { onDevice: false } })
    expect(await h.engine.recognizeOnce({ language: 'xx-XX' })).toEqual({ status: 'not-supported' })
    expect(h.recognizeLines()[0]?.data).toMatchObject({ status: 'not-supported', reason: null, end: 'not-available', listed: false, onDevice: false })
  })
})

describe('recognition outcome: every end leaves exactly one line', () => {
  it('a heard answer is logged without what was heard, and without the hints', async () => {
    const h = harness()
    const pending = listen(h, { language: 'de-DE', hints: [SECRET] })
    await flush()
    h.emit('result', said(true, SECRET, `${SECRET} again`))
    expect(await pending).toMatchObject({ status: 'heard', transcript: SECRET })
    const lines = h.recognizeLines()
    expect(lines).toHaveLength(1)
    expect(lines[0]?.data).toMatchObject({ status: 'heard', end: 'final-result', error: null })
    expect(JSON.stringify(h.lines)).not.toContain('walrus')
  })

  it('a timeout that kept a partial result logs no word of it', async () => {
    const h = harness()
    const pending = listen(h, { language: 'de-DE', timeoutMs: 3000 })
    await flush()
    h.emit('result', said(false, SECRET))
    h.clock.advance(3000)
    h.emit('end', null)
    expect(await pending).toMatchObject({ status: 'heard' })
    expect(h.recognizeLines()[0]?.data).toMatchObject({ end: 'timeout', ms: 3000 })
    expect(JSON.stringify(h.lines)).not.toContain('walrus')
  })

  it('refused before the system is asked: no package, a recognition running, the audio held', async () => {
    const none = harness({ noPackage: true })
    expect(await none.engine.recognizeOnce(hear, undefined, 'lessons')).toEqual({ status: 'not-supported' })
    expect(none.recognizeLines()[0]?.data).toMatchObject({ end: 'no-engine', app: 'lessons', onDevice: null, locale: null })

    const twice = harness()
    const first = listen(twice)
    await flush()
    expect(await twice.engine.recognizeOnce(hear)).toEqual({ status: 'busy' })
    expect(twice.recognizeLines()[0]?.data).toMatchObject({ status: 'busy', end: 'recognizing' })
    twice.engine.cancel()
    await first

    const held = harness()
    held.owners.claim('live')
    expect(await held.engine.recognizeOnce(hear)).toEqual({ status: 'busy' })
    expect(held.recognizeLines()[0]?.data).toMatchObject({ status: 'busy', end: 'audio-held', heldBy: 'live' })
    expect(held.started).toHaveLength(0)
  })

  it('a refused permission is logged with the answer to the question just asked', async () => {
    const h = harness({ phone: { permission: 'undetermined', requestStatus: 'denied', microphone: 'undetermined' } })
    expect(await h.engine.recognizeOnce(hear)).toEqual({ status: 'permission-denied' })
    expect(h.started).toHaveLength(0)
    expect(h.recognizeLines()).toHaveLength(1)
    expect(h.recognizeLines()[0]?.data).toMatchObject({ status: 'permission-denied', end: 'permission-refused', permission: 'denied', microphone: 'undetermined' })
  })

  it('a run the frame left is cancelled and says so; an app cancel says that instead', async () => {
    const h = harness()
    const left = listen(h)
    await flush()
    h.engine.cancel(undefined, 'frame-left')
    h.emit('end', null)
    expect(await left).toEqual({ status: 'cancelled' })
    const called = listen(h)
    await flush()
    h.engine.cancel()
    h.emit('end', null)
    expect(await called).toEqual({ status: 'cancelled' })
    expect(h.recognizeLines().map((l) => l.data['end'])).toEqual(['frame-left', 'cancel-called'])
  })

  it('a run cancelled while it still prepares names who cancelled it', async () => {
    const h = harness()
    const pending = h.engine.recognizeOnce(hear)
    h.engine.cancel(undefined, 'unmounted')
    expect(await pending).toEqual({ status: 'cancelled' })
    expect(h.started).toHaveLength(0)
    expect(h.recognizeLines()[0]?.data).toMatchObject({ end: 'unmounted' })
  })

  it('a permission read that fails is unknown in the line and changes no answer', async () => {
    const h = harness({ phone: { microphone: new Error('no such call') } })
    const pending = listen(h)
    await flush()
    h.emit('result', said(true, 'hallo'))
    expect(await pending).toMatchObject({ status: 'heard' })
    expect(h.recognizeLines()[0]?.data).toMatchObject({ microphone: 'unknown', permission: 'granted' })
  })
})

describe('recognition outcome: a second attempt after a changed setting', () => {
  it('reads the phone again: not ready, then heard, with no restart in between', async () => {
    const h = harness({ phone: { onDevice: false } })
    expect(await h.engine.recognizeOnce(hear)).toEqual(NOT_READY)
    expect(h.started).toHaveLength(0)
    h.phone.onDevice = true
    const pending = listen(h)
    await flush()
    expect(h.asked.onDevice).toBe(2)
    expect(h.started).toHaveLength(1)
    h.emit('result', said(true, 'hallo'))
    expect(await pending).toMatchObject({ status: 'heard' })
  })

  it('availability is read on every call and carries the reason', async () => {
    const h = harness({ phone: { onDevice: false } })
    expect(await h.engine.inputAvailability('de-DE', 'lessons')).toEqual(NOT_READY)
    h.phone.onDevice = true
    expect(await h.engine.inputAvailability('de-DE', 'lessons')).toEqual({ status: 'available' })
    expect(h.asked.onDevice).toBe(2)
  })

  it('iOS: after a readiness error the next start asks for the same language in a spelling that rebuilds the recognizer', async () => {
    const h = harness()
    const first = listen(h)
    await flush()
    fail(h, 'service-not-allowed')
    await first
    const second = listen(h)
    await flush()
    h.emit('result', said(true, 'hallo'))
    h.emit('end', null)
    await second
    const third = listen(h)
    await flush()
    h.emit('end', null)
    await third
    expect(h.started.map((o) => o.lang)).toEqual(['de-DE', 'de_DE', 'de-DE'])
    expect(h.recognizeLines().map((l) => l.data['locale'])).toEqual(['de-DE', 'de_DE', 'de-DE'])
  })

  it('Android never changes the spelling, and silence does not ask for a rebuild on iOS', async () => {
    const android = harness({ platform: 'android' })
    const a1 = listen(android)
    await flush()
    fail(android, 'service-not-allowed')
    await a1
    const a2 = listen(android)
    await flush()
    android.emit('end', null)
    await a2
    expect(android.started.map((o) => o.lang)).toEqual(['de-DE', 'de-DE'])

    const ios = harness()
    const i1 = listen(ios)
    await flush()
    fail(ios, 'no-speech')
    await i1
    const i2 = listen(ios)
    await flush()
    ios.emit('end', null)
    await i2
    expect(ios.started.map((o) => o.lang)).toEqual(['de-DE', 'de-DE'])
  })
})

describe('input availability line', () => {
  it('is written when the answer for an app and language changes, not on every question', async () => {
    const h = harness({ phone: { onDevice: false } })
    const lines = () => h.lines.filter((l) => l.message.startsWith('input-availability '))
    await h.engine.inputAvailability('de-DE', 'lessons')
    await h.engine.inputAvailability('de-DE', 'lessons')
    expect(lines()).toHaveLength(1)
    expect(lines()[0]?.data).toMatchObject({ status: 'not-supported', reason: 'not-ready', language: 'de-DE', onDevice: false, listed: true, app: 'lessons' })
    h.phone.onDevice = true
    await h.engine.inputAvailability('de-DE', 'lessons')
    await h.engine.inputAvailability('de-DE', 'stories')
    expect(lines().map((l) => [l.data['status'], l.data['app']])).toEqual([
      ['not-supported', 'lessons'],
      ['available', 'lessons'],
      ['available', 'stories'],
    ])
  })

  it('remembers an answer under the tag as it is logged, so two tags that log alike are one line', () => {
    const lines: LoggedLine[] = []
    const speechLog = createSpeechLog('ios', (message, data) => lines.push({ message, data }))
    const long = 'de-'.padEnd(60, 'q')
    speechLog.inputAvailability({ status: 'not-supported', reason: undefined, language: `${long}a`, probe: null, appId: 'lessons' })
    speechLog.inputAvailability({ status: 'not-supported', reason: undefined, language: `${long}b`, probe: null, appId: 'lessons' })
    expect(lines).toHaveLength(1)
  })

  it('forgets the oldest answer past its bound, and an answer asked again is not the oldest', () => {
    const lines: LoggedLine[] = []
    const speechLog = createSpeechLog('ios', (message, data) => lines.push({ message, data }))
    const ask = (language: string) => speechLog.inputAvailability({ status: 'available', reason: undefined, language, probe: null, appId: 'lessons' })
    const tag = (n: number) => `l${n}`
    for (let n = 0; n < AVAILABILITY_MEMORY_MAX; n++) ask(tag(n))
    // Full, nothing forgotten: the first is still remembered. Its answer then changes, which makes it the newest.
    ask(tag(0))
    expect(lines).toHaveLength(AVAILABILITY_MEMORY_MAX)
    speechLog.inputAvailability({ status: 'not-supported', reason: undefined, language: tag(0), probe: null, appId: 'lessons' })
    // One more pair pushes out the oldest, which is now the second.
    ask(tag(AVAILABILITY_MEMORY_MAX))
    const before = lines.length
    speechLog.inputAvailability({ status: 'not-supported', reason: undefined, language: tag(0), probe: null, appId: 'lessons' })
    expect(lines).toHaveLength(before)
    ask(tag(1))
    expect(lines).toHaveLength(before + 1)
  })

  it('a binary without the package says so once', async () => {
    const h = harness({ noPackage: true })
    expect(await h.engine.inputAvailability('de-DE')).toEqual({ status: 'not-supported' })
    expect(h.lines[0]?.message).toBe('input-availability status=not-supported language=de-DE platform=ios')
  })
})

describe('recognize line', () => {
  const facts: RecognizeLogFacts = {
    status: 'error',
    reason: undefined,
    end: 'engine-error',
    error: 'audio-capture',
    code: null,
    detail: 'x'.repeat(300),
    language: 'y'.repeat(300),
    locale: null,
    probe: null,
    durationMs: 12.6,
    appId: 'z'.repeat(300),
  }

  it('cuts every value that comes from outside the kit', () => {
    const line = recognizeLogLine('ios', facts)
    expect(String(line.data['detail']).length).toBeLessThanOrEqual(101)
    expect(String(line.data['language']).length).toBeLessThanOrEqual(36)
    expect(String(line.data['app']).length).toBeLessThanOrEqual(81)
    expect(line.data['ms']).toBe(13)
  })

  it('cuts the asked tag inside the package sentence as it cuts the tag itself', () => {
    const language = `de-${'q'.repeat(60)}`
    const sent = language.replace(/-/g, '_')
    const line = recognizeLogLine('ios', { ...facts, language, locale: sent, detail: `no ${language} / ${sent} here` })
    expect(line.data['language']).toBe(`${language.slice(0, 35)}…`)
    expect(line.data['detail']).toBe(`no ${language.slice(0, 35)}… / ${sent.slice(0, 35)}… here`)
    expect(recognizeLogLine('ios', { ...facts, language: 'de-DE', detail: 'no de-DE here' }).data['detail']).toBe('no de-DE here')
  })

  it('leaves out what was not read, and quotes a sentence', () => {
    const line = recognizeLogLine('android', { ...facts, detail: 'Insufficient permissions', language: 'de-DE', appId: null })
    expect(line.message).toBe('recognize status=error end=engine-error error=audio-capture language=de-DE ms=13 platform=android detail="Insufficient permissions"')
    expect(inputAvailabilityLogLine('web', { status: 'not-supported', reason: undefined, language: 'de-DE', probe: null, appId: 'lessons' }).message).toBe(
      'input-availability status=not-supported language=de-DE app=lessons platform=web',
    )
  })
})
