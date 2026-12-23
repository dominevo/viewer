/**
 * assistant-consent-model — the words of the sheet that asks before a text leaves the device (planning#1520), pure.
 *
 * Two versions: the text goes to the hub, or to the hub and from there to an online service. The opening sentence
 * ("this phone cannot do it on its own") is true only when the shell fell back to the hub: a person who picked the
 * hub themselves is not told their device cannot.
 */
import type { AiEngineChoice, AiReach } from '../plugins/kit-ai-types.js'

/** The reaches a person is asked about: a text that stays on the device asks nothing. */
export type AssistantConsentReach = Exclude<AiReach, 'device'>

export interface AssistantConsentText {
  readonly titleKey: string
  /** `null`: the sentence would be false, and is left out. */
  readonly leadKey: string | null
  readonly bodyKey: string
  readonly logKey: string
}

export function assistantConsentText(reach: AssistantConsentReach, engineChoice: AiEngineChoice): AssistantConsentText {
  const leadKey = engineChoice === 'hub' ? null : 'v2.assistant.consent.lead'
  switch (reach) {
    case 'hub-local':
      return { titleKey: 'v2.assistant.consent.hubTitle', leadKey, bodyKey: 'v2.assistant.consent.hubBody', logKey: 'v2.assistant.consent.hubLog' }
    case 'hub-cloud':
      return { titleKey: 'v2.assistant.consent.cloudTitle', leadKey, bodyKey: 'v2.assistant.consent.cloudBody', logKey: 'v2.assistant.consent.cloudLog' }
  }
}
