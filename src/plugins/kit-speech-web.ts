/**
 * kit-speech-web — text-to-speech through the browser's voice (host API 23, planning#1466). Recognition is not
 * offered in a browser: the kit answers `not-supported` there. The browser objects are injected, so the rules run
 * without a DOM.
 */
import type { AudioOwners } from '../audio/audio-owners.js'
import {
  normalizeSpeechRate,
  speakWatchdogMs,
  outputAvailability,
  chooseVoice,
  toSpeechVoice,
  type PackageVoice,
  type SpeakStatus,
  type SpeechOutputAvailability,
  type SpeechVoice,
  type VoiceChoice,
} from './kit-speech-output-model.js'
import type { SpeakEndReason, SpeechLog } from './kit-speech-log.js'
import type { SpeakInput, SpeechClock, SpeechOwner } from './kit-speech-engine.js'

export interface WebVoice {
  readonly voiceURI: string
  readonly name: string
  readonly lang: string
}

export interface WebUtterance {
  text: string
  lang: string
  rate: number
  voice: WebVoice | null
  onend: (() => void) | null
  onerror: ((event: { readonly error?: string }) => void) | null
}

export interface WebSynthesis {
  getVoices(): readonly WebVoice[]
  speak(utterance: WebUtterance): void
  cancel(): void
}

export interface WebSpeechOutput {
  availability(language: string): Promise<SpeechOutputAvailability>
  voices(language: string): Promise<readonly SpeechVoice[]>
  speak(input: SpeakInput, owner?: SpeechOwner): Promise<SpeakStatus>
  /** With an owner, only an utterance that owner started is stopped. */
  stop(owner?: SpeechOwner): void
}

const toPackageVoice = (v: WebVoice): PackageVoice => ({ identifier: v.voiceURI, name: v.name, quality: 'Default', language: v.lang })

/** `speechSynthesis` interrupted or cancelled an utterance on purpose: not a failure. */
const STOPPED_ERRORS = ['canceled', 'cancelled', 'interrupted']

interface WebRun {
  readonly owner: SpeechOwner | undefined
  settle(status: SpeakStatus, reason: SpeakEndReason): void
}

/** How one `speak` ended, with what the log line needs. */
interface WebSpeakOutcome {
  readonly status: SpeakStatus
  readonly reason: SpeakEndReason
  readonly choice: VoiceChoice | null
  readonly heldBy?: string
}

export interface BrowserSpeech {
  readonly synth: WebSynthesis
  readonly makeUtterance: (text: string) => WebUtterance
}

export function createWebSpeechOutput(
  browser: BrowserSpeech | null,
  owners: Pick<AudioOwners, 'isBusy' | 'held' | 'subscribe'>,
  clock: SpeechClock,
  speechLog: SpeechLog,
): WebSpeechOutput {
  const synth = browser?.synth ?? null
  let current: WebRun | null = null

  /** Settles the running utterance before the browser's own cancel event can name a vaguer reason. */
  function stopCurrent(reason: SpeakEndReason): void {
    current?.settle('stopped', reason)
    synth?.cancel()
  }

  function stop(owner?: SpeechOwner): void {
    if (owner !== undefined && current?.owner !== owner) return
    stopCurrent('stop-called')
  }

  function run(input: SpeakInput, owner?: SpeechOwner): Promise<WebSpeakOutcome> {
    const refused = (reason: SpeakEndReason, choice: VoiceChoice | null = null): Promise<WebSpeakOutcome> =>
      Promise.resolve({ status: 'error', reason, choice })
    const text = input.text.trim()
    if (browser === null) return refused('no-engine')
    if (text === '') return refused('empty-text')
    if (input.language.trim() === '') return refused('no-language')
    if (owners.isBusy()) {
      return Promise.resolve({ status: 'busy', reason: 'audio-held', choice: null, heldBy: owners.held().join(',') })
    }
    stopCurrent('replaced')
    const voices = browser.synth.getVoices()
    const packageVoices = voices.map(toPackageVoice)
    speechLog.voices(input.language, packageVoices)
    const choice = chooseVoice(packageVoices, input.language, input.voiceId)
    const voice = voices.find((v) => v.voiceURI === choice.voice?.identifier) ?? null
    if (input.voiceId !== undefined && voice === null) return refused('unknown-voice', choice)
    return new Promise<WebSpeakOutcome>((resolve) => {
      let done = false
      let cancelWatchdog: () => void = () => undefined
      let unsubscribe: () => void = () => undefined
      const end = (status: SpeakStatus, reason: SpeakEndReason, heldBy?: string): void => {
        if (done) return
        done = true
        cancelWatchdog()
        unsubscribe()
        if (current === mine) current = null
        resolve({ status, reason, choice, ...(heldBy === undefined ? {} : { heldBy }) })
      }
      const mine: WebRun = { owner, settle: (status, reason) => end(status, reason) }
      current = mine
      unsubscribe = owners.subscribe(() => {
        if (!owners.isBusy()) return
        // A new owner holds the audio: stop at once.
        end('busy', 'audio-taken', owners.held().join(','))
        browser.synth.cancel()
      })
      // A browser that never fires onend or onerror must not leave the call pending.
      cancelWatchdog = clock.after(() => {
        end('error', 'watchdog')
        browser.synth.cancel()
      }, speakWatchdogMs(text, input.rate))
      const utterance = browser.makeUtterance(text)
      utterance.lang = input.language
      utterance.rate = normalizeSpeechRate(input.rate)
      utterance.voice = voice
      utterance.onend = () => end('done', 'finished')
      utterance.onerror = (event) =>
        STOPPED_ERRORS.includes(event.error ?? '') ? end('stopped', 'system-stopped') : end('error', 'system-error')
      try {
        browser.synth.speak(utterance)
      } catch {
        end('error', 'speak-threw')
      }
    })
  }

  return {
    async availability(language) {
      if (synth === null) return 'not-supported'
      // A browser fills its voice list late: an empty list is not-supported here, not "not known yet".
      const state = outputAvailability(synth.getVoices().map(toPackageVoice), language, true)
      return state === 'voices-unknown' ? 'not-supported' : state
    },
    async voices(language) {
      if (synth === null) return []
      const wanted = (language.split(/[-_]/)[0] ?? '').toLowerCase()
      return synth
        .getVoices()
        .map(toPackageVoice)
        .filter((v) => (v.language.split(/[-_]/)[0] ?? '').toLowerCase() === wanted)
        .map(toSpeechVoice)
    },
    async speak(input, owner) {
      const startedAt = clock.now()
      const outcome = await run(input, owner)
      speechLog.speak({
        status: outcome.status,
        reason: outcome.reason,
        language: input.language,
        voiceId: input.voiceId,
        choice: outcome.choice,
        rate: normalizeSpeechRate(input.rate),
        textLength: input.text.trim().length,
        durationMs: clock.now() - startedAt,
        ...(outcome.heldBy === undefined ? {} : { heldBy: outcome.heldBy }),
      })
      return outcome.status
    },
    stop,
  }
}

function isWebSynthesis(value: unknown): value is WebSynthesis {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof Reflect.get(value, 'speak') === 'function' &&
    typeof Reflect.get(value, 'getVoices') === 'function' &&
    typeof Reflect.get(value, 'cancel') === 'function'
  )
}

function isWebUtterance(value: unknown): value is WebUtterance {
  return typeof value === 'object' && value !== null && 'text' in value && 'rate' in value && 'lang' in value
}

/** The browser's synthesis and utterance constructor, or null where the page has none. */
export function browserSynthesis(): BrowserSpeech | null {
  const synth: unknown = Reflect.get(globalThis, 'speechSynthesis')
  const Ctor: unknown = Reflect.get(globalThis, 'SpeechSynthesisUtterance')
  if (!isWebSynthesis(synth) || typeof Ctor !== 'function') return null
  const make = (text: string): WebUtterance => {
    const made: unknown = Reflect.construct(Ctor, [text])
    if (!isWebUtterance(made)) throw new Error('speech utterance unavailable')
    return made
  }
  return { synth, makeUtterance: make }
}
