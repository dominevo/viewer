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
}

export interface AssistantNoticeText {
  readonly textKey: string
  readonly action: AssistantNoticeAction | null
}

export const ASSISTANT_NOTICE_ACTION_KEYS: Readonly<Record<AssistantNoticeAction, string>> = {
  'how-to-download': 'v2.assistant.notice.howToDownload',
  'open-settings': 'v2.assistant.notice.openSettings',
}

const say = (textKey: string, action: AssistantNoticeAction | null = null): AssistantNoticeText => ({ textKey, action })

export function assistantNoticeText(cause: AssistantNoticeCause, facts: AssistantNoticeFacts): AssistantNoticeText {
  if (cause.state === 'preparing') return say('v2.assistant.notice.preparing')
  switch (cause.reason) {
    case 'not-supported':
      return say(facts.hubChosen ? 'v2.assistant.notice.notSupportedHub' : 'v2.assistant.notice.notSupported')
    case 'device-not-eligible':
      return say('v2.assistant.notice.deviceNotEligible')
    case 'system-setting-off':
      return say('v2.assistant.notice.systemSettingOff')
    case 'language-not-supported':
      return say('v2.assistant.notice.languageNotSupported')
    case 'language-missing':
      return say(facts.languageNamed ? 'v2.assistant.notice.languageMissing' : 'v2.assistant.notice.languageMissingUnnamed', 'how-to-download')
    case 'hub-not-configured':
      return say(facts.hubChosen ? 'v2.assistant.notice.hubNotConfiguredHub' : 'v2.assistant.notice.hubNotConfigured')
    case 'hub-not-permitted':
      return say('v2.assistant.notice.hubNotPermitted')
    case 'hub-unreachable':
      return say('v2.assistant.notice.hubUnreachable')
    case 'excluded-by-choice':
      return say('v2.assistant.notice.excludedByChoice', 'open-settings')
    case 'switched-off':
      return say('v2.assistant.notice.switchedOff', 'open-settings')
  }
}
