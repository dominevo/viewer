/**
 * kit-ai-revision — the number an app watches to know that an answer of `availability` may have changed
 * (planning#1520).
 *
 * It rises when one of the shell's facts changed: an engine's status (a download ended, the hub connected, dropped
 * or changed its profile), the stored consent, the person's switch for the app, the person's engine choice. It
 * does not rise when the facts were rebuilt and say the same thing: the comparison is on a signature of their
 * content, never on object identity or on the order engines and reaches are listed in.
 */
import { AI_REACH_WIDTH, type AiConsentState } from './kit-ai-consent.js'
import type { AiShellFacts } from './kit-ai-choice.js'
import type { AiEngineSnapshot } from './kit-ai-engine.js'

export interface AiRevision {
  readonly revision: number
  /** The facts the number stands for. */
  readonly signature: string
}

export const AI_REVISION_START: AiRevision = { revision: 0, signature: '' }

type Part = string | number | boolean | null | readonly Part[]

function statusParts(status: AiEngineSnapshot['status']): Part {
  if (status.state === 'unavailable') return [status.state, status.reason]
  if (status.state !== 'ready') return [status.state]
  const { limits, capabilities } = status
  return [
    status.state,
    status.reach,
    [limits.contextTokens, limits.maxInputChars, limits.maxOutputChars, limits.maxBatch],
    [capabilities.structured, capabilities.incremental, capabilities.offline, capabilities.images === null ? null : [capabilities.images.maxPerRun, capabilities.images.maxBytes]],
    status.oneRunAtATime,
    status.languages === null ? null : status.languages.map((language) => `${language.tag.toLowerCase()}:${language.state}`).sort(),
  ]
}

function consentParts(consent: AiConsentState): Part {
  const granted = [...consent.granted].sort((a, b) => AI_REACH_WIDTH[a] - AI_REACH_WIDTH[b])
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
