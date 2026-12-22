/**
 * kit-speech-engine — the one speech engine every kit hook shares (planning#1466). Text-to-speech and one-shot,
 * on-device recognition over the two packages, with every dependency injected (packages, speech-support, the audio
 * registry, the app's session function, the clock) so the rules run without native code.
 *
 * Rules that shape it:
 * - The engine never claims in the audio registry: it reads it. A claim held by a live view, a call or the walkie
 *   refuses a start (`busy`), and a claim that appears while speaking or listening stops the engine at once. The new
 *   owner has the audio session then, so that path never deactivates or resets it.
 * - On iOS the recognition package takes the session without mixing and never gives it back, so after a recognition
 *   (every path but the one a new owner interrupted) the engine deactivates it, notifying others, and puts the app's
 *   playback category back. A run that ended late never touches the session of a newer one.
 * - A start can be silent (a phone call sends no event, a failed `speak` calls nothing back): a timer ends every run.
 */
import { optionalModule } from '../device-cert/optional-module.js'
import type { SpeechSupport } from '../speech/speech-support.js'
import type { AudioOwners } from '../live/audio-owners.js'
import type {
  ExpoSpeechRecognitionErrorEvent,
  ExpoSpeechRecognitionOptions,
  ExpoSpeechRecognitionResultEvent,
} from 'expo-speech-recognition'
import {
  speakOptions,
  speakWatchdogMs,
  outputAvailability,
  toSpeechVoice,
  type PackageVoice,
  type SpeakStatus,
  type SpeechAvailability,
  type SpeechPlatform,
  type SpeechVoice,
} from './kit-speech-output-model.js'
import {
  heardFrom,
  inputAvailability,
  recognitionFailure,
  recognitionHints,
  type Heard,
  type InputAvailabilityFacts,
  type MicPermission,
  type RecognizeFailure,
  type SpeechInputAvailability,
  type SupportedLocales,
} from './kit-speech-input-model.js'

/** What the engine needs from the text-to-speech package (`expo-speech`). */
export interface SpeechPackageOptions {
  readonly language?: string
  readonly voice?: string
  readonly rate: number
  readonly onDone: () => void
  readonly onStopped: () => void
  readonly onError: (error: Error) => void
}
export interface SpeechPackage {
  speak(text: string, options: SpeechPackageOptions): void
  stop(): Promise<void>
  getAvailableVoicesAsync(): Promise<readonly PackageVoice[]>
  readonly maxSpeechInputLength?: number
}

/** What the engine needs from the recognition package (`expo-speech-recognition`). */
export interface RecognitionSubscription {
  remove(): void
}
export interface RecognitionPermission {
  readonly status: string
}
export interface RecognitionPackage {
  start(options: ExpoSpeechRecognitionOptions): void
  abort(): void
  getPermissionsAsync(): Promise<RecognitionPermission>
  requestPermissionsAsync(): Promise<RecognitionPermission>
  getSupportedLocales(options: { androidRecognitionServicePackage?: string }): Promise<SupportedLocales>
  supportsOnDeviceRecognition(): boolean
  setAudioSessionActiveIOS(value: boolean, options?: { notifyOthersOnDeactivation: boolean }): void
  addListener(event: 'result', listener: (event: ExpoSpeechRecognitionResultEvent) => void): RecognitionSubscription
  addListener(event: 'error', listener: (event: ExpoSpeechRecognitionErrorEvent) => void): RecognitionSubscription
  addListener(event: 'end', listener: (event: null) => void): RecognitionSubscription
}

/** A timer that can be cancelled; the engine never touches the global clock. */
export interface SpeechClock {
  /** Runs `run` after `ms`; the returned function cancels it. */
  after(run: () => void, ms: number): () => void
}

export interface SpeechEngineDeps {
  readonly platform: SpeechPlatform
  /** Android API level; ignored on iOS. */
  readonly apiLevel: number
  /** `null` while the binary lacks the package; asked on every use, so an engine built early still finds it. */
  readonly speechPackage: () => SpeechPackage | null
  readonly recognitionPackage: () => RecognitionPackage | null
  readonly support: SpeechSupport
  readonly owners: Pick<AudioOwners, 'isBusy' | 'subscribe'>
  /** The app's playback session (src/live/audio-session.ts). iOS only: on Android it forces the speakerphone. */
  readonly configureForPlayback: () => Promise<void>
  readonly clock: SpeechClock
  readonly warn: (message: string, detail?: unknown) => void
}

export interface SpeakInput {
  readonly text: string
  readonly language: string
  readonly voiceId?: string
  readonly rate?: number
}

export interface RecognizeInput {
  readonly language: string
  readonly maxAlternatives?: number
  readonly timeoutMs?: number
  readonly hints?: readonly string[]
}

export type RecognizeResult = Heard | RecognizeFailure

export interface SpeechEngine {
  outputAvailability(language: string): Promise<SpeechAvailability>
  voices(language: string): Promise<readonly SpeechVoice[]>
  speak(input: SpeakInput): Promise<SpeakStatus>
  stop(): void
  inputAvailability(language: string): Promise<SpeechInputAvailability>
  recognizeOnce(input: RecognizeInput): Promise<RecognizeResult>
  cancel(): void
  /** Stops speech and recognition: the frame left or the app went away. */
  stopAll(): void
}

/** An empty voice list is read once more after this wait: the engine may still be starting. */
export const VOICE_RETRY_MS = 600
export const MAX_SPEAK_CHARS = 4000
export const DEFAULT_RECOGNIZE_MS = 10_000
export const MAX_RECOGNIZE_MS = 60_000
export const DEFAULT_ALTERNATIVES = 3
export const MAX_ALTERNATIVES = 5

const NOT_SUPPORTED: RecognizeFailure = { status: 'not-supported' }

function permissionOf(status: string): MicPermission {
  if (status === 'granted') return 'granted'
  return status === 'denied' ? 'denied' : 'undetermined'
}

function clamp(value: number | undefined, fallback: number, min: number, max: number): number {
  if (value === undefined || !Number.isFinite(value)) return fallback
  return Math.min(max, Math.max(min, Math.round(value)))
}

function primaryLanguage(tag: string): string {
  return (tag.split(/[-_]/)[0] ?? '').toLowerCase()
}

/** One output run: settles once, whatever the callbacks, the watchdog and the registry do afterwards. */
interface SpeakRun {
  settle(status: SpeakStatus): void
}

/** One recognition run; `settle` restores the session unless `interrupted` (a new owner holds it). */
interface RecognizeRun {
  settle(result: RecognizeResult, restoreSession: boolean): void
  abortNow(): void
}

export function createSpeechEngine(deps: SpeechEngineDeps): SpeechEngine {
  let speaking: SpeakRun | null = null
  let recognizing: RecognizeRun | null = null
  /** Counts `speak` calls: an older call that finds a newer number gives up with `stopped`. */
  let speakGeneration = 0

  const sleep = (ms: number): Promise<void> => new Promise((resolve) => deps.clock.after(resolve, ms))

  const isIdle = (): boolean => speaking === null && recognizing === null

  /** The voices, read once more after a short wait when the first read is empty. */
  async function readVoices(pkg: SpeechPackage): Promise<{ voices: readonly PackageVoice[]; retried: boolean }> {
    const first = await pkg.getAvailableVoicesAsync()
    if (first.length > 0) return { voices: first, retried: false }
    await sleep(VOICE_RETRY_MS)
    return { voices: await pkg.getAvailableVoicesAsync(), retried: true }
  }

  async function outputState(language: string): Promise<SpeechAvailability> {
    const pkg = deps.speechPackage()
    if (pkg === null) return 'not-supported'
    try {
      if (deps.platform === 'android') {
        const status = await deps.support.textToSpeechLanguageStatus(language)
        if (status === 'available') return 'available'
        if (status === 'missing-data') return 'language-missing'
        if (status === 'not-supported') return 'not-supported'
      }
      const { voices, retried } = await readVoices(pkg)
      const state = outputAvailability(voices, language, retried)
      return state === 'voices-unknown' ? 'not-supported' : state
    } catch (error) {
      deps.warn('[speech] output availability failed', error)
      return 'not-supported'
    }
  }

  async function voicesFor(language: string): Promise<readonly SpeechVoice[]> {
    const pkg = deps.speechPackage()
    if (pkg === null) return []
    try {
      const { voices } = await readVoices(pkg)
      const wanted = primaryLanguage(language)
      return voices.filter((v) => primaryLanguage(v.language) === wanted).map(toSpeechVoice)
    } catch (error) {
      deps.warn('[speech] voices failed', error)
      return []
    }
  }

  function stopPackageSpeech(pkg: SpeechPackage): Promise<void> {
    return pkg.stop().catch((error: unknown) => deps.warn('[speech] stop failed', error))
  }

  async function speak(input: SpeakInput): Promise<SpeakStatus> {
    const pkg = deps.speechPackage()
    if (pkg === null) return 'error'
    const text = input.text.trim()
    const limit = Math.min(MAX_SPEAK_CHARS, pkg.maxSpeechInputLength ?? MAX_SPEAK_CHARS)
    if (text === '' || text.length > limit || input.language.trim() === '') return 'error'
    if (recognizing !== null || deps.owners.isBusy()) return 'busy'

    const generation = ++speakGeneration
    // A second speak stops the first, which resolves `stopped` exactly once.
    speaking?.settle('stopped')
    await stopPackageSpeech(pkg)
    if (generation !== speakGeneration) return 'stopped'

    let voices: readonly PackageVoice[]
    try {
      voices = (await readVoices(pkg)).voices
    } catch (error) {
      deps.warn('[speech] voices failed before speak', error)
      return 'error'
    }
    if (generation !== speakGeneration) return 'stopped'
    if (input.voiceId !== undefined && !voices.some((v) => v.identifier === input.voiceId)) return 'error'

    if (deps.platform === 'ios') {
      // Audible with the silent switch on; Android must not run this (it forces the speakerphone).
      try {
        await deps.configureForPlayback()
      } catch (error) {
        deps.warn('[speech] playback session failed', error)
      }
      if (generation !== speakGeneration) return 'stopped'
    }
    // The registry may have changed while the awaits above ran.
    if (recognizing !== null || deps.owners.isBusy()) return 'busy'

    const options = speakOptions(deps.platform, input.language, input.rate, voices)
    return new Promise<SpeakStatus>((resolve) => {
      let done = false
      let cancelWatchdog: () => void = () => undefined
      let unsubscribe: () => void = () => undefined
      const run: SpeakRun = {
        settle(status) {
          if (done) return
          done = true
          cancelWatchdog()
          unsubscribe()
          if (speaking === run) speaking = null
          resolve(status)
        },
      }
      speaking = run
      unsubscribe = deps.owners.subscribe(() => {
        if (!deps.owners.isBusy()) return
        // A new owner holds the audio: stop at once and leave the session to it.
        run.settle('busy')
        void stopPackageSpeech(pkg)
      })
      cancelWatchdog = deps.clock.after(() => {
        deps.warn('[speech] speak gave no callback; ending it')
        run.settle('error')
        void stopPackageSpeech(pkg)
      }, speakWatchdogMs(text, options.rate))
      try {
        pkg.speak(text, {
          ...options,
          ...(input.voiceId === undefined ? {} : { voice: input.voiceId }),
          onDone: () => run.settle('done'),
          onStopped: () => run.settle('stopped'),
          onError: () => run.settle('error'),
        })
      } catch (error) {
        deps.warn('[speech] speak threw', error)
        run.settle('error')
      }
    })
  }

  function stop(): void {
    speakGeneration++
    speaking?.settle('stopped')
    const pkg = deps.speechPackage()
    if (pkg !== null) void stopPackageSpeech(pkg)
  }

  /** The inputs of the pure availability rule, read from the packages; the permission is only read. */
  async function inputFacts(
    pkg: RecognitionPackage,
    language: string,
    permission: MicPermission,
  ): Promise<InputAvailabilityFacts> {
    if (deps.platform === 'ios') {
      const onDevice = await deps.support.onDeviceRecognitionSupported(language)
      const supported: SupportedLocales = onDevice
        ? { locales: [language], installedLocales: [language] }
        : { locales: [], installedLocales: [] }
      return { platform: 'ios', apiLevel: 0, permission, supported, tag: language }
    }
    const apiLevel = deps.apiLevel
    const onDevice = pkg.supportsOnDeviceRecognition()
    const supported: SupportedLocales = onDevice
      ? await pkg.getSupportedLocales({})
      : { locales: [], installedLocales: [] }
    return { platform: 'android', apiLevel, permission, supported, tag: language }
  }

  async function readInputAvailability(language: string): Promise<SpeechInputAvailability> {
    const pkg = deps.recognitionPackage()
    if (pkg === null) return 'not-supported'
    try {
      const permission = permissionOf((await pkg.getPermissionsAsync()).status)
      return inputAvailability(await inputFacts(pkg, language, permission))
    } catch (error) {
      deps.warn('[speech] input availability failed', error)
      return 'not-supported'
    }
  }

  /** Back to the app's normal audio: deactivate for others, then the playback category. Skipped for a newer run. */
  async function restoreSession(pkg: RecognitionPackage): Promise<void> {
    if (deps.platform !== 'ios' || !isIdle()) return
    try {
      pkg.setAudioSessionActiveIOS(false, { notifyOthersOnDeactivation: true })
      if (!isIdle()) return
      await deps.configureForPlayback()
    } catch (error) {
      deps.warn('[speech] session restore failed', error)
    }
  }

  async function recognizeOnce(input: RecognizeInput): Promise<RecognizeResult> {
    const pkg = deps.recognitionPackage()
    if (pkg === null) return NOT_SUPPORTED
    if (recognizing !== null) return { status: 'busy' }
    // Our own speech goes first; `busy` stays for what the app plays or captures.
    stop()
    if (deps.owners.isBusy()) return { status: 'busy' }

    let cancelledEarly = false
    const earlyRun: RecognizeRun = {
      settle: () => {
        cancelledEarly = true
      },
      abortNow: () => {
        cancelledEarly = true
      },
    }
    recognizing = earlyRun
    const leaveEarly = (result: RecognizeResult): RecognizeResult => {
      if (recognizing === earlyRun) recognizing = null
      return result
    }
    try {
      // Not-supported and missing models are answered before any permission dialog.
      const permissionNow = permissionOf((await pkg.getPermissionsAsync()).status)
      const facts = await inputFacts(pkg, input.language, 'granted')
      const base = inputAvailability(facts)
      if (base !== 'available') return leaveEarly({ status: base })
      let permission = permissionNow
      if (permission !== 'granted') {
        permission = permissionOf((await pkg.requestPermissionsAsync()).status)
      }
      if (permission !== 'granted') return leaveEarly({ status: 'permission-denied' })
    } catch (error) {
      deps.warn('[speech] recognition setup failed', error)
      return leaveEarly({ status: 'error' })
    }
    if (cancelledEarly) return leaveEarly({ status: 'cancelled' })
    if (deps.owners.isBusy()) return leaveEarly({ status: 'busy' })
    if (recognizing !== earlyRun) return leaveEarly({ status: 'error' })

    return new Promise<RecognizeResult>((resolve) => {
      let done = false
      let last: ExpoSpeechRecognitionResultEvent['results'] = []
      const subscriptions: RecognitionSubscription[] = []
      let cancelTimer: () => void = () => undefined
      let unsubscribe: () => void = () => undefined
      const run: RecognizeRun = {
        settle(result, restore) {
          if (done) return
          done = true
          cancelTimer()
          unsubscribe()
          for (const subscription of subscriptions) subscription.remove()
          if (recognizing === run) recognizing = null
          if (restore) void restoreSession(pkg).then(() => resolve(result))
          else resolve(result)
        },
        abortNow() {
          try {
            pkg.abort()
          } catch (error) {
            deps.warn('[speech] abort failed', error)
          }
        },
      }
      recognizing = run
      const heard = (): RecognizeResult => heardFrom(last)
      subscriptions.push(
        pkg.addListener('result', (event) => {
          if (done) return
          last = event.results
          if (event.isFinal) run.settle(heard(), true)
        }),
        pkg.addListener('error', (event) => {
          if (done) return
          run.settle(
            recognitionFailure({
              platform: deps.platform,
              error: event.error,
              ...(event.code === undefined ? {} : { code: event.code }),
              microphone: 'granted',
            }),
            true,
          )
        }),
        pkg.addListener('end', () => {
          if (!done) run.settle(heard(), true)
        }),
      )
      unsubscribe = deps.owners.subscribe(() => {
        if (!deps.owners.isBusy()) return
        // A new owner holds the audio and its session: no restore.
        run.abortNow()
        run.settle({ status: 'busy' }, false)
      })
      const timeoutMs = clamp(input.timeoutMs, DEFAULT_RECOGNIZE_MS, 1000, MAX_RECOGNIZE_MS)
      cancelTimer = deps.clock.after(() => {
        // Also the only end of a run a phone call left without any event; the last interim result is kept.
        run.abortNow()
        run.settle(heard(), true)
      }, timeoutMs)
      const hints = recognitionHints(input.hints)
      try {
        pkg.start({
          lang: input.language,
          interimResults: true,
          maxAlternatives: clamp(input.maxAlternatives, DEFAULT_ALTERNATIVES, 1, MAX_ALTERNATIVES),
          requiresOnDeviceRecognition: true,
          ...(hints.length > 0 && deps.platform === 'ios' ? { contextualStrings: [...hints] } : {}),
        })
      } catch (error) {
        deps.warn('[speech] start threw', error)
        run.settle({ status: 'error' }, true)
      }
    })
  }

  function cancel(): void {
    const run = recognizing
    if (run === null) return
    run.abortNow()
    run.settle({ status: 'cancelled' }, true)
  }

  return {
    outputAvailability: outputState,
    voices: voicesFor,
    speak,
    stop,
    inputAvailability: readInputAvailability,
    recognizeOnce,
    cancel,
    stopAll() {
      stop()
      cancel()
    },
  }
}

/* eslint-disable @typescript-eslint/no-require-imports -- native-backed and may be absent from the binary */
/** The text-to-speech package, or null on a binary built without it (the import throws there). */
export const loadSpeechPackage = (): SpeechPackage | null =>
  optionalModule(() => {
    const module: typeof import('expo-speech') = require('expo-speech')
    return module
  })

/** The recognition package, or null on a binary built without it. */
export const loadRecognitionPackage = (): RecognitionPackage | null =>
  optionalModule(() => {
    const module: typeof import('expo-speech-recognition') = require('expo-speech-recognition')
    return module.ExpoSpeechRecognitionModule
  })
/* eslint-enable @typescript-eslint/no-require-imports */
