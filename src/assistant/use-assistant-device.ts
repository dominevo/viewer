/** The noun this device is called by in the assistant's texts, read from the platform once per render. */
import { Platform } from 'react-native'
import { useTranslation } from 'react-i18next'
import { ASSISTANT_DEVICE_NOUN_KEYS, assistantDeviceNoun, type AssistantDeviceNoun } from './assistant-wording.js'

export function platformDeviceNoun(): AssistantDeviceNoun {
  return assistantDeviceNoun({ os: Platform.OS, isPad: Platform.OS === 'ios' && Platform.isPad })
}

/** The translated noun ("phone" / "device"); `noun` overrides the platform's. */
export function useAssistantDeviceWord(noun?: AssistantDeviceNoun): string {
  const { t } = useTranslation()
  return t(ASSISTANT_DEVICE_NOUN_KEYS[noun ?? platformDeviceNoun()])
}
