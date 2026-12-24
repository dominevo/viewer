/**
 * kit-speech-log — what the kit says about a `speak`, for a reader who has only the hub's logs (planning#1466).
 *
 * Four lines, all at `info` under the `speech` scope, which always ships (`ALWAYS_SHIP_SCOPES`):
 *
 * - one per `speak`, at its end: which voice spoke and why that one, or why nothing was spoken;
 * - one with the voices installed for a language, written only when that list differs from the last one written;
 * - one per `recognizeOnce`, at its end, a start refused before the system was asked included (planning#1532): the
 *   status, how it ended, the recognition package's own error word, and what the phone said about the language;
 * - one per answer of the input `availability` that differs from the last one written for that app and language: an
 *   app told "not supported" never calls `recognizeOnce`, so without it the reason would be in no line at all.
 *
 * Every fact is in the MESSAGE as `key=value`, and again in the data object: the hub prints the message and keeps
 * the data as metadata, and a log reader that shows messages only must still answer "which voice, and why".
 * The spoken text never enters a line; its length does. What was heard, and the hints an app expected to hear, are
 * never given to this module at all.
 */
import type { MicPermission, SpeechInputReason } from './kit-speech-input-model.js'
import {
  primaryLanguage,
  voiceFamily,
  type PackageVoice,
  type SpeakStatus,
  type VoiceChoice,
  type VoiceChoiceReason,
} from './kit-speech-output-model.js'

export type SpeechLogPlatform = 'ios' | 'android' | 'web'

/** Why a `speak` ended the way it did. */
export type SpeakEndReason =
  /** The system finished the utterance. */
  | 'finished'
  /** The system reported the utterance stopped, and nothing in the kit asked for it. */
  | 'system-stopped'
  /** `stop()` was called, or the frame left the screen. */
  | 'stop-called'
  /** A later `speak` took its place. */
  | 'replaced'
  /** The frame was not the visible app when `speak` was called. */
  | 'frame-hidden'
  /** The system reported an error for the utterance. */
  | 'system-error'
  /** The call into the system threw. */
  | 'speak-threw'
  /** The system never reported back. */
  | 'watchdog'
  /** Another owner took the audio while it spoke. */
  | 'audio-taken'
  /** Another owner held the audio when it was asked to speak. */
  | 'audio-held'
  /** A recognition was listening. */
  | 'recognizing'
  /** This binary, or this browser, has no speech output. */
  | 'no-engine'
  | 'empty-text'
  | 'text-too-long'
  | 'no-language'
  /** The installed voices could not be read. */
  | 'voices-failed'
  /** The `voiceId` the caller named is not installed. */
  | 'unknown-voice'

/** `not-reached`: the call ended before the voices were read. */
export type SpeakChosen = VoiceChoiceReason | 'not-reached'

export interface SpeakLogFacts {
  readonly status: SpeakStatus
  readonly reason: SpeakEndReason
  readonly language: string
  /** The id the caller asked for, when it asked for one. */
  readonly voiceId: string | undefined
  /** `null` when the call ended before the voices were read. */
  readonly choice: VoiceChoice | null
  /** The rate handed to the system. */
  readonly rate: number
  /** The LENGTH of the text. The text itself is never given to this module. */
  readonly textLength: number
  readonly durationMs: number
  /** Who held the audio, for `audio-held` and `audio-taken`. */
  readonly heldBy?: string
}

/** How one `recognizeOnce` ended. The first block never reached the system's recognizer. */
export type RecognizeEndReason =
  /** This binary has no recognition package, or this is a browser. */
  | 'no-engine'
  /** The frame was not the visible app when `recognizeOnce` was called. */
  | 'frame-hidden'
  /** Another recognition was running. */
  | 'recognizing'
  /** Another owner held the audio when it was asked to listen. */
  | 'audio-held'
  /** The language cannot be used now: the status and reason say which way. */
  | 'not-available'
  /** The permission was asked for, or had been refused before, and is not granted. */
  | 'permission-refused'
  /** Reading the permission or the language threw. */
  | 'setup-failed'
  /** `cancel()` was called, while it listened or prepared. */
  | 'cancel-called'
  /** The frame left the screen, or the application the foreground, while it listened or prepared. */
  | 'frame-left'
  /** The hook unmounted while it listened or prepared. */
  | 'unmounted'
  /** The call into the system threw. */
  | 'start-threw'
  /** The system delivered a final result. */
  | 'final-result'
  /** The system ended the run without a final result; the last partial one is the answer. */
  | 'engine-end'
  /** The system reported an error: `error` is its word. */
  | 'engine-error'
  /** The kit's timer ended the run. */
  | 'timeout'
  /** Another owner took the audio while it listened. */
  | 'audio-taken'

/** A permission as read from the system; `unknown` when the read failed or this binary cannot ask. */
export type PermissionAnswer = MicPermission | 'unknown'

/** What the phone said about recognising one language, read when the question was asked. */
export interface RecognitionProbeFacts {
  /** Microphone and speech recognition together: the one the kit's rule reads. */
  readonly permission: PermissionAnswer
  readonly microphone: PermissionAnswer
  /** iOS only; Android has no such permission. */
  readonly speech: PermissionAnswer | null
  /** iOS: a recognizer for this language works on the device. Android: the phone has an on-device recognizer. */
  readonly onDevice: boolean
  /** The language is in the system's list of recognised languages. */
  readonly listed: boolean
  /** Android: the language's model is on the phone. Null on iOS, where the package cannot say. */
  readonly installed: boolean | null
  /** iOS: the recognizer of the PHONE's language is available (not of the one asked). Android: a recognition service exists. */
  readonly serviceAvailable: boolean | null
}

export interface RecognizeLogFacts {
  readonly status: string
  readonly reason: SpeechInputReason | undefined
  readonly end: RecognizeEndReason
  /** The recognition package's error word, untouched; null when the system reported none. */
  readonly error: string | null
  /** Android's numeric error code, when the event carried one. */
  readonly code: number | null
  /** The package's own sentence for the error. It describes the failure and never holds what was said. */
  readonly detail: string | null
  /** The language the app asked for. */
  readonly language: string
  /** The locale handed to the system; null when the system was never asked to start. */
  readonly locale: string | null
  /** Null when the call ended before the phone was asked. */
  readonly probe: RecognitionProbeFacts | null
  readonly durationMs: number
  readonly appId: string | null
  /** Who held the audio, for `audio-held` and `audio-taken`. */
  readonly heldBy?: string
}

export interface InputAvailabilityLogFacts {
  readonly status: string
  readonly reason: SpeechInputReason | undefined
  readonly language: string
  readonly probe: RecognitionProbeFacts | null
  readonly appId: string | null
}

export type SpeechLogData = Readonly<Record<string, string | number | boolean | null | readonly SpeechLogVoice[]>>

export interface SpeechLogVoice {
  readonly id: string
  readonly language: string
  /** The package's own label, untouched. */
  readonly quality: string
}

export type SpeechLogSink = (message: string, data: SpeechLogData) => void

export interface SpeechLog {
  speak(facts: SpeakLogFacts): void
  /** Writes the voices of the language of `tag`, unless the same list was the last one written for it. */
  voices(tag: string, voices: readonly PackageVoice[]): void
  /** One line per `recognizeOnce`, however it ended. */
  recognize(facts: RecognizeLogFacts): void
  /** Writes an input availability answer, unless the same answer was the last one written for that app and language. */
  inputAvailability(facts: InputAvailabilityLogFacts): void
}

/** The most voices one line lists; the total is always written. */
export const VOICE_LOG_CAP = 40
/** A language tag or voice id comes from the caller: cut, so a wrong argument cannot carry a sentence into a line. */
const TAG_LOG_MAX = 35
const VOICE_ID_LOG_MAX = 120
const ERROR_WORD_LOG_MAX = 40
const ERROR_DETAIL_LOG_MAX = 100
const APP_ID_LOG_MAX = 80
/** The most app-and-language pairs whose last availability answer is remembered; past it the oldest is forgotten. */
export const AVAILABILITY_MEMORY_MAX = 64

const cut = (value: string, max: number): string => (value.length > max ? `${value.slice(0, max)}…` : value)

/**
 * The package's sentence for an error. It can repeat the tag it was asked for, so a tag longer than a logged tag is
 * shortened inside the sentence exactly as it is in its own field, before the sentence itself is cut.
 */
function cutDetail(detail: string, tags: readonly (string | null)[]): string {
  const shortened = tags.reduce<string>(
    (text, tag) => (tag === null || tag.length <= TAG_LOG_MAX ? text : text.split(tag).join(cut(tag, TAG_LOG_MAX))),
    detail,
  )
  return cut(shortened, ERROR_DETAIL_LOG_MAX)
}

/** `key=value` pairs; a value with a space is quoted. */
function pairs(fields: readonly (readonly [string, string | number | boolean | null])[]): string {
  return fields
    .filter(([, value]) => value !== null)
    .map(([key, value]) => `${key}=${typeof value === 'string' && /[\s"]/.test(value) ? JSON.stringify(value) : String(value)}`)
    .join(' ')
}

export function speakLogLine(platform: SpeechLogPlatform, facts: SpeakLogFacts): { readonly message: string; readonly data: SpeechLogData } {
  const voice = facts.choice?.voice ?? null
  const chosen: SpeakChosen = facts.choice?.reason ?? 'not-reached'
  const asked = facts.voiceId === undefined ? null : cut(facts.voiceId, VOICE_ID_LOG_MAX)
  const data = {
    status: facts.status,
    reason: facts.reason,
    language: cut(facts.language, TAG_LOG_MAX),
    askedVoice: facts.voiceId !== undefined,
    chosen,
    // An asked-for id that is not installed is still named: it is what the caller sent.
    voice: voice?.identifier ?? asked,
    name: voice?.name ?? null,
    voiceLanguage: voice?.language ?? null,
    quality: voice?.quality ?? null,
    family: voice === null ? null : voiceFamily(voice),
    languageVoices: facts.choice?.languageVoices ?? null,
    rate: facts.rate,
    chars: facts.textLength,
    ms: Math.round(facts.durationMs),
    platform,
    heldBy: facts.heldBy ?? null,
  }
  return { message: `speak ${pairs(Object.entries(data))}`, data }
}

type ProbeLogFields = Readonly<Record<'permission' | 'microphone' | 'speech' | 'onDevice' | 'listed' | 'installed' | 'serviceAvailable', string | boolean | null>>

function probeFields(probe: RecognitionProbeFacts | null): ProbeLogFields {
  return {
    permission: probe?.permission ?? null,
    microphone: probe?.microphone ?? null,
    speech: probe?.speech ?? null,
    onDevice: probe?.onDevice ?? null,
    listed: probe?.listed ?? null,
    installed: probe?.installed ?? null,
    serviceAvailable: probe?.serviceAvailable ?? null,
  }
}

export function recognizeLogLine(platform: SpeechLogPlatform, facts: RecognizeLogFacts): { readonly message: string; readonly data: SpeechLogData } {
  const data = {
    status: facts.status,
    reason: facts.reason ?? null,
    end: facts.end,
    error: facts.error === null ? null : cut(facts.error, ERROR_WORD_LOG_MAX),
    code: facts.code,
    language: cut(facts.language, TAG_LOG_MAX),
    locale: facts.locale === null ? null : cut(facts.locale, TAG_LOG_MAX),
    ...probeFields(facts.probe),
    ms: Math.round(facts.durationMs),
    app: facts.appId === null ? null : cut(facts.appId, APP_ID_LOG_MAX),
    platform,
    heldBy: facts.heldBy ?? null,
    detail: facts.detail === null ? null : cutDetail(facts.detail, [facts.language, facts.locale]),
  }
  return { message: `recognize ${pairs(Object.entries(data))}`, data }
}

export function inputAvailabilityLogLine(
  platform: SpeechLogPlatform,
  facts: InputAvailabilityLogFacts,
): { readonly message: string; readonly data: SpeechLogData } {
  const data = {
    status: facts.status,
    reason: facts.reason ?? null,
    language: cut(facts.language, TAG_LOG_MAX),
    ...probeFields(facts.probe),
    app: facts.appId === null ? null : cut(facts.appId, APP_ID_LOG_MAX),
    platform,
  }
  return { message: `input-availability ${pairs(Object.entries(data))}`, data }
}

function voiceSignature(voices: readonly PackageVoice[]): string {
  return voices.map((v) => `${v.identifier}|${v.language}|${v.quality}`).join(',')
}

export function createSpeechLog(platform: SpeechLogPlatform, sink: SpeechLogSink): SpeechLog {
  /** Per language, the list last written. */
  const written = new Map<string, string>()
  /** Per app and language, the availability answer last written. */
  const answered = new Map<string, string>()
  return {
    recognize(facts) {
      const line = recognizeLogLine(platform, facts)
      sink(line.message, line.data)
    },
    inputAvailability(facts) {
      const line = inputAvailabilityLogLine(platform, facts)
      // Keyed by what the line shows: both parts come from the caller, and a whole one would be kept here uncut.
      const key = `${cut(facts.appId ?? '', APP_ID_LOG_MAX)}|${cut(facts.language, TAG_LOG_MAX)}`
      if (answered.get(key) === line.message) return
      // Deleted first, so a pair that changed its answer counts as the newest.
      answered.delete(key)
      answered.set(key, line.message)
      const oldest = answered.size > AVAILABILITY_MEMORY_MAX ? answered.keys().next().value : undefined
      if (oldest !== undefined) answered.delete(oldest)
      sink(line.message, line.data)
    },
    speak(facts) {
      const line = speakLogLine(platform, facts)
      sink(line.message, line.data)
    },
    voices(tag, voices) {
      const language = primaryLanguage(tag)
      if (language === '') return
      const installed = voices.filter((v) => primaryLanguage(v.language) === language)
      const signature = voiceSignature(installed)
      if (written.get(language) === signature) return
      written.set(language, signature)
      const listed = installed.slice(0, VOICE_LOG_CAP)
      const head = pairs([
        ['language', cut(language, TAG_LOG_MAX)],
        ['total', installed.length],
        ['listed', listed.length],
        ['platform', platform],
      ])
      const list = listed.map((v) => `${v.identifier}|${v.language}|${v.quality}`).join(', ')
      sink(`voices ${head}${list === '' ? '' : ` ${list}`}`, {
        language: cut(language, TAG_LOG_MAX),
        total: installed.length,
        listed: listed.length,
        platform,
        voices: listed.map((v) => ({ id: v.identifier, language: v.language, quality: v.quality })),
      })
    },
  }
}
