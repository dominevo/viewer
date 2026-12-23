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

/**
 * How good a voice sounds, best first. The package's label knows one step ("Enhanced") and files
 * a downloaded premium voice under "Default", so the family is read from the voice id, which
 * names it on the systems that have families: `<vendor>.voice.premium.<tag>.<name>`,
 * `….voice.enhanced.…`, `….eloquence.…` (formant synthesis) and `….speech.synthesis.voice.<name>`
 * (novelty voices). An id with no family, which is every id on Android, ranks by the label alone.
 */
const VOICE_RANK_PREMIUM = 3
const VOICE_RANK_ENHANCED = 2
const VOICE_RANK_ORDINARY = 1
const VOICE_RANK_SYNTHETIC = 0

const PREMIUM_VOICE_ID = /\.voice\.premium\./i
const ENHANCED_VOICE_ID = /\.voice\.enhanced\./i
const SYNTHETIC_VOICE_ID = /\.eloquence\.|\.speech\.synthesis\.voice\./i

function voiceRank(voice: PackageVoice): number {
  if (PREMIUM_VOICE_ID.test(voice.identifier)) return VOICE_RANK_PREMIUM
  if (SYNTHETIC_VOICE_ID.test(voice.identifier)) return VOICE_RANK_SYNTHETIC
  if (voice.quality.toLowerCase() === 'enhanced' || ENHANCED_VOICE_ID.test(voice.identifier)) {
    return VOICE_RANK_ENHANCED
  }
  return VOICE_RANK_ORDINARY
}

export type VoiceFamily = 'premium' | 'enhanced' | 'ordinary' | 'synthetic'

/** The rank of a voice by name, for a reader of the logs. */
export function voiceFamily(voice: PackageVoice): VoiceFamily {
  const rank = voiceRank(voice)
  if (rank === VOICE_RANK_PREMIUM) return 'premium'
  if (rank === VOICE_RANK_ENHANCED) return 'enhanced'
  return rank === VOICE_RANK_SYNTHETIC ? 'synthetic' : 'ordinary'
}

/** Premium is reported as `enhanced`: the kit's quality has two steps, and both mean "better than ordinary". */
export function toSpeechVoice(voice: PackageVoice): SpeechVoice {
  return {
    id: voice.identifier,
    name: voice.name,
    language: voice.language,
    quality: voiceRank(voice) >= VOICE_RANK_ENHANCED ? 'enhanced' : 'default',
  }
}

/** 1 stays 1 on both systems; a missing or broken value is the normal rate. */
export function normalizeSpeechRate(rate: number | undefined): number {
  if (rate === undefined || !Number.isFinite(rate) || rate <= 0) return 1
  return Math.min(MAX_SPEECH_RATE, Math.max(MIN_SPEECH_RATE, rate))
}

export function primaryLanguage(tag: string): string {
  return (tag.split(/[-_]/)[0] ?? '').toLowerCase()
}

function sameTag(a: string, b: string): boolean {
  return a.replace('_', '-').toLowerCase() === b.replace('_', '-').toLowerCase()
}

/**
 * How a voice came to be the one that speaks: the caller named it, it is the best of the exact
 * region, it is the best of another region of the language, or nothing matched and the system
 * speaks with its own default.
 */
export type VoiceChoiceReason = 'asked-for' | 'exact-region' | 'other-region' | 'system-default'

export interface VoiceChoice {
  readonly reason: VoiceChoiceReason
  /** `null` with `asked-for`: the id the caller named is not installed. */
  readonly voice: PackageVoice | null
  /** How many installed voices speak the language, whatever the region. */
  readonly languageVoices: number
}

const bestOf = (list: readonly PackageVoice[]): PackageVoice | null =>
  list.reduce<PackageVoice | null>((best, v) => (best === null || voiceRank(v) > voiceRank(best) ? v : best), null)

/**
 * The voice for a tag, and why. Without a `voiceId`: the exact region first, then any region of
 * the same language. Inside each tier: premium, then enhanced, then ordinary, then synthetic and
 * novelty voices; the list order decides between equals.
 */
export function chooseVoice(voices: readonly PackageVoice[], tag: string, voiceId?: string): VoiceChoice {
  const language = primaryLanguage(tag)
  const sameLanguage = language === '' ? [] : voices.filter((v) => primaryLanguage(v.language) === language)
  const languageVoices = sameLanguage.length
  if (voiceId !== undefined) {
    return { reason: 'asked-for', voice: voices.find((v) => v.identifier === voiceId) ?? null, languageVoices }
  }
  const exact = bestOf(sameLanguage.filter((v) => sameTag(v.language, tag)))
  if (exact !== null) return { reason: 'exact-region', voice: exact, languageVoices }
  const other = bestOf(sameLanguage)
  return other === null
    ? { reason: 'system-default', voice: null, languageVoices }
    : { reason: 'other-region', voice: other, languageVoices }
}

/** The best installed voice for a tag (`chooseVoice` without the reason). */
export function pickVoice(voices: readonly PackageVoice[], tag: string): PackageVoice | null {
  return chooseVoice(voices, tag).voice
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
