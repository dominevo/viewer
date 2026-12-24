/**
 * assistant-consent-model — the words of the sheet that asks before a text leaves the device (planning#1520), pure.
 *
 * Two destinations: the hub, or the hub and from there an online service. Each has a version for a chat with photos,
 * which names the photos everywhere the text is named: a person who agrees to it agrees to both. The opening sentence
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

export function assistantConsentText(reach: AssistantConsentReach, engineChoice: AiEngineChoice, photos: boolean): AssistantConsentText {
  const leadKey = engineChoice === 'hub' ? null : 'v2.assistant.consent.lead'
  switch (reach) {
    case 'hub-local':
      if (photos) return { titleKey: 'v2.assistant.consent.hubPhotosTitle', leadKey, bodyKey: 'v2.assistant.consent.hubPhotosBody', logKey: 'v2.assistant.consent.hubPhotosLog' }
      return { titleKey: 'v2.assistant.consent.hubTitle', leadKey, bodyKey: 'v2.assistant.consent.hubBody', logKey: 'v2.assistant.consent.hubLog' }
    case 'hub-cloud':
      if (photos) return { titleKey: 'v2.assistant.consent.cloudPhotosTitle', leadKey, bodyKey: 'v2.assistant.consent.cloudPhotosBody', logKey: 'v2.assistant.consent.cloudPhotosLog' }
      return { titleKey: 'v2.assistant.consent.cloudTitle', leadKey, bodyKey: 'v2.assistant.consent.cloudBody', logKey: 'v2.assistant.consent.cloudLog' }
  }
}
