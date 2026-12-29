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
import type { AudioOwners } from '../audio/audio-owners.js'
import type {
  ExpoSpeechRecognitionErrorEvent,
  ExpoSpeechRecognitionOptions,
  ExpoSpeechRecognitionResultEvent,
} from 'expo-speech-recognition'
import {
  chooseVoice,
  normalizeSpeechRate,
  speakOptions,
  speakWatchdogMs,
  outputAvailability,
  toSpeechVoice,
  type PackageVoice,
  type SpeakStatus,
  type SpeechOutputAvailability,
  type SpeechPlatform,
  type SpeechVoice,
  type VoiceChoice,
} from './kit-speech-output-model.js'
import type { RecognitionProbeFacts, RecognizeEndReason, SpeakEndReason, SpeechLog } from './kit-speech-log.js'
import {
  heardFrom,
  inputReadiness,
  isReadinessError,
  recognitionFailure,
  recognitionHints,
  type Heard,
  type RecognizeFailure,
  type SpeechInputReadiness,
  type SupportedLocales,
} from './kit-speech-input-model.js'
import { permissionOf, probeLogFacts, probeRuleFacts, readRecognitionProbe } from './kit-speech-recognition-probe.js'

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
  /** The three below are read for the log only: the availability rule never depends on them. */
  getMicrophonePermissionsAsync?(): Promise<RecognitionPermission>
  getSpeechRecognizerPermissionsAsync?(): Promise<RecognitionPermission>
  isRecognitionAvailable?(): boolean
  setAudioSessionActiveIOS(value: boolean, options?: { notifyOthersOnDeactivation: boolean }): void
  addListener(event: 'result', listener: (event: ExpoSpeechRecognitionResultEvent) => void): RecognitionSubscription
  addListener(event: 'error', listener: (event: ExpoSpeechRecognitionErrorEvent) => void): RecognitionSubscription
  addListener(event: 'end', listener: (event: null) => void): RecognitionSubscription
}

/** Whoever started a speech or recognition (a hook instance); `stop` and `cancel` with an owner touch only its own. */
export type SpeechOwner = object

/** A timer that can be cancelled; the engine never touches the global clock. */
export interface SpeechClock {
  /** Runs `run` after `ms`; the returned function cancels it. */
  after(run: () => void, ms: number): () => void
  /** Milliseconds on a clock that only durations are read from. */
  now(): number
}

export interface SpeechEngineDeps {
  readonly platform: SpeechPlatform
  /** Android API level; ignored on iOS. */
  readonly apiLevel: number
  /** `null` while the binary lacks the package; asked on every use, so an engine built early still finds it. */
  readonly speechPackage: () => SpeechPackage | null
  readonly recognitionPackage: () => RecognitionPackage | null
  readonly support: SpeechSupport
  readonly owners: Pick<AudioOwners, 'isBusy' | 'held' | 'subscribe'>
  /**
   * Whether the walkie holds the audio right now, read from its native phase: the walkie configures its session
   * before its phase event (and so its registry claim) reaches JS. Never throws and never waits; false when it cannot say.
   */
  readonly walkieHoldsAudio: () => boolean
  /** The app's playback session (src/audio/audio-session.ts). iOS only: on Android it forces the speakerphone. */
  readonly configureForPlayback: () => Promise<void>
  readonly clock: SpeechClock
  readonly warn: (message: string, detail?: unknown) => void
  /** One line per `speak` and per `recognizeOnce`, the voices and the input availability when they change (`kit-speech-log.ts`). */
  readonly speechLog: SpeechLog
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

/** Who ended a recognition from outside: the app, the frame leaving the screen, or the hook unmounting. */
export type RecognizeCancelReason = 'cancel-called' | 'frame-left' | 'unmounted'

export interface SpeechEngine {
  outputAvailability(language: string): Promise<SpeechOutputAvailability>
  voices(language: string): Promise<readonly SpeechVoice[]>
  speak(input: SpeakInput, owner?: SpeechOwner): Promise<SpeakStatus>
  /** With an owner, only speech that owner started is stopped; without one, any. */
  stop(owner?: SpeechOwner): void
  /** Reads the phone every time; `appId` only names the asking app in the log. */
  inputAvailability(language: string, appId?: string | null): Promise<SpeechInputReadiness>
  recognizeOnce(input: RecognizeInput, owner?: SpeechOwner, appId?: string | null): Promise<RecognizeResult>
  /** With an owner, only a recognition that owner started is cancelled; without one, any. */
  cancel(owner?: SpeechOwner, why?: RecognizeCancelReason): void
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
/**
 * Package events are global, and an aborted or finished run still gets its `end` (and, after an abort, an
 * `aborted` error) a moment later. A new run waits for that `end`, at most this long, before it starts.
 */
export const END_DRAIN_MS = 1500

const NOT_SUPPORTED: SpeechInputReadiness = { status: 'not-supported' }

function clamp(value: number | undefined, fallback: number, min: number, max: number): number {
  if (value === undefined || !Number.isFinite(value)) return fallback
  return Math.min(max, Math.max(min, Math.round(value)))
}

function primaryLanguage(tag: string): string {
  return (tag.split(/[-_]/)[0] ?? '').toLowerCase()
}

/** One output run: settles once, whatever the callbacks, the watchdog and the registry do afterwards. */
interface SpeakRun {
  settle(status: SpeakStatus, reason: SpeakEndReason): void
}

/** How one `speak` ended, with what the log line needs. */
interface SpeakOutcome {
  readonly status: SpeakStatus
  readonly reason: SpeakEndReason
  /** `null` when it ended before the voices were read. */
  readonly choice: VoiceChoice | null
  readonly heldBy?: string
}

/** What the recognition package said when it reported an error, word for word. */
interface PackageError {
  readonly word: string
  readonly code: number | null
  readonly detail: string | null
}

/** How one run ended. */
interface RecognizeEnd {
  readonly result: RecognizeResult
  readonly end: RecognizeEndReason
  readonly error?: PackageError
  readonly heldBy?: string
}

/** How one `recognizeOnce` ended, with what the log line needs. */
interface RecognizeOutcome extends RecognizeEnd {
  /** `null` when it ended before the phone was asked. */
  readonly probe: RecognitionProbeFacts | null
  /** The locale handed to the system; `null` when the system was never asked to start. */
  readonly locale: string | null
}

/** One recognition run; `settle` restores the session unless `interrupted` (a new owner holds it). */
interface RecognizeRun {
  readonly owner: SpeechOwner | undefined
  settle(end: RecognizeEnd, restoreSession: boolean): void
  abortNow(): void
}

export function createSpeechEngine(deps: SpeechEngineDeps): SpeechEngine {
  let speaking: SpeakRun | null = null
  let recognizing: RecognizeRun | null = null
  /** Counts `speak` calls: an older call that finds a newer number gives up with `stopped`. */
  let speakGeneration = 0
  let speakOwner: SpeechOwner | undefined
  /** What moved `speakGeneration` last: a call that finds a newer number names it as its reason. */
  let generationMovedBy: 'replaced' | 'stop-called' = 'replaced'
  /** Runs that settled before the package said `end`: that event is still on its way. */
  const draining = new Set<Promise<void>>()
  /** iOS: the last run ended on an error about the phone's readiness, so the next start builds a new recognizer. */
  let rebuildRecognizer = false

  const sleep = (ms: number): Promise<void> => new Promise((resolve) => deps.clock.after(resolve, ms))

  /** The registry, or a walkie that already took the session and whose claim has not reached JS yet. */
  const audioHeld = (): boolean => deps.owners.isBusy() || deps.walkieHoldsAudio()

  /** Who holds the audio, for the log: the claimed kinds, or the walkie whose claim has not reached JS yet. */
  const heldBy = (): string => {
    const kinds = deps.owners.held()
    return kinds.length > 0 ? kinds.join(',') : deps.walkieHoldsAudio() ? 'walkie-unclaimed' : 'nobody'
  }

  const isIdle = (): boolean => speaking === null && recognizing === null

  /** The voices, read once more after a short wait when the first read is empty. */
  async function readVoices(pkg: SpeechPackage): Promise<{ voices: readonly PackageVoice[]; retried: boolean }> {
    const first = await pkg.getAvailableVoicesAsync()
    if (first.length > 0) return { voices: first, retried: false }
    await sleep(VOICE_RETRY_MS)
    return { voices: await pkg.getAvailableVoicesAsync(), retried: true }
  }

  async function outputState(language: string): Promise<SpeechOutputAvailability> {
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
      deps.speechLog.voices(language, voices)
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

  async function speak(input: SpeakInput, owner?: SpeechOwner): Promise<SpeakStatus> {
    const startedAt = deps.clock.now()
    const outcome = await runSpeak(input, owner)
    deps.speechLog.speak({
      status: outcome.status,
      reason: outcome.reason,
      language: input.language,
      voiceId: input.voiceId,
      choice: outcome.choice,
      rate: normalizeSpeechRate(input.rate),
      textLength: input.text.trim().length,
      durationMs: deps.clock.now() - startedAt,
      ...(outcome.heldBy === undefined ? {} : { heldBy: outcome.heldBy }),
    })
    return outcome.status
  }

  /** Why a start is refused right now, or null. */
  function busyOutcome(choice: VoiceChoice | null): SpeakOutcome | null {
    if (recognizing !== null) return { status: 'busy', reason: 'recognizing', choice }
    if (audioHeld()) return { status: 'busy', reason: 'audio-held', choice, heldBy: heldBy() }
    return null
  }

  async function runSpeak(input: SpeakInput, owner?: SpeechOwner): Promise<SpeakOutcome> {
    const refused = (reason: SpeakEndReason, choice: VoiceChoice | null = null): SpeakOutcome => ({ status: 'error', reason, choice })
    const replaced = (choice: VoiceChoice | null = null): SpeakOutcome => ({ status: 'stopped', reason: generationMovedBy, choice })
    const pkg = deps.speechPackage()
    if (pkg === null) return refused('no-engine')
    const text = input.text.trim()
    const limit = Math.min(MAX_SPEAK_CHARS, pkg.maxSpeechInputLength ?? MAX_SPEAK_CHARS)
    if (text === '') return refused('empty-text')
    if (text.length > limit) return refused('text-too-long')
    if (input.language.trim() === '') return refused('no-language')
    const busyAtStart = busyOutcome(null)
    if (busyAtStart !== null) return busyAtStart

    const generation = ++speakGeneration
    generationMovedBy = 'replaced'
    speakOwner = owner
    // A second speak stops the first, which resolves `stopped` exactly once.
    speaking?.settle('stopped', 'replaced')
    await stopPackageSpeech(pkg)
    if (generation !== speakGeneration) return replaced()

    let voices: readonly PackageVoice[]
    try {
      voices = (await readVoices(pkg)).voices
    } catch (error) {
      deps.warn('[speech] voices failed before speak', error)
      return refused('voices-failed')
    }
    deps.speechLog.voices(input.language, voices)
    const choice = chooseVoice(voices, input.language, input.voiceId)
    if (generation !== speakGeneration) return replaced(choice)
    if (input.voiceId !== undefined && choice.voice === null) return refused('unknown-voice', choice)

    if (deps.platform === 'ios') {
      // Audible with the silent switch on; Android must not run this (it forces the speakerphone).
      try {
        await deps.configureForPlayback()
      } catch (error) {
        deps.warn('[speech] playback session failed', error)
      }
      if (generation !== speakGeneration) return replaced(choice)
    }
    // The registry may have changed while the awaits above ran.
    const busyNow = busyOutcome(choice)
    if (busyNow !== null) return busyNow

    const options = speakOptions(deps.platform, input.language, input.rate, voices)
    return new Promise<SpeakOutcome>((resolve) => {
      let done = false
      let cancelWatchdog: () => void = () => undefined
      let unsubscribe: () => void = () => undefined
      const end = (status: SpeakStatus, reason: SpeakEndReason, held?: string): void => {
        if (done) return
        done = true
        cancelWatchdog()
        unsubscribe()
        if (speaking === run) speaking = null
        resolve({ status, reason, choice, ...(held === undefined ? {} : { heldBy: held }) })
      }
      const run: SpeakRun = { settle: (status, reason) => end(status, reason) }
      speaking = run
      unsubscribe = deps.owners.subscribe(() => {
        if (!deps.owners.isBusy()) return
        // A new owner holds the audio: stop at once and leave the session to it.
        end('busy', 'audio-taken', heldBy())
        void stopPackageSpeech(pkg)
      })
      cancelWatchdog = deps.clock.after(() => {
        deps.warn('[speech] speak gave no callback; ending it')
        end('error', 'watchdog')
        void stopPackageSpeech(pkg)
      }, speakWatchdogMs(text, options.rate))
      try {
        pkg.speak(text, {
          ...options,
          ...(input.voiceId === undefined ? {} : { voice: input.voiceId }),
          onDone: () => end('done', 'finished'),
          onStopped: () => end('stopped', 'system-stopped'),
          onError: () => end('error', 'system-error'),
        })
      } catch (error) {
        deps.warn('[speech] speak threw', error)
        end('error', 'speak-threw')
      }
    })
  }

  function stop(owner?: SpeechOwner): void {
    if (owner !== undefined && speakOwner !== owner) return
    speakGeneration++
    generationMovedBy = 'stop-called'
    speaking?.settle('stopped', 'stop-called')
    const pkg = deps.speechPackage()
    if (pkg !== null) void stopPackageSpeech(pkg)
  }

  /** The answer is read from the phone on every call: nothing is remembered between two questions. */
  async function readInputAvailability(language: string, appId: string | null = null): Promise<SpeechInputReadiness> {
    const answer = (readiness: SpeechInputReadiness, probe: RecognitionProbeFacts | null): SpeechInputReadiness => {
      deps.speechLog.inputAvailability({ status: readiness.status, reason: readiness.reason, language, probe, appId })
      return readiness
    }
    const pkg = deps.recognitionPackage()
    if (pkg === null) return answer(NOT_SUPPORTED, null)
    try {
      const probe = await readRecognitionProbe(deps, pkg, language)
      const readiness = inputReadiness(probeRuleFacts(deps, probe, language, probe.permission))
      return answer(readiness, probeLogFacts(deps.platform, probe, language))
    } catch (error) {
      deps.warn('[speech] input availability failed', error)
      return answer(NOT_SUPPORTED, null)
    }
  }

  /** Nothing of ours runs and nobody holds the audio: the session is ours to put back. */
  const canRestore = (): boolean => isIdle() && !audioHeld()

  /**
   * Back to the app's normal audio: deactivate for others, then the playback category. Skipped for a newer run and
   * for a new owner of the audio, checked again after the deactivation (it yields to the package's own queue).
   * A failed deactivation is logged and the category is still put back.
   */
  async function restoreSession(pkg: RecognitionPackage): Promise<void> {
    if (deps.platform !== 'ios' || !canRestore()) return
    try {
      pkg.setAudioSessionActiveIOS(false, { notifyOthersOnDeactivation: true })
    } catch (error) {
      deps.warn('[speech] session deactivation failed', error)
    }
    if (!canRestore()) return
    try {
      await deps.configureForPlayback()
    } catch (error) {
      deps.warn('[speech] session restore failed', error)
    }
  }

  /** Keeps a settled run's `end` from reaching the next run: the next start waits for it (bounded). */
  function drainEnd(pkg: RecognitionPackage): void {
    let finish: () => void = () => undefined
    const pending = new Promise<void>((resolve) => {
      finish = resolve
    })
    draining.add(pending)
    let finished = false
    let cancelTimer: () => void = () => undefined
    const subscription = pkg.addListener('end', () => release())
    function release(): void {
      if (finished) return
      finished = true
      subscription.remove()
      cancelTimer()
      draining.delete(pending)
      finish()
    }
    cancelTimer = deps.clock.after(() => {
      deps.warn('[speech] the end of a finished recognition never came')
      release()
    }, END_DRAIN_MS)
  }

  /**
   * The locale handed to the package. iOS keeps the recognizer of the last start and builds a new one only when the
   * locale it is asked for differs from the kept one's identifier (`ios/ExpoSpeechRecognitionModule.swift:207-226`),
   * and it accepts a tag written with an underscore, resolving it to the dashed locale (458-472). So after a run that
   * ended on a readiness error the same language is asked with an underscore: the comparison fails and the package
   * builds a recognizer anew. Whether a kept recognizer would have gone on reporting the old state is not known; this
   * takes the question away, so a retry after the person changed a setting never meets an older recognizer.
   *
   * The rebuild itself is unproven off a device: that the underscore spelling fails the comparison and still resolves
   * to the same locale is read from the package source, and the specs prove only which string is sent.
   */
  function startLocale(language: string): string {
    if (deps.platform !== 'ios' || !rebuildRecognizer) return language
    rebuildRecognizer = false
    return language.replace(/-/g, '_')
  }

  async function recognizeOnce(input: RecognizeInput, owner?: SpeechOwner, appId: string | null = null): Promise<RecognizeResult> {
    const startedAt = deps.clock.now()
    const outcome = await runRecognize(input, owner)
    // Only the status and the reason leave the result: what was heard never reaches the log.
    deps.speechLog.recognize({
      status: outcome.result.status,
      reason: 'reason' in outcome.result ? outcome.result.reason : undefined,
      end: outcome.end,
      error: outcome.error?.word ?? null,
      code: outcome.error?.code ?? null,
      detail: outcome.error?.detail ?? null,
      language: input.language,
      locale: outcome.locale,
      probe: outcome.probe,
      durationMs: deps.clock.now() - startedAt,
      appId,
      ...(outcome.heldBy === undefined ? {} : { heldBy: outcome.heldBy }),
    })
    return outcome.result
  }

  async function runRecognize(input: RecognizeInput, owner?: SpeechOwner): Promise<RecognizeOutcome> {
    const unasked = (result: RecognizeResult, end: RecognizeEndReason, held?: string): RecognizeOutcome => ({
      result,
      end,
      probe: null,
      locale: null,
      ...(held === undefined ? {} : { heldBy: held }),
    })
    const pkg = deps.recognitionPackage()
    if (pkg === null) return unasked(NOT_SUPPORTED, 'no-engine')
    if (recognizing !== null) return unasked({ status: 'busy' }, 'recognizing')
    // Our own speech goes first; `busy` stays for what the app plays or captures.
    stop()
    if (audioHeld()) return unasked({ status: 'busy' }, 'audio-held', heldBy())

    /** Set when the run is cancelled while it still prepares: who cancelled it. */
    const early: { end: RecognizeEndReason | null } = { end: null }
    const earlyRun: RecognizeRun = {
      owner,
      settle: (end) => {
        early.end = end.end
      },
      abortNow: () => undefined,
    }
    recognizing = earlyRun
    let asked: RecognitionProbeFacts | null = null
    const leaveEarly = (result: RecognizeResult, end: RecognizeEndReason, held?: string): RecognizeOutcome => {
      if (recognizing === earlyRun) recognizing = null
      return { ...unasked(result, end, held), probe: asked }
    }
    try {
      // Not-supported, not-ready and missing models are answered before any permission dialog.
      const probe = await readRecognitionProbe(deps, pkg, input.language)
      asked = probeLogFacts(deps.platform, probe, input.language)
      const base = inputReadiness(probeRuleFacts(deps, probe, input.language, 'granted'))
      if (base.status !== 'available') return leaveEarly(base, 'not-available')
      let permission = probe.permission
      if (permission !== 'granted') {
        permission = permissionOf((await pkg.requestPermissionsAsync()).status)
        // The log's `permission` is the answer to the question just asked; its two parts were read before it.
        asked = probeLogFacts(deps.platform, probe, input.language, permission)
      }
      if (permission !== 'granted') return leaveEarly({ status: 'permission-denied' }, 'permission-refused')
    } catch (error) {
      deps.warn('[speech] recognition setup failed', error)
      return leaveEarly({ status: 'error' }, 'setup-failed')
    }
    // The previous run's `end` goes first, so it cannot settle this one.
    if (draining.size > 0) await Promise.all([...draining])
    if (early.end !== null) return leaveEarly({ status: 'cancelled' }, early.end)
    if (audioHeld()) return leaveEarly({ status: 'busy' }, 'audio-held', heldBy())
    if (recognizing !== earlyRun) return leaveEarly({ status: 'error' }, 'setup-failed')

    const probe = asked
    const locale = startLocale(input.language)
    return new Promise<RecognizeOutcome>((resolve) => {
      let done = false
      let sawEnd = false
      let last: ExpoSpeechRecognitionResultEvent['results'] = []
      const subscriptions: RecognitionSubscription[] = []
      let cancelTimer: () => void = () => undefined
      let unsubscribe: () => void = () => undefined
      const run: RecognizeRun = {
        owner,
        settle(end, restore) {
          if (done) return
          done = true
          if (!sawEnd) drainEnd(pkg)
          cancelTimer()
          unsubscribe()
          for (const subscription of subscriptions) subscription.remove()
          if (recognizing === run) recognizing = null
          const outcome: RecognizeOutcome = { ...end, probe, locale }
          if (restore) void restoreSession(pkg).then(() => resolve(outcome))
          else resolve(outcome)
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
          if (event.isFinal) run.settle({ result: heard(), end: 'final-result' }, true)
        }),
        pkg.addListener('error', (event) => {
          // Only our own abort says `aborted`, and every run it can matter to has settled already.
          if (done || event.error === 'aborted') return
          if (deps.platform === 'ios' && isReadinessError(event.error)) rebuildRecognizer = true
          run.settle(
            {
              result: recognitionFailure({
                platform: deps.platform,
                error: event.error,
                ...(event.code === undefined ? {} : { code: event.code }),
                microphone: 'granted',
              }),
              end: 'engine-error',
              error: { word: event.error, code: event.code ?? null, detail: typeof event.message === 'string' ? event.message : null },
            },
            true,
          )
        }),
        pkg.addListener('end', () => {
          sawEnd = true
          if (!done) run.settle({ result: heard(), end: 'engine-end' }, true)
        }),
      )
      unsubscribe = deps.owners.subscribe(() => {
        if (!deps.owners.isBusy()) return
        // A new owner holds the audio and its session: no restore.
        run.abortNow()
        run.settle({ result: { status: 'busy' }, end: 'audio-taken', heldBy: heldBy() }, false)
      })
      const timeoutMs = clamp(input.timeoutMs, DEFAULT_RECOGNIZE_MS, 1000, MAX_RECOGNIZE_MS)
      cancelTimer = deps.clock.after(() => {
        // Also the only end of a run a phone call left without any event; the last interim result is kept.
        run.abortNow()
        run.settle({ result: heard(), end: 'timeout' }, true)
      }, timeoutMs)
      const hints = recognitionHints(input.hints)
      try {
        pkg.start({
          lang: locale,
          interimResults: true,
          maxAlternatives: clamp(input.maxAlternatives, DEFAULT_ALTERNATIVES, 1, MAX_ALTERNATIVES),
          requiresOnDeviceRecognition: true,
          ...(hints.length > 0 && deps.platform === 'ios' ? { contextualStrings: [...hints] } : {}),
        })
      } catch (error) {
        deps.warn('[speech] start threw', error)
        run.settle({ result: { status: 'error' }, end: 'start-threw' }, true)
      }
    })
  }

  function cancel(owner?: SpeechOwner, why: RecognizeCancelReason = 'cancel-called'): void {
    const run = recognizing
    if (run === null || (owner !== undefined && run.owner !== owner)) return
    run.abortNow()
    run.settle({ result: { status: 'cancelled' }, end: why }, true)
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
