/**
 * kit-speech-input-model — pure mapping from the speech-recognition package to the kit's agreed
 * shape (planning#1466). No package import: the caller hands in what the package returned. Not
 * exported from the kit.
 */
import type { SpeechAvailability, SpeechPlatform } from './kit-speech-output-model.js'

/** Input adds one answer: the permission was never asked, so asking is the next step. */
export type SpeechInputAvailability = SpeechAvailability | 'permission-needed'

export type MicPermission = 'granted' | 'denied' | 'undetermined'

/** Recognition runs on the device only; below this Android level that is not certain. */
export const MIN_ANDROID_ON_DEVICE_API = 33

export interface SupportedLocales {
  readonly locales: readonly string[]
  readonly installedLocales: readonly string[]
}

export interface InputAvailabilityFacts {
  readonly platform: SpeechPlatform
  /** Android API level; ignored on iOS. */
  readonly apiLevel: number
  readonly permission: MicPermission
  readonly supported: SupportedLocales
  readonly tag: string
}

function primaryLanguage(tag: string): string {
  return (tag.split(/[-_]/)[0] ?? '').toLowerCase()
}

function normalizeTag(tag: string): string {
  return tag.replace('_', '-').toLowerCase()
}

/** The exact region wins; a list holding only another region of the language still counts. */
export function listsLocale(list: readonly string[], tag: string): boolean {
  const wanted = normalizeTag(tag)
  if (list.some((entry) => normalizeTag(entry) === wanted)) return true
  const language = primaryLanguage(tag)
  return language !== '' && list.some((entry) => primaryLanguage(entry) === language)
}

/**
 * Not-supported comes before permission: asking for the microphone is pointless where nothing can
 * run. iOS cannot tell a missing model from a never-supported language, so it never answers
 * `language-missing`; Android can, from the installed list.
 */
export function inputAvailability(facts: InputAvailabilityFacts): SpeechInputAvailability {
  if (facts.platform === 'android' && facts.apiLevel < MIN_ANDROID_ON_DEVICE_API) return 'not-supported'
  if (facts.permission === 'undetermined') return 'permission-needed'
  if (facts.permission === 'denied') return 'permission-denied'
  if (!listsLocale(facts.supported.locales, facts.tag)) return 'not-supported'
  if (facts.platform === 'android' && !listsLocale(facts.supported.installedLocales, facts.tag)) {
    return 'language-missing'
  }
  return 'available'
}

/** What a recognition that did not hear anything ends as. */
export type RecognizeFailure =
  | { readonly status: 'nothing-heard' | 'cancelled' | 'busy' | 'error' }
  | { readonly status: SpeechInputAvailability }

export interface RecognitionErrorFacts {
  readonly platform: SpeechPlatform
  /** The package's error code string. */
  readonly error: string
  /** The Android native code carried on the event; -1 or absent when unknown. */
  readonly code?: number
  readonly microphone: MicPermission
  /** iOS only; `false` when the speech-recognition authorisation itself was refused. */
  readonly speechRecognizerGranted?: boolean
}

/** Android `SpeechRecognizer` ERROR_LANGUAGE_UNAVAILABLE: supported, model not downloaded (12 is unsupported). */
const ANDROID_LANGUAGE_NOT_DOWNLOADED = 13

/**
 * `language-not-supported` carries two causes on Android and only the numeric code tells them
 * apart; without it the answer is the safe one.
 */
function languageFailure(facts: RecognitionErrorFacts): SpeechInputAvailability {
  if (facts.platform === 'android' && facts.code === ANDROID_LANGUAGE_NOT_DOWNLOADED) return 'language-missing'
  return 'not-supported'
}

/**
 * `not-allowed` is raised for the microphone, for the recognition authorisation and for a device
 * that cannot recognise on its own, so a granted microphone does not make it `permission-denied`.
 */
function notAllowed(facts: RecognitionErrorFacts): RecognizeFailure {
  if (facts.microphone === 'denied' || facts.speechRecognizerGranted === false) {
    return { status: 'permission-denied' }
  }
  return { status: 'error' }
}

export function recognitionFailure(facts: RecognitionErrorFacts): RecognizeFailure {
  switch (facts.error) {
    case 'no-speech':
    case 'speech-timeout':
      return { status: 'nothing-heard' }
    case 'aborted':
      return { status: 'cancelled' }
    case 'busy':
    case 'too-many-requests':
    case 'interrupted':
      return { status: 'busy' }
    case 'language-not-supported':
      return { status: languageFailure(facts) }
    case 'service-not-allowed':
      // Android: the service lacks permission. iOS: assets not installed or dictation switched off.
      return { status: facts.platform === 'android' ? 'permission-denied' : 'not-supported' }
    case 'not-allowed':
      return notAllowed(facts)
    default:
      return { status: 'error' }
  }
}

/** One recognition candidate as the package reports it. */
export interface PackageResult {
  readonly transcript: string
}

export type Heard =
  | { readonly status: 'heard'; readonly transcript: string; readonly alternatives: readonly string[] }
  | { readonly status: 'nothing-heard' }

/** The first result is the answer; the rest are alternatives, without repeats or blanks. */
export function heardFrom(results: readonly PackageResult[]): Heard {
  const transcript = results[0]?.transcript.trim() ?? ''
  if (transcript === '') return { status: 'nothing-heard' }
  const alternatives: string[] = []
  for (const result of results.slice(1)) {
    const text = result.transcript.trim()
    if (text !== '' && text !== transcript && !alternatives.includes(text)) alternatives.push(text)
  }
  return { status: 'heard', transcript, alternatives }
}

/** Hints are trimmed, deduplicated, and blanks dropped before they reach the package. */
export function recognitionHints(hints: readonly string[] | undefined): readonly string[] {
  if (hints === undefined) return []
  const out: string[] = []
  for (const hint of hints) {
    const text = hint.trim()
    if (text !== '' && !out.includes(text)) out.push(text)
  }
  return out
}
