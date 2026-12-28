/**
 * kit-ai-chat-pick — the id an app keeps for who answers a conversation (planning#1665), read back. Pure.
 *
 * - `device`: this device. `hub`: the hub with whatever model it uses for a chat, which is all an older hub says.
 *   `hub:<id>`: one model of the hub, by the hub's own id. An app keeps the id and never reads it.
 * - A pick narrows, it never widens: the person's own choice of where the assistant works is applied first
 *   (`kit-ai-choice.ts`).
 * - One pick per ability, and one run has one model: a conversation with a photo in ANY turn follows the pick for
 *   `pictures`, every other one the pick for `chat`. The other pick is not looked at.
 * - A hub that lists no models has nothing to pick per ability: there the pick for `chat` holds for the photos too.
 * - A picked model is looked for by its id and by nothing else. One that is gone is said to be gone; the hub's
 *   default never answers in its place.
 */
import type { AiChatDestination } from './kit-ai-consent.js'
import type { AiChatModels, AiHubChat, AiHubEngineStatus } from './kit-ai-engine.js'
import { oneOf } from './kit-ai-parse.js'
import type { AiAbilityPicks } from './kit-ai-types.js'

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

type PickedAbility = keyof AiAbilityPicks
const isPicked = oneOf<PickedAbility>({ chat: true, pictures: true })

/**
 * Who the picks of an app name for one ability. `undefined`: nobody, it is automatic. `null`: a pick nobody here can
 * serve, also when the picks name an ability that cannot be picked: a person's choice is never left out in silence.
 */
function parseAiPick(picks: unknown, ability: PickedAbility): AiChatPick | null | undefined {
  if (picks === undefined) return undefined
  if (typeof picks !== 'object' || picks === null) return null
  const named = Object.entries(picks).filter(([, id]) => id !== undefined && id !== AI_AUTO)
  if (named.some(([other]) => !isPicked(other))) return null
  const id = named.find(([other]) => other === ability)?.[1]
  return id === undefined ? undefined : parseAiChatPick(id)
}

/** The hub answered, and lists no models: an older one, with one pick for a whole conversation, photos included. */
const listsNone = (hub: AiHubEngineStatus | null): boolean => hub?.state === 'ready' && (hub.chat === null || hub.chat.models.length === 0)

/** Who the app named for this conversation: the pick for `pictures` when it has a photo, the one for `chat` when not. */
export function aiPickFor(picks: unknown, withPhoto: boolean, hub: AiHubEngineStatus | null): AiChatPick | null | undefined {
  if (!withPhoto) return parseAiPick(picks, 'chat')
  const forPhotos = parseAiPick(picks, 'pictures')
  return forPhotos === undefined && listsNone(hub) ? parseAiPick(picks, 'chat') : forPhotos
}

const modelOf = (pick: AiChatPick | null | undefined): string | null => (pick?.place === 'hub' ? pick.model : null)

/** The hub's models the picks name, for a request without photos and for one with them. */
export const aiHubModelsOf = (picks: unknown): AiChatModels => ({ text: modelOf(parseAiPick(picks, 'chat')), images: modelOf(parseAiPick(picks, 'pictures')) })

/**
 * The offer as it is for one model of the hub. `null`: the hub does not list that model, or not for a chat. One picked
 * for photos that cannot look at them is there, without photos: that is another thing to tell the person.
 */
export function hubChatFor(chat: AiHubChat, model: string | null, withPhoto: boolean): AiHubChat | null {
  if (model === null) return chat
  const found = chat.models.find((candidate) => candidate.id === model && (withPhoto || candidate.abilities.includes('chat')))
  return found === undefined ? null : { ...chat, limits: found.limits, text: found.text, images: found.images }
}

/**
 * Where a conversation goes on the hub once its photos were left out: to the pick for `chat`. `null`: not to the hub,
 * or to a model that is gone.
 */
export function hubTextWithoutPhotos(chat: AiHubChat, picks: unknown): AiChatDestination | null {
  const pick = parseAiPick(picks, 'chat')
  if (pick === undefined) return chat.text
  return pick === null || pick.place === 'device' ? null : (hubChatFor(chat, pick.model, false)?.text ?? null)
}
