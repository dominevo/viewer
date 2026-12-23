/**
 * kit-speech-log — what the kit says about a `speak`, for a reader who has only the hub's logs (planning#1466).
 *
 * Two lines, both at `info` under the `speech` scope, which always ships (`ALWAYS_SHIP_SCOPES`):
 *
 * - one per `speak`, at its end: which voice spoke and why that one, or why nothing was spoken;
 * - one with the voices installed for a language, written only when that list differs from the last one written.
 *
 * Every fact is in the MESSAGE as `key=value`, and again in the data object: the hub prints the message and keeps
 * the data as metadata, and a log reader that shows messages only must still answer "which voice, and why".
 * The spoken text never enters a line; its length does.
 */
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
}

/** The most voices one line lists; the total is always written. */
export const VOICE_LOG_CAP = 40
/** A language tag or voice id comes from the caller: cut, so a wrong argument cannot carry a sentence into a line. */
const TAG_LOG_MAX = 35
const VOICE_ID_LOG_MAX = 120

const cut = (value: string, max: number): string => (value.length > max ? `${value.slice(0, max)}…` : value)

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

function voiceSignature(voices: readonly PackageVoice[]): string {
  return voices.map((v) => `${v.identifier}|${v.language}|${v.quality}`).join(',')
}

export function createSpeechLog(platform: SpeechLogPlatform, sink: SpeechLogSink): SpeechLog {
  /** Per language, the list last written. */
  const written = new Map<string, string>()
  return {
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
