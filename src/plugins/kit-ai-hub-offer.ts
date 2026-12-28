/**
 * kit-ai-hub-offer — what the hub says about chat in its availability (planning#1563), read field by field. Pure.
 *
 * A hub without the field is an older one and serves no chat. An offer that is not of this shape is taken the same
 * way, and the rest of that hub still works.
 *
 * The models a person may pick from (planning#1665) are read one by one: one this build cannot read is left out, and
 * a hub that lists none it can read is taken as one that lists none.
 */
import type { AiChatDestination } from './kit-ai-consent.js'
import type { AiHubChat, AiHubChatModel, AiHubChatPhotos, AiHubModelName, AiHubReach } from './kit-ai-engine.js'
import { field, oneOf } from './kit-ai-parse.js'
import type { AiAbility, AiLimits } from './kit-ai-types.js'

/** The one kind of photo that is sent. */
export const HUB_CHAT_PHOTO_TYPE = 'image/jpeg'

export const isAiHubReach = (value: unknown): value is AiHubReach => value === 'hub-local' || value === 'hub-cloud'

const atLeastOne = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value >= 1

/** A longer word is not the name of a kind of provider, and would push the rest of the sheet away. */
const PROVIDER_CHARS = 40

const LABEL_CHARS = 60
/** As much as the hub takes of a destination, which it is sent back in the same way. */
const ID_CHARS = 200
const MODELS = 50
const FEATURES = 32
const FEATURE = /^[a-z][a-z0-9-]{0,39}$/

/** One line a person can read. `null`: it is not one. */
function parseLine(value: unknown, chars: number): string | null {
  const line = typeof value === 'string' ? value.trim() : ''
  return line !== '' && line.length <= chars && !/\p{Cc}/u.test(line) ? line : null
}

/** The kind of provider, as a person reads it on the sheet. `null` when there is none to show: the chat works without. */
const parseProvider = (value: unknown): string | null => parseLine(value, PROVIDER_CHARS)

/** Where the hub would send a chat, with (`images`) or without photos. */
export function parseDestination(value: unknown, images: boolean): AiChatDestination | null {
  const reach = field(value, 'reach')
  const destinationId = field(value, 'destinationId')
  if (!isAiHubReach(reach) || typeof destinationId !== 'string' || destinationId === '') return null
  return { destinationId, reach, images, provider: parseProvider(field(value, 'provider')) }
}

/** `null` for a hub that takes no photos, whatever its reason, and for an offer this build cannot use. */
function parsePhotos(value: unknown, destination: AiChatDestination | null): AiHubChatPhotos | null {
  const maxPerRun = field(value, 'maxPerRun')
  const maxBytes = field(value, 'maxBytes')
  const maxTotalBytes = field(value, 'maxTotalBytes')
  const types = field(value, 'mimeTypes')
  if (destination === null || !atLeastOne(maxPerRun) || !atLeastOne(maxBytes) || !atLeastOne(maxTotalBytes)) return null
  if (!Array.isArray(types) || !types.includes(HUB_CHAT_PHOTO_TYPE)) return null
  return { destination, ability: { maxPerRun, maxBytes }, maxTotalBytes }
}

const isAbility = oneOf<AiAbility>({ chat: true, pictures: true, talk: true, read: true })

/** What the model may be used for. A word of a later hub is left out: nobody here could serve it. */
const parseAbilities = (value: unknown): readonly AiAbility[] => (Array.isArray(value) ? [...new Set(value.filter(isAbility))] : [])

/** `null`: no name a person could read, or no id. */
export function parseHubModelName(value: unknown): AiHubModelName | null {
  const id = field(value, 'id')
  const label = parseLine(field(value, 'label'), LABEL_CHARS)
  return typeof id !== 'string' || id === '' || id.length > ID_CHARS || label === null ? null : { id, label }
}

/** The hub's words, each once. The shell acts on none: the app that comes with the hub reads them. */
function parseFeatures(value: unknown): readonly string[] {
  const words = Array.isArray(value) ? value.filter((word): word is string => typeof word === 'string' && FEATURE.test(word)) : []
  return [...new Set(words)].slice(0, FEATURES)
}

/** `null`: not a model this build can offer. `chat`: what holds for a model that says nothing of its own. */
function parseModel(value: unknown, chat: AiLimits): AiHubChatModel | null {
  const name = parseHubModelName(value)
  const text = parseDestination(value, false)
  if (name === null || text === null) return null
  const abilities = parseAbilities(field(value, 'abilities'))
  const contextTokens = field(value, 'contextTokens')
  const maxTotalChars = field(value, 'maxTotalChars')
  const maxOutputChars = field(value, 'maxOutputChars')
  return {
    ...name,
    abilities,
    features: parseFeatures(field(value, 'features')),
    limits: {
      contextTokens: atLeastOne(contextTokens) ? contextTokens : null,
      maxInputChars: atLeastOne(maxTotalChars) ? maxTotalChars : chat.maxInputChars,
      maxOutputChars: atLeastOne(maxOutputChars) ? maxOutputChars : chat.maxOutputChars,
      maxBatch: 1,
    },
    text,
    images: abilities.includes('pictures') ? parsePhotos(field(value, 'images'), { ...text, images: true }) : null,
  }
}

function parseModels(value: unknown, chat: AiLimits): readonly AiHubChatModel[] {
  if (!Array.isArray(value)) return []
  const models = value.slice(0, MODELS).flatMap((entry) => parseModel(entry, chat) ?? [])
  return models.filter((model, index) => models.findIndex((other) => other.id === model.id) === index)
}

/** What the hub says about chat in its availability. `null`: it serves none. */
export function parseHubChat(value: unknown, hub: AiLimits): AiHubChat | null {
  const maxTurns = field(value, 'maxTurns')
  const maxTotalChars = field(value, 'maxTotalChars')
  const maxOutputChars = field(value, 'maxOutputChars')
  const text = parseDestination(field(value, 'text'), false)
  if (text === null || !atLeastOne(maxTurns) || !atLeastOne(maxTotalChars) || !atLeastOne(maxOutputChars)) return null
  const limits: AiLimits = { contextTokens: hub.contextTokens, maxInputChars: maxTotalChars, maxOutputChars, maxBatch: 1 }
  const images = field(value, 'images')
  return {
    limits,
    maxTurns,
    text,
    images: parsePhotos(images, parseDestination(images, true)),
    models: parseModels(field(value, 'models'), limits),
    takesExt: field(value, 'ext') === true,
  }
}
