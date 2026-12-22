/**
 * kit-speech-output-model — pure mapping from the text-to-speech package to the kit's agreed
 * shape (planning#1466). No package import: the caller hands in what the package returned, so
 * every rule here is testable without a device. Not exported from the kit.
 */

export type SpeechPlatform = 'ios' | 'android'

/** Whether a language can be spoken right now. Speaking needs no permission, so this never says `permission-denied`. */
export type SpeechOutputAvailability = 'available' | 'language-missing' | 'not-supported'

/** Whether a language can be used right now, for the input side (adds the microphone and recognition permission). */
export type SpeechAvailability = SpeechOutputAvailability | 'permission-denied'

export type SpeakStatus = 'done' | 'stopped' | 'busy' | 'error'

export type SpeechVoiceQuality = 'default' | 'enhanced'

/** One voice as the package reports it (`quality` is the package's own label). */
export interface PackageVoice {
  readonly identifier: string
  readonly name: string
  readonly quality: string
  readonly language: string
}

/** One voice as the kit exposes it. */
export interface SpeechVoice {
  readonly id: string
  readonly name: string
  readonly language: string
  readonly quality: SpeechVoiceQuality
}

/** What the package's `speak` takes; absent fields keep the system default. */
export interface SpeakOptions {
  readonly language?: string
  readonly voice?: string
  readonly rate: number
}

/** Both systems read 1 as the normal rate; the range keeps a wild value from being inaudible. */
export const MIN_SPEECH_RATE = 0.25
export const MAX_SPEECH_RATE = 2

/** Where a speak call that never reports back is given up on. */
const WATCHDOG_FLOOR_MS = 5000
const WATCHDOG_MS_PER_CHAR = 150

export function toSpeechVoice(voice: PackageVoice): SpeechVoice {
  return {
    id: voice.identifier,
    name: voice.name,
    language: voice.language,
    quality: voice.quality.toLowerCase() === 'enhanced' ? 'enhanced' : 'default',
  }
}

/** 1 stays 1 on both systems; a missing or broken value is the normal rate. */
export function normalizeSpeechRate(rate: number | undefined): number {
  if (rate === undefined || !Number.isFinite(rate) || rate <= 0) return 1
  return Math.min(MAX_SPEECH_RATE, Math.max(MIN_SPEECH_RATE, rate))
}

function primaryLanguage(tag: string): string {
  return (tag.split(/[-_]/)[0] ?? '').toLowerCase()
}

function sameTag(a: string, b: string): boolean {
  return a.replace('_', '-').toLowerCase() === b.replace('_', '-').toLowerCase()
}

/**
 * The best installed voice for a tag: the exact region first, then any region of the same
 * language; an enhanced voice wins inside each tier.
 */
export function pickVoice(voices: readonly PackageVoice[], tag: string): PackageVoice | null {
  const language = primaryLanguage(tag)
  if (language === '') return null
  const byQuality = (list: readonly PackageVoice[]) =>
    list.find((v) => v.quality.toLowerCase() === 'enhanced') ?? list[0] ?? null
  const exact = voices.filter((v) => sameTag(v.language, tag))
  if (exact.length > 0) return byQuality(exact)
  return byQuality(voices.filter((v) => primaryLanguage(v.language) === language))
}

/** What the engine answers internally: an empty voice list is "not known yet" until it was read once more. */
export type OutputAvailability = SpeechOutputAvailability | 'voices-unknown'

/**
 * An engine that is still starting reports no voices, which is not "nothing to say with": the first empty read
 * answers `voices-unknown` and the engine reads again; `retried` marks that second read, and an empty list then
 * becomes `not-supported`. No voice for the language is `language-missing`.
 */
export function outputAvailability(voices: readonly PackageVoice[], tag: string, retried: boolean): OutputAvailability {
  if (voices.length === 0) return retried ? 'not-supported' : 'voices-unknown'
  return pickVoice(voices, tag) === null ? 'language-missing' : 'available'
}

/**
 * Android builds the locale from the language alone, and a region tag is rejected there and falls
 * back to the device language: it takes `de` plus a voice id taken from `de-DE`. iOS takes the
 * full tag as the language.
 */
export function speakOptions(
  platform: SpeechPlatform,
  tag: string | undefined,
  rate: number | undefined,
  voices: readonly PackageVoice[],
): SpeakOptions {
  const normalized = normalizeSpeechRate(rate)
  if (tag === undefined || tag === '') return { rate: normalized }
  const voice = pickVoice(voices, tag)
  if (platform === 'android') {
    return {
      language: primaryLanguage(tag),
      ...(voice === null ? {} : { voice: voice.identifier }),
      rate: normalized,
    }
  }
  return { language: tag, ...(voice === null ? {} : { voice: voice.identifier }), rate: normalized }
}

export type SpeakEvent = 'done' | 'stopped' | 'error'

/** The package callback that fired is the result; there is no other one. */
export function speakStatusFor(event: SpeakEvent): SpeakStatus {
  return event
}

/** A `speak` on a failed engine may call nothing back; this is how long to wait before `error`. */
export function speakWatchdogMs(text: string, rate: number | undefined): number {
  const perChar = WATCHDOG_MS_PER_CHAR / normalizeSpeechRate(rate)
  return Math.round(WATCHDOG_FLOOR_MS + text.length * perChar)
}
