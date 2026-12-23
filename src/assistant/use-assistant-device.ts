/** The noun this device is called by in the assistant's texts, read from the platform once per render. */
import { Platform } from 'react-native'
import { useTranslation } from 'react-i18next'
import { deviceIsTabletIdiom } from '../hooks/use-tablet-idiom.js'
import { ASSISTANT_DEVICE_NOUN_KEYS, assistantDeviceNoun, type AssistantDeviceNoun } from './assistant-wording.js'

export function platformDeviceNoun(): AssistantDeviceNoun {
  // The device class the rest of the app already asks for: true for a tablet on iOS and on Android, false on the web.
  return assistantDeviceNoun({ os: Platform.OS, isTablet: (Platform.OS === 'ios' && Platform.isPad) || deviceIsTabletIdiom() })
}

/** The translated noun ("phone" / "device"); `noun` overrides the platform's. */
export function useAssistantDeviceWord(noun?: AssistantDeviceNoun): string {
  const { t } = useTranslation()
  return t(ASSISTANT_DEVICE_NOUN_KEYS[noun ?? platformDeviceNoun()])
}
