import { describe, expect, it, vi } from 'vitest'

import { createAudioOwners } from '../../audio/audio-owners.js'
import type { SpeechSupport } from '../../speech/speech-support.js'
import {
  createSpeechEngine,
  END_DRAIN_MS,
  VOICE_RETRY_MS,
  type RecognitionPackage,
  type SpeechEngine,
  type SpeechPackage,
  type SpeechPackageOptions,
} from '../kit-speech-engine.js'
import type { PackageVoice, SpeechPlatform } from '../kit-speech-output-model.js'
import { createSpeechLog } from '../kit-speech-log.js'
import { fakeClock, flush, type LoggedLine } from './kit-speech-fakes.js'

const VOICES: readonly PackageVoice[] = [
  { identifier: 'de-voice', name: 'Anna', quality: 'Enhanced', language: 'de-DE' },
  { identifier: 'it-voice', name: 'Elsa', quality: 'Default', language: 'it-IT' },
]

interface Harness {
  readonly engine: SpeechEngine
  readonly owners: ReturnType<typeof createAudioOwners>
  readonly clock: ReturnType<typeof fakeClock>
  readonly lines: LoggedLine[]
  readonly speech: { calls: { text: string; options: SpeechPackageOptions }[]; stop: ReturnType<typeof vi.fn>; voiceReads: number }
  readonly rec: RecPackage
  readonly playback: ReturnType<typeof vi.fn>
  readonly log: string[]
  /** The walkie's native phase: holds the audio with an empty registry. */
  readonly walkie: { holding: boolean }
}

type Listener = (event: never) => void
interface RecPackage extends RecognitionPackage {
  readonly started: Parameters<RecognitionPackage['start']>[0][]
  readonly aborted: { count: number }
  readonly session: {
    active: [boolean, { notifyOthersOnDeactivation: boolean } | undefined][]
    /** Runs inside the deactivation: a claim that appears during the restore, or a throw. */
    onDeactivate: (() => void) | null
  }
  readonly requested: { count: number }
  emit(event: 'result' | 'error' | 'end', body: unknown): void
  /** Calls the listeners that were already removed: a late event of an old run. */
  emitStale(event: 'result' | 'error' | 'end', body: unknown): void
}

function makeRec(permission: { status: string }, requestStatus: string, order: string[]): RecPackage {
  const live = new Map<string, Set<Listener>>()
  const everything: { event: string; listener: Listener; removed: boolean }[] = []
  const started: RecPackage['started'] = []
  const aborted = { count: 0 }
  const requested = { count: 0 }
  const session: RecPackage['session'] = { active: [], onDeactivate: null }
  const pkg: RecPackage = {
    started,
    aborted,
    session,
    requested,
    start: (o) => {
      started.push(o)
    },
    abort: () => {
      aborted.count++
    },
    getPermissionsAsync: () => Promise.resolve(permission),
    requestPermissionsAsync: () => {
      requested.count++
      return Promise.resolve({ status: requestStatus })
    },
    getSupportedLocales: () => Promise.resolve({ locales: ['de-DE'], installedLocales: ['de-DE'] }),
    supportsOnDeviceRecognition: () => true,
    setAudioSessionActiveIOS: (value, options) => {
      session.active.push([value, options])
      order.push(`deactivate:${String(value)}`)
      session.onDeactivate?.()
    },
    addListener: (event: string, listener: Listener) => {
      const set = live.get(event) ?? new Set<Listener>()
      set.add(listener)
      live.set(event, set)
      const entry = { event, listener, removed: false }
      everything.push(entry)
      return {
        remove: () => {
          entry.removed = true
          set.delete(listener)
        },
      }
    },
    emit: (event, body) => live.get(event)?.forEach((l) => l(body as never)),
    emitStale: (event, body) => everything.filter((e) => e.event === event && e.removed).forEach((e) => e.listener(body as never)),
  }
  return pkg
}

interface Options {
  readonly platform?: SpeechPlatform
  readonly apiLevel?: number
  readonly voices?: () => readonly PackageVoice[]
  readonly permission?: string
  readonly requestStatus?: string
  readonly noSpeechPackage?: boolean
  readonly noRecognitionPackage?: boolean
  readonly onDevice?: boolean
}

function harness(options: Options = {}): Harness {
  const platform = options.platform ?? 'ios'
  const order: string[] = []
  const owners = createAudioOwners()
  const clock = fakeClock()
  const log: string[] = []
  const lines: LoggedLine[] = []
  const walkie = { holding: false }
  const speech = { calls: [] as { text: string; options: SpeechPackageOptions }[], stop: vi.fn(() => Promise.resolve()), voiceReads: 0 }
  const speechPkg: SpeechPackage = {
    speak: (text, o) => {
      speech.calls.push({ text, options: o })
    },
    stop: () => speech.stop(),
    getAvailableVoicesAsync: () => {
      speech.voiceReads++
      return Promise.resolve((options.voices ?? (() => VOICES))())
    },
  }
  const rec = makeRec({ status: options.permission ?? 'granted' }, options.requestStatus ?? 'granted', order)
  const playback = vi.fn(() => {
    order.push('playback')
    return Promise.resolve()
  })
  const support: SpeechSupport = {
    onDeviceRecognitionSupported: () => Promise.resolve(options.onDevice ?? true),
    textToSpeechLanguageStatus: () => Promise.resolve('engine-not-ready'),
  }
  const engine = createSpeechEngine({
    platform,
    apiLevel: options.apiLevel ?? 34,
    speechPackage: () => (options.noSpeechPackage === true ? null : speechPkg),
    recognitionPackage: () => (options.noRecognitionPackage === true ? null : rec),
    support,
    owners,
    walkieHoldsAudio: () => walkie.holding,
    configureForPlayback: playback,
    clock,
    warn: (m) => log.push(m),
    speechLog: createSpeechLog(platform, (message, data) => lines.push({ message, data })),
  })
  return { engine, owners, clock, speech, rec, playback, log, walkie, lines }
}

const say = { text: 'Guten Tag', language: 'de-DE' }

describe('speech engine: output', () => {
  it('a missing package answers not-supported and speak fails without throwing', async () => {
    const h = harness({ noSpeechPackage: true })
    expect(await h.engine.outputAvailability('de-DE')).toBe('not-supported')
    expect(await h.engine.speak(say)).toBe('error')
    expect(await h.engine.voices('de-DE')).toEqual([])
  })

  it('refuses busy while the registry is held, without touching the package', async () => {
    const h = harness()
    h.owners.claim('live')
    expect(await h.engine.speak(say)).toBe('busy')
    expect(h.speech.calls).toHaveLength(0)
  })

  it('validates text and voice before speaking', async () => {
    const h = harness()
    expect(await h.engine.speak({ ...say, text: '   ' })).toBe('error')
    expect(await h.engine.speak({ ...say, text: 'x'.repeat(4001) })).toBe('error')
    expect(await h.engine.speak({ ...say, voiceId: 'nope' })).toBe('error')
    expect(h.speech.calls).toHaveLength(0)
  })

  it('always passes the rate; Android gets the bare language and a voice id, no session call', async () => {
    const h = harness({ platform: 'android' })
    const done = h.engine.speak(say)
    await flush()
    const call = h.speech.calls[0]
    expect(call?.options.rate).toBe(1)
    expect(call?.options.language).toBe('de')
    expect(call?.options.voice).toBe('de-voice')
    call?.options.onDone()
    expect(await done).toBe('done')
    expect(h.playback).not.toHaveBeenCalled()
  })

  it('iOS takes the full tag and makes the playback session audible first', async () => {
    const h = harness({ platform: 'ios' })
    const done = h.engine.speak({ ...say, rate: 0.7 })
    await flush()
    expect(h.playback).toHaveBeenCalledTimes(1)
    const call = h.speech.calls[0]
    expect(call?.options.language).toBe('de-DE')
    expect(call?.options.rate).toBe(0.7)
    call?.options.onDone()
    expect(await done).toBe('done')
  })

  it('a second speak stops the first, which resolves stopped exactly once', async () => {
    const h = harness()
    const results: string[] = []
    void h.engine.speak(say).then((r) => results.push(`first:${r}`))
    await flush()
    const first = h.speech.calls[0]
    void h.engine.speak({ ...say, text: 'Zweiter' }).then((r) => results.push(`second:${r}`))
    await flush()
    expect(results).toEqual(['first:stopped'])
    expect(h.speech.stop).toHaveBeenCalled()
    // The old run's own late callbacks change nothing.
    first?.options.onStopped()
    first?.options.onDone()
    await flush()
    expect(results).toEqual(['first:stopped'])
    h.speech.calls[1]?.options.onDone()
    await flush()
    expect(results).toEqual(['first:stopped', 'second:done'])
  })

  it('the watchdog ends a speak that never calls back', async () => {
    const h = harness()
    const done = h.engine.speak(say)
    await flush()
    h.clock.advance(60_000)
    expect(await done).toBe('error')
  })

  it('reads an empty voice list once more after a wait, then gives up', async () => {
    const h = harness({ voices: () => [] })
    const pending = h.engine.outputAvailability('de-DE')
    await flush()
    expect(h.speech.voiceReads).toBe(1)
    h.clock.advance(VOICE_RETRY_MS)
    expect(await pending).toBe('not-supported')
    expect(h.speech.voiceReads).toBe(2)
  })

  it('a voice list that fills in after the wait is used', async () => {
    let calls = 0
    const h = harness({ voices: () => (calls++ === 0 ? [] : VOICES) })
    const pending = h.engine.outputAvailability('de-DE')
    await flush()
    h.clock.advance(VOICE_RETRY_MS)
    expect(await pending).toBe('available')
  })

  it('stops at once with busy when a claim appears, and leaves the session alone', async () => {
    const h = harness({ platform: 'ios' })
    const done = h.engine.speak(say)
    await flush()
    const playbackCalls = h.playback.mock.calls.length
    h.speech.stop.mockClear()
    h.owners.claim('call')
    expect(await done).toBe('busy')
    expect(h.speech.stop).toHaveBeenCalled()
    expect(h.playback.mock.calls.length).toBe(playbackCalls)
  })

  it('stop() resolves the running speak with stopped', async () => {
    const h = harness()
    const done = h.engine.speak(say)
    await flush()
    h.engine.stop()
    expect(await done).toBe('stopped')
  })
})

const hear = { language: 'de-DE' }
const result = (transcript: string, isFinal: boolean) => ({ isFinal, results: [{ transcript, confidence: 1 }] })

describe('speech engine: input', () => {
  it('a missing package answers not-supported', async () => {
    const h = harness({ noRecognitionPackage: true })
    expect(await h.engine.inputAvailability('de-DE')).toEqual({ status: 'not-supported' })
    expect(await h.engine.recognizeOnce(hear)).toEqual({ status: 'not-supported' })
  })

  it('availability never asks for the permission', async () => {
    const h = harness({ permission: 'undetermined' })
    expect(await h.engine.inputAvailability('de-DE')).toEqual({ status: 'permission-needed' })
    expect(h.rec.requested.count).toBe(0)
  })

  it('recognizeOnce asks for the permission, and a refusal is permission-denied without starting', async () => {
    const asked = harness({ permission: 'undetermined' })
    const pending = asked.engine.recognizeOnce(hear)
    await flush()
    expect(asked.rec.requested.count).toBe(1)
    asked.rec.emit('result', result('hallo', true))
    expect(await pending).toMatchObject({ status: 'heard' })
    const refused = harness({ permission: 'undetermined', requestStatus: 'denied' })
    expect(await refused.engine.recognizeOnce(hear)).toEqual({ status: 'permission-denied' })
    expect(refused.rec.started).toHaveLength(0)
  })

  it('Android below API 33 is not-supported and nothing is asked', async () => {
    const h = harness({ platform: 'android', apiLevel: 32, permission: 'undetermined' })
    expect(await h.engine.recognizeOnce(hear)).toEqual({ status: 'not-supported' })
    expect(h.rec.requested.count).toBe(0)
  })

  it('iOS without on-device recognition for a listed language is not-ready before any prompt', async () => {
    const h = harness({ onDevice: false, permission: 'undetermined' })
    expect(await h.engine.recognizeOnce(hear)).toEqual({ status: 'not-supported', reason: 'not-ready' })
    expect(h.rec.requested.count).toBe(0)
  })

  it('is busy while the registry is held and never starts', async () => {
    const h = harness()
    h.owners.claim('walkie')
    expect(await h.engine.recognizeOnce(hear)).toEqual({ status: 'busy' })
    expect(h.rec.started).toHaveLength(0)
  })

  it('stops its own running speech first', async () => {
    const h = harness()
    const speaking = h.engine.speak(say)
    await flush()
    const listening = h.engine.recognizeOnce(hear)
    await flush()
    expect(await speaking).toBe('stopped')
    h.rec.emit('result', result('ja', true))
    expect(await listening).toMatchObject({ status: 'heard' })
  })

  it('requires on-device recognition, passes hints on iOS, never sets continuous', async () => {
    const h = harness({ platform: 'ios' })
    const pending = h.engine.recognizeOnce({ language: 'de-DE', hints: [' Hund ', 'Hund', ''], maxAlternatives: 4 })
    await flush()
    const options = h.rec.started[0]
    expect(options).toMatchObject({ lang: 'de-DE', requiresOnDeviceRecognition: true, maxAlternatives: 4, contextualStrings: ['Hund'] })
    expect(options && 'continuous' in options).toBe(false)
    h.rec.emit('end', null)
    await pending
    const android = harness({ platform: 'android' })
    const p2 = android.engine.recognizeOnce({ language: 'de-DE', hints: ['Hund'] })
    await flush()
    expect(android.rec.started[0] && 'continuous' in android.rec.started[0]).toBe(false)
    expect(android.rec.started[0]?.contextualStrings).toBeUndefined()
    android.rec.emit('end', null)
    await p2
  })

  it('the timer ends the run and keeps the last interim result', async () => {
    const h = harness()
    const pending = h.engine.recognizeOnce({ language: 'de-DE', timeoutMs: 5000 })
    await flush()
    h.rec.emit('result', result('guten', false))
    h.clock.advance(5000)
    expect(await pending).toEqual({ status: 'heard', transcript: 'guten', alternatives: [] })
    expect(h.rec.aborted.count).toBe(1)
  })

  it('cancel resolves cancelled', async () => {
    const h = harness()
    const pending = h.engine.recognizeOnce(hear)
    await flush()
    h.engine.cancel()
    expect(await pending).toEqual({ status: 'cancelled' })
    expect(h.rec.aborted.count).toBe(1)
  })

  it('a claim during recognition stops it with busy and does not reset the session', async () => {
    const h = harness()
    const pending = h.engine.recognizeOnce(hear)
    await flush()
    const before = h.playback.mock.calls.length
    h.owners.claim('intercom')
    expect(await pending).toEqual({ status: 'busy' })
    expect(h.rec.aborted.count).toBe(1)
    expect(h.rec.session.active).toHaveLength(0)
    expect(h.playback.mock.calls.length).toBe(before)
  })

  it.each([
    ['an error', (h: Harness) => h.rec.emit('error', { error: 'network', message: 'x' })],
    ['the end', (h: Harness) => h.rec.emit('end', null)],
    ['a final result', (h: Harness) => h.rec.emit('result', result('ja', true))],
    ['the timer', (h: Harness) => h.clock.advance(60_000)],
    ['a cancel', (h: Harness) => h.engine.cancel()],
    ['an interruption', (h: Harness) => h.rec.emit('error', { error: 'interrupted', message: 'call' })],
  ])('iOS restores the session after %s: deactivate for others, then the playback category', async (_name, finish) => {
    const h = harness({ platform: 'ios' })
    const pending = h.engine.recognizeOnce(hear)
    await flush()
    finish(h)
    await pending
    expect(h.rec.session.active).toEqual([[false, { notifyOthersOnDeactivation: true }]])
    expect(h.playback).toHaveBeenCalledTimes(1)
  })

  it('Android never touches the session', async () => {
    const h = harness({ platform: 'android' })
    const pending = h.engine.recognizeOnce(hear)
    await flush()
    h.rec.emit('error', { error: 'network', message: 'x' })
    await pending
    expect(h.rec.session.active).toHaveLength(0)
    expect(h.playback).not.toHaveBeenCalled()
  })

  it('a late event of an old run does not touch a newer one', async () => {
    const h = harness({ platform: 'ios' })
    const first = h.engine.recognizeOnce(hear)
    await flush()
    h.rec.emit('end', null)
    await first
    const sessionCalls = h.rec.session.active.length
    const second = h.engine.recognizeOnce(hear)
    await flush()
    h.rec.emitStale('end', null)
    h.rec.emitStale('error', { error: 'network', message: 'x' })
    await flush()
    expect(h.rec.session.active.length).toBe(sessionCalls)
    h.rec.emit('result', result('ja', true))
    expect(await second).toMatchObject({ status: 'heard' })
  })

  it('a second recognizeOnce while one runs is busy', async () => {
    const h = harness()
    const first = h.engine.recognizeOnce(hear)
    await flush()
    expect(await h.engine.recognizeOnce(hear)).toEqual({ status: 'busy' })
    h.rec.emit('end', null)
    await first
  })

  it('speak is busy while a recognition runs', async () => {
    const h = harness()
    const pending = h.engine.recognizeOnce(hear)
    await flush()
    expect(await h.engine.speak(say)).toBe('busy')
    h.engine.stopAll()
    expect(await pending).toEqual({ status: 'cancelled' })
  })

  it('the engine never claims in the registry', async () => {
    const h = harness()
    const pending = h.engine.recognizeOnce(hear)
    await flush()
    expect(h.owners.isBusy()).toBe(false)
    h.rec.emit('end', null)
    await pending
  })

  it('a claim that appears during the restore skips the playback category', async () => {
    const h = harness({ platform: 'ios' })
    const pending = h.engine.recognizeOnce(hear)
    await flush()
    h.rec.session.onDeactivate = () => {
      h.owners.claim('walkie')
    }
    h.rec.emit('end', null)
    await pending
    expect(h.rec.session.active).toHaveLength(1)
    expect(h.playback).not.toHaveBeenCalled()
  })

  it('a failed deactivation is logged and the playback category is still put back', async () => {
    const h = harness({ platform: 'ios' })
    const pending = h.engine.recognizeOnce(hear)
    await flush()
    h.rec.session.onDeactivate = () => {
      throw new Error('session busy')
    }
    h.rec.emit('end', null)
    await pending
    expect(h.log).toContain('[speech] session deactivation failed')
    expect(h.playback).toHaveBeenCalledTimes(1)
  })

  it('the next run waits for the previous end, so a late aborted error and end cannot settle it', async () => {
    const h = harness({ platform: 'android' })
    const first = h.engine.recognizeOnce(hear)
    await flush()
    h.engine.cancel()
    expect(await first).toEqual({ status: 'cancelled' })
    const second = h.engine.recognizeOnce(hear)
    await flush()
    expect(h.rec.started).toHaveLength(1)
    // The package answers the abort late: it reaches every live listener.
    h.rec.emit('error', { error: 'aborted', message: 'Speech recognition aborted.' })
    h.rec.emit('end', null)
    await flush()
    expect(h.rec.started).toHaveLength(2)
    h.rec.emit('result', result('ja', true))
    expect(await second).toMatchObject({ status: 'heard', transcript: 'ja' })
  })

  it('an end that never comes is waited for only a bounded time, and a late aborted error is ignored then', async () => {
    const h = harness({ platform: 'android' })
    const first = h.engine.recognizeOnce(hear)
    await flush()
    h.engine.cancel()
    await first
    const second = h.engine.recognizeOnce(hear)
    await flush()
    h.clock.advance(END_DRAIN_MS)
    await flush()
    expect(h.rec.started).toHaveLength(2)
    h.rec.emit('error', { error: 'aborted', message: 'late' })
    await flush()
    h.rec.emit('result', result('nein', true))
    expect(await second).toMatchObject({ status: 'heard', transcript: 'nein' })
  })

  it('an error that arrives before any start event still settles the run', async () => {
    const h = harness({ platform: 'android' })
    const pending = h.engine.recognizeOnce(hear)
    await flush()
    h.rec.emit('error', { error: 'language-not-supported', message: 'x', code: 13 })
    expect(await pending).toEqual({ status: 'language-missing', reason: 'not-ready' })
  })

  it("stop(owner) and cancel(owner) leave another owner's speech and recognition alone", async () => {
    const h = harness()
    const a = {}
    const b = {}
    const speaking = h.engine.speak(say, b)
    await flush()
    h.engine.stop(a)
    h.clock.advance(1)
    const stopsBefore = h.speech.stop.mock.calls.length
    h.engine.stop(a)
    expect(h.speech.stop.mock.calls.length).toBe(stopsBefore)
    h.engine.stop(b)
    expect(await speaking).toBe('stopped')

    const hearing = h.engine.recognizeOnce(hear, b)
    await flush()
    h.engine.cancel(a)
    expect(h.rec.aborted.count).toBe(0)
    h.engine.cancel(b)
    expect(await hearing).toEqual({ status: 'cancelled' })
  })

  it('stop(owner) also ends a speak of that owner that is still preparing', async () => {
    const h = harness()
    const owner = {}
    const pending = h.engine.speak(say, owner)
    h.engine.stop(owner)
    expect(await pending).toBe('stopped')
    expect(h.speech.calls).toHaveLength(0)
  })

  it('cancel(owner) ends a recognition of that owner that is still preparing', async () => {
    const h = harness()
    const owner = {}
    const pending = h.engine.recognizeOnce(hear, owner)
    h.engine.cancel(owner)
    expect(await pending).toEqual({ status: 'cancelled' })
    expect(h.rec.started).toHaveLength(0)
  })

  it('speak and recognizeOnce are busy while the walkie phase holds the audio, with an empty registry', async () => {
    const h = harness()
    h.walkie.holding = true
    expect(h.owners.isBusy()).toBe(false)
    expect(await h.engine.speak(say)).toBe('busy')
    expect(await h.engine.recognizeOnce(hear)).toEqual({ status: 'busy' })
    expect(h.speech.calls).toHaveLength(0)
    expect(h.rec.started).toHaveLength(0)
  })

  it('a walkie phase already holding when the run ends skips the whole restore', async () => {
    const h = harness({ platform: 'ios' })
    const pending = h.engine.recognizeOnce(hear)
    await flush()
    h.walkie.holding = true
    h.rec.emit('end', null)
    await pending
    expect(h.rec.session.active).toHaveLength(0)
    expect(h.playback).not.toHaveBeenCalled()
  })

  it('a walkie phase that appears between the deactivate and the playback category skips the latter', async () => {
    const h = harness({ platform: 'ios' })
    const pending = h.engine.recognizeOnce(hear)
    await flush()
    h.rec.session.onDeactivate = () => {
      h.walkie.holding = true
    }
    h.rec.emit('end', null)
    await pending
    expect(h.rec.session.active).toHaveLength(1)
    expect(h.playback).not.toHaveBeenCalled()
  })

  it('without a walkie phase the restore runs as before', async () => {
    const h = harness({ platform: 'ios' })
    const pending = h.engine.recognizeOnce(hear)
    await flush()
    h.rec.emit('end', null)
    await pending
    expect(h.rec.session.active).toHaveLength(1)
    expect(h.playback).toHaveBeenCalledTimes(1)
  })
})
