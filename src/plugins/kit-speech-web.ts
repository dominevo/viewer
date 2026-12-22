/**
 * kit-speech-web — text-to-speech through the browser's voice (host API 23, planning#1466). Recognition is not
 * offered in a browser: the kit answers `not-supported` there. The browser objects are injected, so the rules run
 * without a DOM.
 */
import type { AudioOwners } from '../live/audio-owners.js'
import {
  normalizeSpeechRate,
  speakWatchdogMs,
  outputAvailability,
  pickVoice,
  toSpeechVoice,
  type PackageVoice,
  type SpeakStatus,
  type SpeechOutputAvailability,
  type SpeechVoice,
} from './kit-speech-output-model.js'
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

export interface BrowserSpeech {
  readonly synth: WebSynthesis
  readonly makeUtterance: (text: string) => WebUtterance
}

export function createWebSpeechOutput(
  browser: BrowserSpeech | null,
  owners: Pick<AudioOwners, 'isBusy' | 'subscribe'>,
  clock: SpeechClock,
): WebSpeechOutput {
  const synth = browser?.synth ?? null
  let current: { readonly owner: SpeechOwner | undefined; settle(status: SpeakStatus): void } | null = null

  function stop(owner?: SpeechOwner): void {
    if (owner !== undefined && current?.owner !== owner) return
    current?.settle('stopped')
    synth?.cancel()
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
    speak(input, owner) {
      const text = input.text.trim()
      if (browser === null || text === '' || input.language.trim() === '') return Promise.resolve('error')
      if (owners.isBusy()) return Promise.resolve('busy')
      stop()
      const voices = browser.synth.getVoices()
      const wanted =
        input.voiceId === undefined
          ? pickVoice(voices.map(toPackageVoice), input.language)?.identifier
          : input.voiceId
      const voice = voices.find((v) => v.voiceURI === wanted) ?? null
      if (input.voiceId !== undefined && voice === null) return Promise.resolve('error')
      return new Promise<SpeakStatus>((resolve) => {
        let done = false
        let cancelWatchdog: () => void = () => undefined
        let unsubscribe: () => void = () => undefined
        const run = {
          owner,
          settle(status: SpeakStatus) {
            if (done) return
            done = true
            cancelWatchdog()
            unsubscribe()
            if (current === run) current = null
            resolve(status)
          },
        }
        current = run
        unsubscribe = owners.subscribe(() => {
          if (!owners.isBusy()) return
          // A new owner holds the audio: stop at once.
          run.settle('busy')
          browser.synth.cancel()
        })
        // A browser that never fires onend or onerror must not leave the call pending.
        cancelWatchdog = clock.after(() => {
          run.settle('error')
          browser.synth.cancel()
        }, speakWatchdogMs(text, input.rate))
        const utterance = browser.makeUtterance(text)
        utterance.lang = input.language
        utterance.rate = normalizeSpeechRate(input.rate)
        utterance.voice = voice
        utterance.onend = () => run.settle('done')
        utterance.onerror = (event) => run.settle(STOPPED_ERRORS.includes(event.error ?? '') ? 'stopped' : 'error')
        browser.synth.speak(utterance)
      })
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
