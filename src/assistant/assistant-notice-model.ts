/**
 * assistant-notice-model — what the notice row says in place of an app's button (planning#1520), pure.
 *
 * One text per reason of the contract (`AiUnavailableReason`) and one for "still preparing". The switch is exhaustive
 * by type: a reason added to the contract does not compile until it has a text. Two reasons carry an action the
 * person can take; the action is drawn only when the app gives its callback.
 */
import type { AiPreparing, AiUnavailable } from '../plugins/kit-ai-types.js'

/** What the row stands for: nothing can run, or a model or a language is still downloading. */
export type AssistantNoticeCause = AiPreparing | AiUnavailable

export type AssistantNoticeAction = 'how-to-download' | 'open-settings'

export interface AssistantNoticeFacts {
  /** The person picked "Your hub" themselves: this device was never asked, so a text must not speak for it. */
  readonly hubChosen: boolean
  /** The app named the language that is missing. */
  readonly languageNamed: boolean
  /**
   * The hub was never a candidate: the person picked "Only this device" (`by-choice`, which the settings can change)
   * or the app asked for a text that must not leave the device (`by-app`, which nothing here can change).
   */
  readonly deviceOnly: AssistantDeviceOnly | null
}

export type AssistantDeviceOnly = 'by-choice' | 'by-app'

export interface AssistantNoticeText {
  readonly textKey: string
  readonly action: AssistantNoticeAction | null
  /** The action's label; null exactly when there is no action. */
  readonly actionKey: string | null
}

/** The download help points at the named language, or at "a language" when the app named none (the two differ in gender in some languages). */
export const ASSISTANT_NOTICE_ACTION_KEYS = {
  'how-to-download': 'v2.assistant.notice.howToDownload',
  'how-to-download-unnamed': 'v2.assistant.notice.howToDownloadUnnamed',
  'open-settings': 'v2.assistant.notice.openSettings',
} as const

const say = (textKey: string): AssistantNoticeText => ({ textKey, action: null, actionKey: null })
const offer = (textKey: string, action: AssistantNoticeAction, actionKey: string): AssistantNoticeText => ({ textKey, action, actionKey })
const openSettings = (textKey: string): AssistantNoticeText => offer(textKey, 'open-settings', ASSISTANT_NOTICE_ACTION_KEYS['open-settings'])

function notSupported(facts: AssistantNoticeFacts): AssistantNoticeText {
  if (facts.hubChosen) return say('v2.assistant.notice.notSupportedHub')
  switch (facts.deviceOnly) {
    case 'by-choice':
      return openSettings('v2.assistant.notice.notSupportedDevice')
    case 'by-app':
      return say('v2.assistant.notice.notSupportedDevice')
    case null:
      return say('v2.assistant.notice.notSupported')
  }
}

/**
 * The chat has a photo. No way to the settings, also for "Only this device": while that is the choice the hub is
 * asked nothing, so nobody knows whether it could look at photos, and the button might lead to nothing.
 */
function imagesNotSupported(facts: AssistantNoticeFacts): AssistantNoticeText {
  if (facts.hubChosen) return say('v2.assistant.notice.imagesNotSupportedHub')
  return say(facts.deviceOnly === null ? 'v2.assistant.notice.imagesNotSupported' : 'v2.assistant.notice.imagesNotSupportedDevice')
}

export function assistantNoticeText(cause: AssistantNoticeCause, facts: AssistantNoticeFacts): AssistantNoticeText {
  if (cause.state === 'preparing') return say('v2.assistant.notice.preparing')
  switch (cause.reason) {
    case 'not-supported':
      return notSupported(facts)
    case 'device-not-eligible':
      return say('v2.assistant.notice.deviceNotEligible')
    case 'system-setting-off':
      return say('v2.assistant.notice.systemSettingOff')
    case 'language-not-supported':
      return say('v2.assistant.notice.languageNotSupported')
    case 'language-missing':
      return facts.languageNamed
        ? offer('v2.assistant.notice.languageMissing', 'how-to-download', ASSISTANT_NOTICE_ACTION_KEYS['how-to-download'])
        : offer('v2.assistant.notice.languageMissingUnnamed', 'how-to-download', ASSISTANT_NOTICE_ACTION_KEYS['how-to-download-unnamed'])
    case 'hub-not-configured':
      return say(facts.hubChosen ? 'v2.assistant.notice.hubNotConfiguredHub' : 'v2.assistant.notice.hubNotConfigured')
    case 'hub-not-permitted':
      return say('v2.assistant.notice.hubNotPermitted')
    case 'hub-session-renewing':
      return say('v2.assistant.notice.hubSessionRenewing')
    case 'hub-unreachable':
      return say('v2.assistant.notice.hubUnreachable')
    case 'images-not-supported':
      return imagesNotSupported(facts)
    case 'model-not-available':
      return say('v2.assistant.notice.modelNotAvailable')
    case 'excluded-by-choice':
      return openSettings('v2.assistant.notice.excludedByChoice')
    case 'switched-off':
      return openSettings('v2.assistant.notice.switchedOff')
  }
}
