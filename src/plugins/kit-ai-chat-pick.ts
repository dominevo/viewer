/**
 * kit-ai-chat-pick — the id an app keeps for who answers a conversation (planning#1665), read back. Pure.
 *
 * - `device`: this device. Any other id is the hub's own for one of its models, the same as in the hub's `getChoices`:
 *   an app may hand over what it read there, also when that model is gone since. An app never reads an id.
 * - A pick narrows, it never widens: the person's own choice of where the assistant works is applied first
 *   (`kit-ai-choice.ts`).
 * - A photo in ANY turn goes to the picked model when it can look at photos. When it cannot, the hub's own for photos
 *   answers and no model is named: that is no replacement of the pick, whose texts nobody else gets.
 * - A picked model is looked for by its id and by nothing else. One that is gone is said to be gone; nobody ever
 *   answers in its place.
 */
import type { AiHubChat } from './kit-ai-engine.js'
import type { AiAbilityPicks } from './kit-ai-types.js'

export interface AiDevicePick {
  readonly place: 'device'
}
export interface AiHubPick {
  readonly place: 'hub'
  readonly model: string
}
export type AiChatPick = AiDevicePick | AiHubPick

export const AI_DEVICE_CHOICE = 'device'
/** The value that names nobody: the ability stays automatic. */
export const AI_AUTO = 'auto'
/** As much as the hub takes of the id of a model. */
export const AI_MODEL_ID_CHARS = 200

/** `null`: it can be no model's. One the hub does not list is found out by the hub's offer (`hubChatFor`). */
export function parseAiChatPick(id: unknown): AiChatPick | null {
  if (id === AI_DEVICE_CHOICE) return { place: 'device' }
  return typeof id === 'string' && id !== '' && id.length <= AI_MODEL_ID_CHARS ? { place: 'hub', model: id } : null
}

const PICKED: keyof AiAbilityPicks = 'chat'

/**
 * Who an app named for its conversation. `undefined`: nobody, it is automatic. `null`: a pick nobody here can serve,
 * also when it names an ability that cannot be picked: a person's choice is never left out in silence.
 */
export function aiPickOf(picks: unknown): AiChatPick | null | undefined {
  if (picks === undefined) return undefined
  if (typeof picks !== 'object' || picks === null) return null
  const named = Object.entries(picks).filter(([, id]) => id !== undefined && id !== AI_AUTO)
  if (named.some(([ability]) => ability !== PICKED)) return null
  const id = named[0]?.[1]
  return id === undefined ? undefined : parseAiChatPick(id)
}

/** The hub's model that was picked; `null` where nobody was, or this device. */
export function aiHubModelOf(picks: unknown): string | null {
  const pick = aiPickOf(picks)
  return pick?.place === 'hub' ? pick.model : null
}

/** What of the hub's offer serves one request. */
export interface AiHubServing extends AiHubChat {
  /** The model the request names. `null`: none, the hub takes whom its offer says. */
  readonly model: string | null
}

/** The offer as it is for the picked model. `null`: the hub does not list it. */
export function hubChatFor(chat: AiHubChat, model: string | null, withPhoto: boolean): AiHubServing | null {
  if (model === null) return { ...chat, model: null }
  const found = chat.models.find((candidate) => candidate.id === model)
  if (found === undefined) return null
  const text = [found.text]
  if (withPhoto && found.images === null) return { ...chat, text, model: null }
  return { ...chat, limits: found.limits, text, images: found.images, model: found.id }
}
