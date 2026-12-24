/**
 * kit-ai-hub-offer — what the hub says about chat in its availability (planning#1563), read field by field. Pure.
 *
 * A hub without the field is an older one and serves no chat. An offer that is not of this shape is taken the same
 * way, and the rest of that hub still works.
 */
import type { AiChatGrant } from './kit-ai-consent.js'
import type { AiHubChat, AiHubReach } from './kit-ai-engine.js'
import { field } from './kit-ai-parse.js'
import type { AiLimits } from './kit-ai-types.js'

/** The one kind of photo that is sent. */
export const HUB_CHAT_PHOTO_TYPE = 'image/jpeg'

export const isAiHubReach = (value: unknown): value is AiHubReach => value === 'hub-local' || value === 'hub-cloud'

const atLeastOne = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value >= 1

/** Where the hub would send a chat, with (`images`) or without photos. */
export function parseDestination(value: unknown, images: boolean): AiChatGrant | null {
  const reach = field(value, 'reach')
  const destinationId = field(value, 'destinationId')
  return isAiHubReach(reach) && typeof destinationId === 'string' && destinationId !== '' ? { destinationId, reach, images } : null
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
