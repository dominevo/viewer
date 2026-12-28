/**
 * kit-ai-revision — the number an app watches to know that an answer of `availability` may have changed
 * (planning#1520).
 *
 * It rises when one of the shell's facts changed: an engine's status (a download ended, the hub connected, dropped
 * or changed its profile), the stored consent, the person's switch for the app, the person's engine choice. It
 * does not rise when the facts were rebuilt and say the same thing: the comparison is on a signature of their
 * content, never on object identity or on the order engines and reaches are listed in.
 */
import type { AiConsentState } from './kit-ai-consent.js'
import type { AiConsentItem } from './kit-ai-consent-items.js'
import type { AiShellFacts } from './kit-ai-choice.js'
import type { AiEngineSnapshot, AiHubCandidate, AiHubChat, AiHubChatPhotos } from './kit-ai-engine.js'
import type { AiLimits } from './kit-ai-types.js'

export interface AiRevision {
  readonly revision: number
  /** The facts the number stands for. */
  readonly signature: string
}

export const AI_REVISION_START: AiRevision = { revision: 0, signature: '' }

type Part = string | number | boolean | null | readonly Part[]

const destinationParts = (one: AiHubCandidate): Part => [one.destinationId, one.reach, one.provider, one.usesYourData, one.owner, one.resting, one.restingUntil]

const limitParts = (limits: AiLimits): Part => [limits.contextTokens, limits.maxInputChars, limits.maxOutputChars, limits.maxBatch]
const photoParts = (images: AiHubChatPhotos | null): Part =>
  images === null ? null : [destinationParts(images.destination), images.ability.maxPerRun, images.ability.maxBytes, images.maxTotalBytes]

function chatParts(chat: AiHubChat | null): Part {
  if (chat === null) return null
  const { limits, images } = chat
  return [
    [limitParts(limits), chat.maxTurns],
    // In the hub's order: the first that is available answers.
    chat.text.map(destinationParts),
    photoParts(images),
    chat.takesExt,
    // In the hub's order: it is the order of the list a person sees.
    chat.models.map((model): Part => [model.id, model.label, [...model.abilities], [...model.features], limitParts(model.limits), destinationParts(model.text), photoParts(model.images)]),
  ]
}

function statusParts(status: AiEngineSnapshot['status']): Part {
  if (status.state === 'unavailable') return [status.state, status.reason]
  if (status.state !== 'ready') return [status.state]
  const { limits, capabilities } = status
  return [
    status.state,
    status.reach,
    limitParts(limits),
    [capabilities.structured, capabilities.incremental, capabilities.offline, capabilities.images === null ? null : [capabilities.images.maxPerRun, capabilities.images.maxBytes]],
    status.oneRunAtATime,
    status.languages === null ? null : status.languages.map((language) => `${language.tag.toLowerCase()}:${language.state}`).sort(),
    status.reach === 'device' ? null : chatParts(status.chat),
  ]
}

function itemParts(item: AiConsentItem): Part {
  if (typeof item === 'string') return item
  switch (item.kind) {
    case 'home':
      return [item.kind, item.images]
    case 'online':
      return [item.kind, item.destinationId, item.usesYourData]
    case 'photo':
      return [item.kind, item.conversation, item.photo, item.destinationId, item.usesYourData]
    case 'conversation':
      return [item.kind, item.conversation, item.away]
  }
}

function consentParts(consent: AiConsentState): Part {
  const granted = consent.granted.map((item) => JSON.stringify(itemParts(item))).sort()
  return consent.loaded ? granted : [consent.read, granted]
}

export function aiFactsSignature(facts: AiShellFacts): string {
  const engines = [...facts.engines]
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((engine): Part => [engine.id, [...engine.tasks].sort(), statusParts(engine.status)])
  const parts: Part = [facts.enabled, facts.engineChoice, consentParts(facts.consent), engines]
  return JSON.stringify(parts)
}

/** The same object when nothing changed. */
export function advanceAiRevision(previous: AiRevision, facts: AiShellFacts): AiRevision {
  const signature = aiFactsSignature(facts)
  return signature === previous.signature ? previous : { revision: previous.revision + 1, signature }
}
