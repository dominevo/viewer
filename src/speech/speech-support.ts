/**
 * The one door to the speech-support module (planning#1466). A binary without it, or without the function this
 * platform needs, answers "not supported" and never throws, so an OTA on an older binary stays quiet.
 */
import { optionalModule } from '../device-cert/optional-module.js'
import type {
  DominevoSpeechSupportNative,
  TextToSpeechLanguageStatus,
} from '../../modules/dominevo-speech-support/src/index.js'

export type { TextToSpeechLanguageStatus }

export interface SpeechSupport {
  /** iOS: on-device recognition for a BCP 47 tag. False when unsupported, on Android, and on an older binary. */
  onDeviceRecognitionSupported(languageTag: string): Promise<boolean>
  /** Android: the text-to-speech status of a tag. `not-supported` without the module; `engine-not-ready` when the probe failed. */
  textToSpeechLanguageStatus(languageTag: string): Promise<TextToSpeechLanguageStatus>
}

export function createSpeechSupport(native: DominevoSpeechSupportNative | null): SpeechSupport {
  return {
    async onDeviceRecognitionSupported(languageTag) {
      if (typeof native?.onDeviceRecognitionSupported !== 'function') return false
      try {
        return (await native.onDeviceRecognitionSupported(languageTag)) === true
      } catch {
        return false
      }
    },
    async textToSpeechLanguageStatus(languageTag) {
      if (typeof native?.textToSpeechLanguageStatus !== 'function') return 'not-supported'
      try {
        return await native.textToSpeechLanguageStatus(languageTag)
      } catch {
        return 'engine-not-ready'
      }
    },
  }
}

/* eslint-disable @typescript-eslint/no-require-imports -- native-backed and may be absent from the binary */
export const loadSpeechSupport = (): SpeechSupport =>
  createSpeechSupport(optionalModule(() => require('../../modules/dominevo-speech-support/src/index').default))
/* eslint-enable @typescript-eslint/no-require-imports */
