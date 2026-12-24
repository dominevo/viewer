/**
 * kit-speech-input-model — pure mapping from the speech-recognition package to the kit's agreed
 * shape (planning#1466). No package import: the caller hands in what the package returned. Not
 * exported from the kit.
 */
import type { SpeechAvailability, SpeechPlatform } from './kit-speech-output-model.js'

/** Input adds one answer: the permission was never asked, so asking is the next step. */
export type SpeechInputAvailability = SpeechAvailability | 'permission-needed'

/**
 * Said beside a status, never in place of one (planning#1532): the language is one the system recognises, and this
 * phone is not ready for it now. The person can change that in the system settings (dictation switched on, the
 * language's model downloaded) and try again. It rides on `not-supported` on iOS and on `language-missing` on Android,
 * so an app that reads only `status` behaves as before.
 */
export type SpeechInputReason = 'not-ready'

/** An availability answer with what the kit knows beyond the status. */
export interface SpeechInputReadiness {
  readonly status: SpeechInputAvailability
  readonly reason?: SpeechInputReason
}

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
  /**
   * iOS: `supportsOnDeviceRecognition` of a recognizer built for this tag at the moment of the question.
   * Android: `SpeechRecognizer.isOnDeviceRecognitionAvailable`; the rule reads the lists there, not this.
   */
  readonly onDevice: boolean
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

/** The tag itself is in the list, whatever its separator and case. iOS builds a recognizer for the exact tag only. */
export function listsExactLocale(list: readonly string[], tag: string): boolean {
  const wanted = normalizeTag(tag)
  return list.some((entry) => normalizeTag(entry) === wanted)
}

const NOT_READY: SpeechInputReadiness = { status: 'not-supported', reason: 'not-ready' }
const MODEL_MISSING: SpeechInputReadiness = { status: 'language-missing', reason: 'not-ready' }

/**
 * iOS, with the permission out of the way. The system answers two questions and the package a third:
 * - the languages it recognises at all, on the device or through its servers (`SFSpeechRecognizer.supportedLocales()`);
 * - whether a recognizer for this tag can work on the device now (`supportsOnDeviceRecognition`);
 * - the "installed" list, which the package fills with a copy of the first and so says nothing.
 *
 * A listed language whose recognizer says "not on the device" is answered `not-ready`. THAT ANSWER COVERS TWO CASES
 * THIS CODE CANNOT TELL APART: the model is not on the phone yet (or dictation is switched off), which the person can
 * change, and a phone that will never recognise this language without the network, which nobody can. `not-ready` is
 * said for both because only the first has anything to try; an app must word it as something to check, not a promise.
 */
function iosReadiness(facts: InputAvailabilityFacts): SpeechInputReadiness {
  if (facts.onDevice) return { status: 'available' }
  return listsExactLocale(facts.supported.locales, facts.tag) ? NOT_READY : { status: 'not-supported' }
}

/**
 * The permission is answered before the language (an app treats "not asked yet" as usable, and `recognizeOnce`
 * answers the language before it asks). Android tells a missing model from an unsupported language by its
 * installed list; iOS cannot, see `iosReadiness`.
 */
export function inputReadiness(facts: InputAvailabilityFacts): SpeechInputReadiness {
  if (facts.platform === 'android' && facts.apiLevel < MIN_ANDROID_ON_DEVICE_API) return { status: 'not-supported' }
  if (facts.permission === 'undetermined') return { status: 'permission-needed' }
  if (facts.permission === 'denied') return { status: 'permission-denied' }
  if (facts.platform === 'ios') return iosReadiness(facts)
  if (!listsLocale(facts.supported.locales, facts.tag)) return { status: 'not-supported' }
  if (!listsLocale(facts.supported.installedLocales, facts.tag)) return MODEL_MISSING
  return { status: 'available' }
}

/** What the lists say about a tag, for the log. `installed` is null on iOS: that list is a copy of the other. */
export interface LocaleAnswers {
  readonly listed: boolean
  readonly installed: boolean | null
}

export function localeAnswers(platform: SpeechPlatform, supported: SupportedLocales, tag: string): LocaleAnswers {
  if (platform === 'ios') return { listed: listsExactLocale(supported.locales, tag), installed: null }
  return { listed: listsLocale(supported.locales, tag), installed: listsLocale(supported.installedLocales, tag) }
}

/** What a recognition that did not hear anything ends as. */
export type RecognizeFailure =
  | { readonly status: 'nothing-heard' | 'cancelled' | 'busy' | 'error' }
  | SpeechInputReadiness

export interface RecognitionErrorFacts {
  readonly platform: SpeechPlatform
  /** The package's error code string. */
  readonly error: string
  /** The Android native code carried on the event; -1 or absent when unknown. */
  readonly code?: number
  readonly microphone: MicPermission
}

/** Android `SpeechRecognizer` ERROR_LANGUAGE_UNAVAILABLE: supported, model not downloaded (12 is unsupported). */
const ANDROID_LANGUAGE_NOT_DOWNLOADED = 13

/**
 * `language-not-supported` carries two causes on Android and only the numeric code tells them
 * apart; without it the answer is the safe one.
 */
function languageFailure(facts: RecognitionErrorFacts): SpeechInputReadiness {
  if (facts.platform === 'android' && facts.code === ANDROID_LANGUAGE_NOT_DOWNLOADED) return MODEL_MISSING
  return { status: 'not-supported' }
}

/**
 * `not-allowed` with a granted microphone. On iOS the package says it for four things (line numbers are of
 * `expo-speech-recognition` 58.2.0, `ios/ExpoSpeechRecognitionModule.swift` unless named):
 * - the recognizer of this locale cannot work on the device (`ExpoSpeechRecognizer.swift:229`, mapped at 582-583);
 * - anything thrown while the start was prepared, a recognizer that could not be built included (299-307);
 * - the system refusing the request as not authorised, code 1700 (623);
 * - a missing microphone or speech permission (241-250, 576-579), which the engine has ruled out before it starts.
 * The event carries the word and a sentence, never which of them it was. The availability question was answered
 * "on the device" a moment earlier, so the first is the likely one and the answer is `not-ready`; it is the least
 * certain `not-ready` of all. Android says `not-allowed` only for a missing permission, so there it stays an error.
 */
function notAllowed(facts: RecognitionErrorFacts): RecognizeFailure {
  if (facts.microphone === 'denied') return { status: 'permission-denied' }
  return facts.platform === 'ios' ? NOT_READY : { status: 'error' }
}

/**
 * The package errors after which the next iOS start must not reuse the recognizer the package kept: both describe
 * the phone's readiness, which the person may have changed since.
 */
export function isReadinessError(error: string): boolean {
  return error === 'service-not-allowed' || error === 'not-allowed'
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
      return languageFailure(facts)
    case 'service-not-allowed':
      // Android: the recognition service lacks a permission (ERROR_INSUFFICIENT_PERMISSIONS, ExpoSpeechService.kt:836).
      // iOS: the recognizer is not available (ExpoSpeechRecognizer.swift:223, mapped at ExpoSpeechRecognitionModule.swift
      // 580-581), or the system said "assets are not installed" (102) or "Siri or Dictation is disabled" (201), which the
      // package folds into this one word with one sentence for both (616-617). Which of the three it was is not knowable
      // here; all three are the phone not being ready.
      return facts.platform === 'android' ? { status: 'permission-denied' } : NOT_READY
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
