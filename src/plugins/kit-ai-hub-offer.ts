/**
 * kit-ai-hub-offer — what the hub says about chat in its availability (planning#1563), read field by field. Pure.
 *
 * A hub without the field is an older one and serves no chat. An offer that is not of this shape is taken the same
 * way, and the rest of that hub still works.
 */
import type { AiChatDestination } from './kit-ai-consent.js'
import type { AiHubChat, AiHubReach } from './kit-ai-engine.js'
import { field } from './kit-ai-parse.js'
import type { AiLimits } from './kit-ai-types.js'

/** The one kind of photo that is sent. */
export const HUB_CHAT_PHOTO_TYPE = 'image/jpeg'

export const isAiHubReach = (value: unknown): value is AiHubReach => value === 'hub-local' || value === 'hub-cloud'

const atLeastOne = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value >= 1

/** A longer word is not the name of a kind of provider, and would push the rest of the sheet away. */
const PROVIDER_CHARS = 40

/** The kind of provider, as a person reads it on the sheet. `null` when there is none to show: the chat works without. */
function parseProvider(value: unknown): string | null {
  const provider = typeof value === 'string' ? value.trim() : ''
  return provider !== '' && provider.length <= PROVIDER_CHARS && !/\p{Cc}/u.test(provider) ? provider : null
}

/** Where the hub would send a chat, with (`images`) or without photos. */
export function parseDestination(value: unknown, images: boolean): AiChatDestination | null {
  const reach = field(value, 'reach')
  const destinationId = field(value, 'destinationId')
  if (!isAiHubReach(reach) || typeof destinationId !== 'string' || destinationId === '') return null
  return { destinationId, reach, images, provider: parseProvider(field(value, 'provider')) }
}

/** `null` for a hub that takes no photos, whatever its reason, and for an offer this build cannot use. */
function parsePhotos(value: unknown): AiHubChat['images'] {
  const destination = parseDestination(value, true)
  const maxPerRun = field(value, 'maxPerRun')
  const maxBytes = field(value, 'maxBytes')
  const maxTotalBytes = field(value, 'maxTotalBytes')
  const types = field(value, 'mimeTypes')
  if (destination === null || !atLeastOne(maxPerRun) || !atLeastOne(maxBytes) || !atLeastOne(maxTotalBytes)) return null
  if (!Array.isArray(types) || !types.includes(HUB_CHAT_PHOTO_TYPE)) return null
  return { destination, ability: { maxPerRun, maxBytes }, maxTotalBytes }
}

/** What the hub says about chat in its availability. `null`: it serves none. */
export function parseHubChat(value: unknown, hub: AiLimits): AiHubChat | null {
  const maxTurns = field(value, 'maxTurns')
  const maxTotalChars = field(value, 'maxTotalChars')
  const maxOutputChars = field(value, 'maxOutputChars')
  const text = parseDestination(field(value, 'text'), false)
  if (text === null || !atLeastOne(maxTurns) || !atLeastOne(maxTotalChars) || !atLeastOne(maxOutputChars)) return null
  return {
    limits: { contextTokens: hub.contextTokens, maxInputChars: maxTotalChars, maxOutputChars, maxBatch: 1 },
    maxTurns,
    text,
    images: parsePhotos(field(value, 'images')),
  }
}
