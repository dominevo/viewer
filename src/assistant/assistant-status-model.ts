/**
 * assistant-status-model — the one or two words a "What is there now" row ends with (planning#1520), pure.
 *
 * Every state of the contract (`AiAvailability`) and every reason has its own short form; the switch is exhaustive by
 * type. `unknown` has NO word: an engine that has not answered is drawn as the row's loading look and is never
 * called "not available".
 */
import type { AiAvailability, AiReach } from '../plugins/kit-ai-types.js'

/** The three rows: the device's text model, the device's translator, the hub. */
export type AssistantStatusRow = 'device-text' | 'device-translation' | 'hub'

export const ASSISTANT_STATUS_ROWS: readonly AssistantStatusRow[] = ['device-text', 'device-translation', 'hub']

export const ASSISTANT_STATUS_ROW_LABEL_KEYS: Readonly<Record<AssistantStatusRow, string>> = {
  'device-text': 'v2.assistant.rowDeviceText',
  'device-translation': 'v2.assistant.rowDeviceTranslation',
  hub: 'v2.assistant.rowHub',
}

/** "Ready" agrees with what the row names, so each row has its own key. */
const AVAILABLE_KEYS: Readonly<Record<AssistantStatusRow, string>> = {
  'device-text': 'v2.assistant.state.readyText',
  'device-translation': 'v2.assistant.state.readyTranslation',
  hub: 'v2.assistant.state.hubAvailable',
}

/** i18n key of the state word; `null` only for `unknown`. */
export function assistantStateKey(row: AssistantStatusRow, availability: AiAvailability): string | null {
  switch (availability.state) {
    case 'unknown':
      return null
    case 'available':
      return AVAILABLE_KEYS[row]
    case 'consent-needed':
      return 'v2.assistant.state.consentNeeded'
    case 'preparing':
      return 'v2.assistant.state.preparing'
    case 'unavailable':
      switch (availability.reason) {
        case 'not-supported':
          return 'v2.assistant.state.notSupported'
        case 'device-not-eligible':
          return 'v2.assistant.state.deviceNotEligible'
        case 'system-setting-off':
          return 'v2.assistant.state.systemSettingOff'
        case 'language-not-supported':
          return 'v2.assistant.state.languageNotSupported'
        case 'language-missing':
          return 'v2.assistant.state.languageMissing'
        case 'hub-not-configured':
          return 'v2.assistant.state.hubNotConfigured'
        case 'hub-not-permitted':
          return 'v2.assistant.state.hubNotPermitted'
        case 'hub-session-renewing':
          return 'v2.assistant.state.hubSessionRenewing'
        case 'hub-unreachable':
          return 'v2.assistant.state.hubUnreachable'
        case 'images-not-supported':
          return 'v2.assistant.state.imagesNotSupported'
        case 'model-not-available':
          return 'v2.assistant.state.modelNotAvailable'
        case 'excluded-by-choice':
          return 'v2.assistant.state.excludedByChoice'
        case 'switched-off':
          return 'v2.assistant.state.switchedOff'
      }
  }
}

/** Where the hub's answer comes from, once the hub said so; `null` while it has not, or cannot. */
function hubReach(availability: AiAvailability): AiReach | null {
  return availability.state === 'available' || availability.state === 'consent-needed' ? availability.reach : null
}

/** i18n key of the line under "Your hub": its own model, or an online service behind it. */
export function assistantHubHintKey(availability: AiAvailability): string | null {
  switch (hubReach(availability)) {
    case 'hub-local':
      return 'v2.assistant.rowHubLocalHint'
    case 'hub-cloud':
      return 'v2.assistant.rowHubCloudHint'
    case 'device':
    case null:
      return null
  }
}
