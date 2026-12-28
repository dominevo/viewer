/**
 * kit-ai-chat-pick — the id an app keeps for who answers a conversation (planning#1665), read back. Pure.
 *
 * - `device`: this device. `hub`: the hub with whatever model it uses for a chat, which is all an older hub says.
 *   `hub:<id>`: one model of the hub, by the hub's own id. An app keeps the id and never reads it.
 * - A pick narrows, it never widens: the person's own choice of where the assistant works is applied first
 *   (`kit-ai-choice.ts`).
 * - A picked model is looked for by its id and by nothing else. One that is gone is said to be gone; the hub's
 *   default never answers in its place.
 */
import type { AiHubChat } from './kit-ai-engine.js'
import { field } from './kit-ai-parse.js'

export interface AiDevicePick {
  readonly place: 'device'
}
export interface AiHubPick {
  readonly place: 'hub'
  /** `null`: the model the hub uses by itself. */
  readonly model: string | null
}
export type AiChatPick = AiDevicePick | AiHubPick

export const AI_DEVICE_CHOICE = 'device'
export const AI_HUB_CHOICE = 'hub'
const MODEL_PREFIX = `${AI_HUB_CHOICE}:`

export const aiHubModelChoice = (model: string): string => `${MODEL_PREFIX}${model}`

/** `null`: no id this build makes. */
export function parseAiChatPick(id: unknown): AiChatPick | null {
  if (id === AI_DEVICE_CHOICE) return { place: 'device' }
  if (id === AI_HUB_CHOICE) return { place: 'hub', model: null }
  if (typeof id !== 'string' || !id.startsWith(MODEL_PREFIX) || id.length === MODEL_PREFIX.length) return null
  return { place: 'hub', model: id.slice(MODEL_PREFIX.length) }
}

/** The value that names nobody: the ability stays automatic. */
export const AI_AUTO = 'auto'

/**
 * Who the picks of an app name for a chat. `undefined`: nobody, it is automatic. `null`: a pick nobody here can serve,
 * also one for an ability that cannot be picked yet: a person's choice is never left out in silence.
 */
export function parseAiPicks(picks: unknown): AiChatPick | null | undefined {
  if (picks === undefined) return undefined
  if (typeof picks !== 'object' || picks === null) return null
  const named = Object.entries(picks).filter(([, id]) => id !== undefined && id !== AI_AUTO)
  if (named.some(([ability]) => ability !== 'chat')) return null
  return named.length === 0 ? undefined : parseAiChatPick(field(picks, 'chat'))
}

/** The offer as it is for one model of the hub. `null`: the hub does not list that model, or not for a chat. */
export function hubChatFor(chat: AiHubChat, model: string | null): AiHubChat | null {
  if (model === null) return chat
  const found = chat.models.find((candidate) => candidate.id === model && candidate.abilities.includes('chat'))
  return found === undefined ? null : { ...chat, limits: found.limits, text: found.text, images: found.images }
}
