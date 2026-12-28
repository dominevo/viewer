/**
 * kit-ai-hub-offer — what the hub says about chat in its availability (planning#1563), read field by field. Pure.
 *
 * Who may answer is a LIST, and that is the only form read: a hub that says nothing of chat, names one destination in
 * its place, or lists nobody serves no chat, and the rest of that hub still works.
 *
 * The members of the list and the models a person may pick (planning#1665) are read one by one, and one this build
 * cannot read whole is left out. Nothing is guessed for it: a member the sheet cannot describe is never agreed to, and
 * the hub stops before it.
 */
import { AI_AUTO, AI_DEVICE_CHOICE } from './kit-ai-chat-pick.js'
import type { AiHubCandidate, AiHubChat, AiHubChatModel, AiHubChatPhotos, AiHubHomeCandidate, AiHubModelName, AiHubReach } from './kit-ai-engine.js'
import { field, oneOf } from './kit-ai-parse.js'
import type { AiAbility, AiLimits, AiOwner } from './kit-ai-types.js'

/** The one kind of photo that is sent. */
export const HUB_CHAT_PHOTO_TYPE = 'image/jpeg'

export const isAiHubReach = (value: unknown): value is AiHubReach => value === 'hub-local' || value === 'hub-cloud'

/** The furthest any of them is. */
export const hubReachOf = (destinations: readonly AiHubCandidate[]): AiHubReach => (destinations.some((one) => one.reach === 'hub-cloud') ? 'hub-cloud' : 'hub-local')

const atLeastOne = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value >= 1

/** A longer word is not the name of a kind of provider, and would push the rest of the sheet away. */
const PROVIDER_CHARS = 40

const LABEL_CHARS = 60
/** As much as the hub takes of a destination, which it is sent back in the same way. */
const ID_CHARS = 200
const MODELS = 50
const CANDIDATES = 20
const FEATURES = 32
const FEATURE = /^[a-z][a-z0-9-]{0,39}$/

/** One line a person can read. `null`: it is not one. */
function parseLine(value: unknown, chars: number): string | null {
  const line = typeof value === 'string' ? value.trim() : ''
  return line !== '' && line.length <= chars && !/\p{Cc}/u.test(line) ? line : null
}

/** The kind of provider, as a person reads it on the sheet. `null` when there is none to show: the chat works without. */
const parseProvider = (value: unknown): string | null => parseLine(value, PROVIDER_CHARS)

const isOwner = oneOf<AiOwner>({ house: true, mine: true })

type Rest = Pick<AiHubCandidate, 'resting' | 'restingUntil'>
const AWAKE: Rest = { resting: false, restingUntil: null }

function parseRest(value: unknown): Rest | null {
  const resting = field(value, 'resting')
  const until = field(value, 'restingUntil')
  return typeof resting === 'boolean' ? { resting, restingUntil: atLeastOne(until) ? until : null } : null
}

function parsePlace(value: unknown, rest: Rest | null): AiHubCandidate | null {
  const reach = field(value, 'reach')
  const destinationId = field(value, 'destinationId')
  const usesYourData = field(value, 'usesYourData')
  const owner = field(value, 'owner')
  if (rest === null || !isAiHubReach(reach) || typeof destinationId !== 'string' || destinationId === '' || destinationId.length > ID_CHARS) return null
  if (typeof usesYourData !== 'boolean' || !isOwner(owner)) return null
  return { destinationId, reach, provider: parseProvider(field(value, 'provider')), usesYourData: reach === 'hub-cloud' && usesYourData, owner, ...rest }
}

/** One who may answer a chat. `null`: not one a person could be told about in full. */
export const parseCandidate = (value: unknown): AiHubCandidate | null => parsePlace(value, parseRest(value))

export function parseCandidates(value: unknown): readonly AiHubCandidate[] {
  return Array.isArray(value) ? value.slice(0, CANDIDATES).flatMap((entry) => parseCandidate(entry) ?? []) : []
}

/** Who would be given the data of the house. The hub keeps those answers, so it says who is new; without its word nobody is said to be. */
export function parseHomeCandidates(value: unknown): readonly AiHubHomeCandidate[] {
  if (!Array.isArray(value)) return []
  return value.slice(0, CANDIDATES).flatMap((entry) => {
    const one = parseCandidate(entry)
    return one === null ? [] : { ...one, isNew: field(entry, 'isNew') === true }
  })
}

/** `null` for a hub that takes no photos, whatever its reason, and for an offer this build cannot use. */
function parsePhotos(value: unknown, destination: AiHubCandidate | null): AiHubChatPhotos | null {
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
  // A model has no quota of its own in the offer: when it rests the hub says so to the run.
  const text = parsePlace(value, AWAKE)
  const abilities = parseAbilities(field(value, 'abilities'))
  // Two words of a pick are taken: a model with such an id could not be told from them.
  if (name?.id === AI_DEVICE_CHOICE || name?.id === AI_AUTO) return null
  // One that only looks at photos is nobody's to pick: the hub uses it by itself.
  if (name === null || text === null || !abilities.includes('chat')) return null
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
    images: abilities.includes('pictures') ? parsePhotos(field(value, 'images'), text) : null,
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
  const text = parseCandidates(field(value, 'text'))
  if (text.length === 0 || !atLeastOne(maxTurns) || !atLeastOne(maxTotalChars) || !atLeastOne(maxOutputChars)) return null
  const limits: AiLimits = { contextTokens: hub.contextTokens, maxInputChars: maxTotalChars, maxOutputChars, maxBatch: 1 }
  const images = field(value, 'images')
  return {
    limits,
    maxTurns,
    text,
    images: parsePhotos(images, parseCandidate(images)),
    models: parseModels(field(value, 'models'), limits),
    takesExt: field(value, 'ext') === true,
  }
}
