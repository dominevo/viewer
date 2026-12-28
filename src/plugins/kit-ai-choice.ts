/**
 * kit-ai-choice — which engine serves a requirement, and what the app is told (planning#1520). Pure: facts in,
 * one answer out.
 *
 * - The person picks: automatic (device first, then the hub), only this device, or the hub. The app may narrow to
 *   `device-only`; it never widens.
 * - The answer names ONE engine or none. The runner fixes it before a run starts: a device run that fails or is
 *   refused ends there and is never sent to the hub (`kit-ai-run.ts`).
 * - Candidates are tried in order and the first that can serve is taken. One that is still downloading is passed
 *   over. One that has NOT ANSWERED stops the walk: the answer is `unknown`, because taking the hub while the device
 *   may be ready would break "device first", and `unknown` is never drawn as "not available". An engine whose status
 *   cannot be READ arrives here already judged by the reader (`kit-ai-engine.ts`): `unavailable: not-supported` when
 *   it never answered, so automatic can still take a hub that is ready; `unknown` when it answered before, so a
 *   text it may just have refused is not walked on to the hub.
 * - A device engine serves only languages it declares. A hub that declares none is not restricted here: its model
 *   decides, and the hub answers for it.
 * - A chat with a photo is served only by an engine that can look at photos. One that cannot is passed over whatever
 *   its status, so a device that never takes photos and has not answered yet does not hold up another engine. One
 *   that did not say so and has not answered stops the walk, as above.
 * - `images-not-supported` promises that the chat runs without the photo, so it is said only when an engine that
 *   cannot look at photos would run it. When none would, the reason is the one that holds without the photo too.
 * - The hub says for a chat where it goes, apart from its other runs: a chat has the reach, the limits and the photos
 *   of that offer. A hub that offers none serves no chat.
 * - An app may name who answers a chat (`choice`, `kit-ai-chat-pick.ts`). It narrows within what the person set, and
 *   it is the only candidate then: when it cannot answer the reason is its own, and nobody answers in its place. This
 *   device picked means that a photo never leaves it. A model of the hub that cannot look at photos leaves a photo to
 *   the hub's own for photos.
 * - The reach, the limits and the agreement are always those of the one that serves (`kit-ai-consent-items.ts`).
 * - Consent is checked last, for the engine that was picked. A missing consent never moves the choice to another
 *   engine.
 */
import { aiPickOf, hubChatFor } from './kit-ai-chat-pick.js'
import type { AiConsentState } from './kit-ai-consent.js'
import { consentCovers, firstToAnswer, namesForText, photosAccepted, textAccepted, textMarks, type AiChatNeed, type AiConsentItem, type AiConsentNeed } from './kit-ai-consent-items.js'
import type { AiChatAgreed, AiDestinationMark, AiEngineId, AiEngineLanguage, AiEnginePlace, AiEngineSnapshot, AiHubCandidate, AiHubChat, AiHubReady } from './kit-ai-engine.js'
import { aiLanguagesVerdict } from './kit-ai-language.js'
import type {
  AiAvailability,
  AiCapabilities,
  AiEngineChoice,
  AiLimits,
  AiReach,
  AiReachLimit,
  AiRequirement,
  AiUnavailableReason,
} from './kit-ai-types.js'

/** What the person set, and what they agreed to. */
export interface AiShellSettings {
  /** The person's AI switch for this app. */
  readonly enabled: boolean
  readonly engineChoice: AiEngineChoice
  readonly consent: AiConsentState
}

/** What the shell knows, whatever is asked. The revision counter watches exactly this. */
export interface AiShellFacts extends AiShellSettings {
  readonly engines: readonly AiEngineSnapshot[]
}

export interface AiChoiceFacts extends AiShellFacts {
  readonly requirement: AiRequirement
}

/** The engine a run would use, with what the runner needs from its status. */
export interface AiChosenEngine {
  readonly id: AiEngineId
  readonly reach: AiReach
  readonly limits: AiLimits
  readonly capabilities: AiCapabilities
  readonly oneRunAtATime: boolean
  /** What the person must have agreed to for this run. */
  readonly consent: AiConsentNeed
  /** What they did agree to, for a chat on the hub; `null` for every other run. */
  readonly chatAgreed: AiChatAgreed | null
  /** For a text that is no chat: the online ones the hub is told by name. `null`: none is. */
  readonly named: readonly AiDestinationMark[] | null
}

export interface AiChoice {
  readonly availability: AiAvailability
  /** Set when an engine is fixed, also while its consent is missing or not read yet; `null` otherwise. */
  readonly chosen: AiChosenEngine | null
}

interface Usable {
  readonly kind: 'usable'
  readonly chosen: Omit<AiChosenEngine, 'chatAgreed' | 'named'>
  /** What the hub offers for this chat; `null` for every other run. */
  readonly offer: AiHubChat | null
  /** Who a text that is no chat may go to by name. `null`: nobody is named for this run. */
  readonly nameable: readonly AiHubCandidate[] | null
}
interface Preparing {
  readonly kind: 'preparing'
  /** The reach of the engine that is preparing. */
  readonly reach: AiReach
}
interface NotAnswered {
  readonly kind: 'unknown'
}
interface Cannot {
  readonly kind: 'unavailable'
  readonly reason: AiUnavailableReason
}
type Verdict = Usable | Preparing | NotAnswered | Cannot

/**
 * When several engines cannot serve, the one reason shown: the first in this list. What the person can act on
 * comes before what an administrator must do, and "no engine at all" comes last.
 */
const REASON_ORDER: readonly AiUnavailableReason[] = [
  'language-missing',
  'system-setting-off',
  'hub-unreachable',
  'hub-not-permitted',
  // Before "the hub has none": an engine that cannot look at photos is there, and serves the chat without them.
  'images-not-supported',
  'hub-not-configured',
  'language-not-supported',
  'device-not-eligible',
  // An engine the owner was told not to use: it was asked nothing, so it has no reason of its own.
  'excluded-by-choice',
  'not-supported',
]

const PLACE_ORDER: readonly AiEnginePlace[] = ['device', 'hub']

function allowedPlaces(engineChoice: AiEngineChoice, limit: AiReachLimit): readonly AiEnginePlace[] {
  return PLACE_ORDER.filter((place) => (place === 'device' ? engineChoice !== 'hub' : engineChoice !== 'device' && limit !== 'device-only'))
}

/** What of a person's choice decides where a run may go. */
export interface AiPlacesChoice {
  readonly enabled: boolean
  readonly engineChoice: AiEngineChoice
}

/**
 * The places a run of this person may go to, whatever it asks. None while the choice is not known or the assistant
 * is switched off: an engine of a place that is not in use has nothing to answer and reads nothing.
 */
export function aiPlacesInUse(choice: AiPlacesChoice | null): readonly AiEnginePlace[] {
  return choice === null || !choice.enabled ? [] : allowedPlaces(choice.engineChoice, 'any')
}

function wantedLanguages(requirement: AiRequirement): readonly string[] {
  return requirement.task === 'translate' ? [requirement.from, requirement.to] : requirement.languages
}

/** It said that it cannot look at photos: never, or not with the model it has now. */
function cannotSee({ status, tasks }: AiEngineSnapshot): boolean {
  if (!tasks.includes('chat-images')) return true
  if (status.state !== 'ready') return false
  return status.reach === 'device' ? status.capabilities.images === null : status.chat === null || status.chat.images === null
}

function languageVerdict(reach: AiReach, declared: readonly AiEngineLanguage[] | null, wanted: readonly string[]): Verdict | null {
  if (declared === null) return reach === 'device' ? { kind: 'unavailable', reason: 'language-not-supported' } : null
  const verdict = aiLanguagesVerdict(wanted, declared)
  if (verdict === 'not-supported') return { kind: 'unavailable', reason: 'language-not-supported' }
  if (verdict === 'missing') return { kind: 'unavailable', reason: 'language-missing' }
  if (verdict === 'preparing') return { kind: 'preparing', reach }
  return null
}

/** What a chat asks for, whoever may answer it. */
interface Conversation {
  readonly name: string | null
  /** `null`: it has no photo. Empty: it has, and the app did not say which. */
  readonly photos: readonly string[] | null
  readonly earlier: boolean
  readonly picked: boolean
}

const NO_CONVERSATION: Conversation = { name: null, photos: null, earlier: false, picked: false }

function conversationOf(requirement: AiRequirement): Conversation {
  if (requirement.task !== 'chat') return NO_CONVERSATION
  const turns = Array.isArray(requirement.turns) ? requirement.turns : []
  const ids = turns.flatMap((turn) => (Array.isArray(turn?.images) ? turn.images : [])).filter((id) => typeof id === 'string')
  const { conversation } = requirement
  const name = typeof conversation === 'string' && conversation !== '' ? conversation : null
  // The last turn of the person is the one to answer; whatever stands before it is an earlier message.
  const before = turns.length - (turns.at(-1)?.role === 'person' ? 1 : 0)
  return {
    name,
    photos: ids.length > 0 || requirement.images === true ? [...new Set(ids)] : null,
    earlier: name !== null && before > 0,
    picked: aiPickOf(requirement.choice) !== undefined,
  }
}

/** A chat on the hub, by the hub's own offer. A photo the hub cannot look at is `cannotSee`. */
function hubChatVerdict(id: AiEngineId, status: AiHubReady, conversation: Conversation): Verdict {
  const offer = status.chat
  if (offer === null) return { kind: 'unavailable', reason: 'not-supported' }
  const { name, photos, earlier, picked } = conversation
  const seeing = photos === null ? null : offer.images
  const destinations = seeing === null ? offer.text : [seeing.destination]
  const first = firstToAnswer(destinations)
  if (first === null) return { kind: 'unavailable', reason: 'not-supported' }
  const need: AiChatNeed = { kind: 'chat', destinations, photos: seeing === null ? null : photos, conversation: name, earlier, picked, every: false }
  return {
    kind: 'usable',
    chosen: {
      id,
      reach: first.reach,
      limits: offer.limits,
      capabilities: { structured: status.capabilities.structured, incremental: true, offline: false, images: offer.images?.ability ?? null },
      oneRunAtATime: status.oneRunAtATime,
      consent: need,
    },
    offer,
    nameable: null,
  }
}

/** Everything but the photos of a chat: those are `cannotSee`. */
function verdictOf(engine: AiEngineSnapshot, requirement: AiRequirement, conversation: Conversation): Verdict {
  const { status } = engine
  // The hub was not asked because the choice sends nothing there; a run that still names it is told so.
  if (status.state === 'not-in-use') return { kind: 'unavailable', reason: 'excluded-by-choice' }
  if (status.state === 'unknown') return { kind: 'unknown' }
  // Only a device engine has this state: its model is downloading.
  if (status.state === 'preparing') return { kind: 'preparing', reach: 'device' }
  if (status.state === 'unavailable') return { kind: 'unavailable', reason: status.reason }
  const language = languageVerdict(status.reach, status.languages, wantedLanguages(requirement))
  if (language !== null) return language
  if (requirement.task === 'chat' && status.reach !== 'device') return hubChatVerdict(engine.id, status, conversation)
  return {
    kind: 'usable',
    chosen: { id: engine.id, reach: status.reach, limits: status.limits, capabilities: status.capabilities, oneRunAtATime: status.oneRunAtATime, consent: status.reach },
    offer: null,
    // The hub's whole list is known only from a hub that reads names: one from before refuses a field it does not know.
    nameable: status.reach === 'hub-cloud' ? (status.chat?.text ?? null) : null,
  }
}

const none = (availability: AiAvailability): AiChoice => ({ availability, chosen: null })
const unavailable = (reason: AiUnavailableReason): AiChoice => none({ state: 'unavailable', reason })

/** The photos may be left out to make a conversation fit, so both are looked up. */
function chatAgreed(offer: AiHubChat, { photos, name }: Conversation, granted: readonly AiConsentItem[]): AiChatAgreed {
  return { text: textAccepted(granted, offer.text), images: offer.images === null || photos === null ? null : photosAccepted(granted, offer.images.destination, photos, name), textMarks: textMarks(granted, offer.text) }
}

function withConsent(verdict: Usable, conversation: Conversation, consent: AiConsentState): AiChoice {
  const chosen: AiChosenEngine = { ...verdict.chosen, chatAgreed: verdict.offer === null ? null : chatAgreed(verdict.offer, conversation, consent.granted), named: verdict.nameable === null ? null : namesForText(consent.granted, verdict.nameable) }
  // What the person agreed to in this session holds, whether or not the store was read.
  if (consentCovers(consent.granted, chosen.consent)) {
    return { availability: { state: 'available', reach: chosen.reach, limits: chosen.limits, capabilities: chosen.capabilities }, chosen }
  }
  // The engine is fixed; what is not known is the person's stored answer: the unread store may hold this agreement.
  // The tap that asks needs to know what to ask for.
  if (!consent.loaded) return { availability: { state: 'unknown' }, chosen }
  return { availability: { state: 'consent-needed', reach: chosen.reach }, chosen }
}

/**
 * What the engines that cannot look at photos add to the reasons. One of them would run without the photo: the
 * photo is the reason, and what stops the others is not named, because removing it would not make them see.
 */
function reasonsWithoutPhoto(verdicts: readonly Verdict[]): readonly AiUnavailableReason[] {
  if (verdicts.some((verdict) => verdict.kind === 'usable' || verdict.kind === 'preparing')) return ['images-not-supported']
  return verdicts.flatMap((verdict) => (verdict.kind === 'unavailable' ? [verdict.reason] : []))
}

/** The hub's engine as it is for the picked model. `null`: the hub answered, and does not list it. */
function pickedModel(engine: AiEngineSnapshot, model: string, withPhoto: boolean): AiEngineSnapshot | null {
  if (engine.place !== 'hub' || engine.status.state !== 'ready' || engine.status.chat === null) return engine
  const chat = hubChatFor(engine.status.chat, model, withPhoto)
  return chat === null ? null : { ...engine, status: { ...engine.status, chat } }
}

export function chooseAiEngine(facts: AiChoiceFacts): AiChoice {
  if (!facts.enabled) return unavailable('switched-off')
  const { requirement } = facts
  const conversation = conversationOf(requirement)
  const withPhoto = conversation.photos !== null
  const pick = requirement.task === 'chat' ? aiPickOf(requirement.choice) : undefined
  if (pick === null) return unavailable('model-not-available')
  const places = allowedPlaces(facts.engineChoice, requirement.reach ?? 'any').filter((place) => pick === undefined || place === pick.place)
  if (places.length === 0) return unavailable('excluded-by-choice')
  const model = pick?.place === 'hub' ? pick.model : null
  const seen = model === null ? facts.engines : facts.engines.map((engine) => pickedModel(engine, model, withPhoto))
  if (seen.some((engine) => engine === null)) return unavailable('model-not-available')
  const engines = seen.filter((engine) => engine !== null)
  const candidates = places.flatMap((place) => engines.filter((engine) => engine.place === place && engine.tasks.includes(requirement.task)))

  let reasons: readonly AiUnavailableReason[] = []
  /** The first engine, in order, that is being made ready. */
  let preparing: AiReach | null = null
  /** What the engines that cannot look at photos would say to this chat without them. */
  let withoutPhoto: readonly Verdict[] = []
  for (const engine of candidates) {
    const verdict = verdictOf(engine, requirement, conversation)
    if (withPhoto && cannotSee(engine)) withoutPhoto = [...withoutPhoto, verdict]
    else if (verdict.kind === 'usable') return withConsent(verdict, conversation, facts.consent)
    else if (verdict.kind === 'unknown') return none({ state: 'unknown' })
    else if (verdict.kind === 'preparing') preparing = preparing ?? verdict.reach
    else reasons = [...reasons, verdict.reason]
  }
  if (preparing !== null) return none({ state: 'preparing', reach: preparing })
  const named = [...reasons, ...reasonsWithoutPhoto(withoutPhoto)]
  // Whether the chat would run without the photo is not known yet, so neither is the reason.
  if (!named.includes('images-not-supported') && withoutPhoto.some((verdict) => verdict.kind === 'unknown')) return none({ state: 'unknown' })
  return unavailable(REASON_ORDER.find((reason) => named.includes(reason)) ?? 'not-supported')
}
