/**
 * Read-only speech capability probes (planning#1466): whether this phone recognises a language on the device (iOS)
 * and whether its text-to-speech engine has a language (Android). Neither asks for a permission or touches the
 * audio session.
 *
 * OPTIONAL: `null` on web and on a binary built before the module existed. Reach it through
 * `src/speech/speech-support.ts`, which never throws.
 */
import { requireOptionalNativeModule } from 'expo'

/** The Android text-to-speech answer for one language tag. */
export type TextToSpeechLanguageStatus = 'available' | 'missing-data' | 'not-supported' | 'engine-not-ready'

/** Each function exists only on its own platform. */
export interface DominevoSpeechSupportNative {
  /** iOS: the system recognises this BCP 47 tag without sending audio away. */
  onDeviceRecognitionSupported?(languageTag: string): Promise<boolean>
  /** Android: what the text-to-speech engine says about this BCP 47 tag. */
  textToSpeechLanguageStatus?(languageTag: string): Promise<TextToSpeechLanguageStatus>
}

export default requireOptionalNativeModule<DominevoSpeechSupportNative>('DominevoSpeechSupport')
