/**
 * kit-speech-recognition-probe — what the phone says about recognising one language, read at the moment it is asked
 * (planning#1532). Nothing here is kept: every availability question and every `recognizeOnce` reads again, so a
 * setting the person changed while the app was in the background is seen by the next attempt.
 *
 * Which call answers what, in `expo-speech-recognition` 58.2.0:
 * - iOS `getSupportedLocales` is `SFSpeechRecognizer.supportedLocales()`, the languages recognised at all, and its
 *   `installedLocales` is a copy of that list (`ios/ExpoSpeechRecognitionModule.swift:432-441`): it cannot tell what
 *   is installed. The package's `supportsOnDeviceRecognition()` asks a recognizer of the PHONE's language (389-392),
 *   so the per-language answer comes from the app's own speech-support module instead.
 * - Android `getSupportedLocales` asks the on-device recognizer and returns its supported and its installed languages
 *   as two lists (`android/.../ExpoSpeechRecognitionModule.kt:436-456`); both are empty below API 33 and without an
 *   on-device recognizer (371-388).
 */
import type { SpeechSupport } from '../speech/speech-support.js'
import type { RecognitionPackage, RecognitionPermission } from './kit-speech-engine.js'
import {
  localeAnswers,
  type InputAvailabilityFacts,
  type MicPermission,
  type SupportedLocales,
} from './kit-speech-input-model.js'
import type { PermissionAnswer, RecognitionProbeFacts } from './kit-speech-log.js'
import type { SpeechPlatform } from './kit-speech-output-model.js'

export interface RecognitionProbeSource {
  readonly platform: SpeechPlatform
  /** Android API level; ignored on iOS. */
  readonly apiLevel: number
  readonly support: SpeechSupport
}

/** One read of the phone: the inputs of the availability rule and the same answers for the log. */
export interface RecognitionProbe {
  readonly permission: MicPermission
  readonly microphone: PermissionAnswer
  readonly speech: PermissionAnswer | null
  readonly onDevice: boolean
  readonly supported: SupportedLocales
  readonly serviceAvailable: boolean | null
}

const NO_LOCALES: SupportedLocales = { locales: [], installedLocales: [] }

export function permissionOf(status: string): MicPermission {
  if (status === 'granted') return 'granted'
  return status === 'denied' ? 'denied' : 'undetermined'
}

/** A read the rule does not depend on: a failure, or a binary without the call, is `unknown` and never an error. */
async function optionalPermission(read: () => Promise<RecognitionPermission> | undefined): Promise<PermissionAnswer> {
  try {
    const answer = await read()
    return answer === undefined ? 'unknown' : permissionOf(answer.status)
  } catch {
    return 'unknown'
  }
}

function serviceAvailable(pkg: RecognitionPackage): boolean | null {
  if (typeof pkg.isRecognitionAvailable !== 'function') return null
  try {
    return pkg.isRecognitionAvailable()
  } catch {
    return null
  }
}

/** iOS reads the list only to tell "not a language the system recognises" from "not on this phone now". */
async function iosLocales(pkg: RecognitionPackage): Promise<SupportedLocales> {
  try {
    return await pkg.getSupportedLocales({})
  } catch {
    return NO_LOCALES
  }
}

export async function readRecognitionProbe(source: RecognitionProbeSource, pkg: RecognitionPackage, language: string): Promise<RecognitionProbe> {
  const permission = permissionOf((await pkg.getPermissionsAsync()).status)
  const microphone = await optionalPermission(() => pkg.getMicrophonePermissionsAsync?.())
  if (source.platform === 'ios') {
    const speech = await optionalPermission(() => pkg.getSpeechRecognizerPermissionsAsync?.())
    const onDevice = await source.support.onDeviceRecognitionSupported(language)
    return { permission, microphone, speech, onDevice, supported: await iosLocales(pkg), serviceAvailable: serviceAvailable(pkg) }
  }
  const onDevice = pkg.supportsOnDeviceRecognition()
  const supported = onDevice ? await pkg.getSupportedLocales({}) : NO_LOCALES
  return { permission, microphone, speech: null, onDevice, supported, serviceAvailable: serviceAvailable(pkg) }
}

/** The inputs of the pure rule. `recognizeOnce` answers the language before it asks, so it passes `granted`. */
export function probeRuleFacts(source: RecognitionProbeSource, probe: RecognitionProbe, language: string, permission: MicPermission): InputAvailabilityFacts {
  return {
    platform: source.platform,
    apiLevel: source.platform === 'ios' ? 0 : source.apiLevel,
    permission,
    supported: probe.supported,
    tag: language,
    onDevice: probe.onDevice,
  }
}

export function probeLogFacts(platform: SpeechPlatform, probe: RecognitionProbe, language: string, permission: PermissionAnswer = probe.permission): RecognitionProbeFacts {
  return {
    permission,
    microphone: probe.microphone,
    speech: probe.speech,
    onDevice: probe.onDevice,
    ...localeAnswers(platform, probe.supported, language),
    serviceAvailable: probe.serviceAvailable,
  }
}
