/**
 * kit-ai-consent-items — what a person can agree to, and what covers what (planning#1520, #1665). Pure: how it is
 * asked, kept and stored is `kit-ai-consent.ts`.
 *
 * - A REACH is for every text that is no chat. Agreeing to one covers every narrower one, and no chat.
 * - ONLINE is one online destination of a chat, with its mark as the person was shown it ("may use what you send").
 *   It is compared whole: another id, or the same id with the other mark, was not agreed to. One sheet names the
 *   whole list Automatic may use and a yes is one item for each, so a member that goes or moves asks nothing.
 * - HOME is the hub's own models, once for all of them, and apart for photos. A yes to any online destination covers
 *   the texts of a chat at home: they pass through the hub anyway.
 * - A PHOTO is one photo, for one online destination, in one conversation.
 * - A CONVERSATION is `away` while everything said in it so far may be on the hub. One the kit does not know, or one
 *   this device answered in, is not: taking it to the hub sends the earlier messages, which is its own question
 *   whatever was agreed to about the place. Not known is never a yes.
 * - The question is asked when the member that would answer NOW is not covered (the hub stops at the same point), or
 *   for every member when the hub itself stopped (`every`).
 */
import type { AiDestinationMark, AiHubCandidate, AiHubReach } from './kit-ai-engine.js'
import { field, isAiReach, isStoredId } from './kit-ai-parse.js'
import type { AiReach } from './kit-ai-types.js'

/** How far the text travels. A higher number is a wider reach. */
export const AI_REACH_WIDTH: Readonly<Record<AiReach, number>> = { device: 0, 'hub-local': 1, 'hub-cloud': 2 }

export interface AiHomeYes {
  readonly kind: 'home'
  /** Photos too. A yes to the texts alone never covers a photo. */
  readonly images: boolean
}
export interface AiOnlineYes extends AiDestinationMark {
  readonly kind: 'online'
}
export interface AiPhotoYes extends AiDestinationMark {
  readonly kind: 'photo'
  readonly conversation: string
  readonly photo: string
}
export interface AiConversationPlace {
  readonly kind: 'conversation'
  readonly conversation: string
  readonly away: boolean
}
/** What a person agreed to, and where a conversation has been. */
export type AiConsentItem = AiReach | AiHomeYes | AiOnlineYes | AiPhotoYes | AiConversationPlace

/** What a chat on the hub needs a yes to. */
export interface AiChatNeed {
  readonly kind: 'chat'
  /** The whole list that may answer, in the hub's order. With photos, and for a picked model: one. */
  readonly destinations: readonly AiHubCandidate[]
  /** Every photo of the conversation, by its id. `null`: it is about the texts alone. */
  readonly photos: readonly string[] | null
  /** The app's conversation. `null`: the app did not name one, and nothing can be kept for it. */
  readonly conversation: string | null
  /** That conversation has messages before the one to answer. */
  readonly earlier: boolean
  /** The person named who answers: nothing fell back to the hub by itself. */
  readonly picked: boolean
  /** The hub stopped at a member: each one must have been agreed to, not only the first that is available. */
  readonly every: boolean
}
/** What a person is asked about, and the answer kept here. Home data is not among them: that answer is the hub's. */
export type AiConsentNeed = AiReach | AiChatNeed

/** What a request to the hub says was agreed to, for its texts or for its photos. */
export interface AiChatAccepted {
  readonly reach: AiHubReach
  /** The online destinations. A model at home needs none. */
  readonly marks: readonly AiDestinationMark[]
}

const isOnline = (destination: AiHubCandidate): boolean => destination.reach === 'hub-cloud'
const markOf = ({ destinationId, usesYourData }: AiDestinationMark): AiDestinationMark => ({ destinationId, usesYourData })
const sameMark = (a: AiDestinationMark, b: AiDestinationMark): boolean => a.destinationId === b.destinationId && a.usesYourData === b.usesYourData

/** The one that would answer now: the first that is not resting, or the first when all are. */
export function firstToAnswer(destinations: readonly AiHubCandidate[]): AiHubCandidate | null {
  return destinations.find((destination) => !destination.resting) ?? destinations[0] ?? null
}

export function consentReach(need: AiConsentNeed): AiReach {
  if (typeof need === 'string') return need
  if (need.every) return need.destinations.some(isOnline) ? 'hub-cloud' : 'hub-local'
  return firstToAnswer(need.destinations)?.reach ?? 'hub-local'
}

function reachHeld(granted: readonly AiConsentItem[], reach: AiReach): boolean {
  // THE one place that says a text staying on the device is never asked about.
  return reach === 'device' || granted.some((held) => typeof held === 'string' && AI_REACH_WIDTH[held] >= AI_REACH_WIDTH[reach])
}

/** Whether that yes is in the list already, by itself or inside a wider one. */
export function itemHeld(granted: readonly AiConsentItem[], item: AiConsentItem): boolean {
  if (typeof item === 'string') return reachHeld(granted, item)
  return granted.some((held) => {
    if (typeof held === 'string') return false
    switch (item.kind) {
      case 'home':
        return held.kind === 'home' && (held.images || !item.images)
      case 'online':
        return held.kind === 'online' && sameMark(held, item)
      case 'photo':
        return held.kind === 'photo' && held.conversation === item.conversation && held.photo === item.photo && sameMark(held, item)
      case 'conversation':
        return held.kind === 'conversation' && held.conversation === item.conversation && held.away === item.away
    }
  })
}

/** The newer of the two replaces the other: they are about the same thing and cannot both hold. */
function replaces(item: AiConsentItem, held: AiConsentItem): boolean {
  if (typeof item === 'string' || typeof held === 'string') return false
  switch (item.kind) {
    case 'home':
      return held.kind === 'home'
    case 'online':
      return held.kind === 'online' && held.destinationId === item.destinationId
    case 'photo':
      return held.kind === 'photo' && held.conversation === item.conversation && held.photo === item.photo && held.destinationId === item.destinationId
    case 'conversation':
      return held.kind === 'conversation' && held.conversation === item.conversation
  }
}

/**
 * The most of each kind that are kept; the oldest is forgotten first, and is then asked about again. A conversation with
 * more photos than that for somebody online is refused as `too-long`: no yes to it could be kept, so nobody is asked.
 */
export const AI_CONSENT_KEPT = { online: 100, photo: 1000, conversation: 300 } as const

const isKind = (item: AiConsentItem, kind: keyof typeof AI_CONSENT_KEPT): boolean => typeof item !== 'string' && item.kind === kind

/** The list is in the order things were said: the first of a kind is its oldest. */
function bounded(granted: readonly AiConsentItem[]): readonly AiConsentItem[] {
  return (['online', 'photo', 'conversation'] as const).reduce<readonly AiConsentItem[]>((all, kind) => {
    const ofKind = all.filter((item) => isKind(item, kind))
    const gone = new Set(ofKind.slice(0, Math.max(0, ofKind.length - AI_CONSENT_KEPT[kind])))
    return gone.size === 0 ? all : all.filter((item) => !gone.has(item))
  }, granted)
}

/** The same list when `item` was already held, so a caller can see that nothing changed. */
export function withAiConsent(granted: readonly AiConsentItem[], item: AiConsentItem): readonly AiConsentItem[] {
  return itemHeld(granted, item) ? granted : withOneYes(granted, [item])
}

/** Everything one yes says. The photos it covers that were agreed to before are as new as the others now. */
export function withOneYes(granted: readonly AiConsentItem[], given: readonly AiConsentItem[]): readonly AiConsentItem[] {
  const fresh = given.filter((item) => isKind(item, 'photo') || !itemHeld(granted, item))
  return bounded([...granted.filter((held) => !fresh.some((item) => replaces(item, held))), ...fresh])
}

/** What the store held, under what was said in this session: where the two differ the session is the newer one. */
export function withStoredConsent(granted: readonly AiConsentItem[], stored: readonly AiConsentItem[]): readonly AiConsentItem[] {
  const older = stored.filter((item) => !itemHeld(granted, item) && !granted.some((held) => replaces(item, held)))
  return older.length === 0 ? granted : bounded([...older, ...granted])
}

const onlineHeld = (granted: readonly AiConsentItem[], mark: AiDestinationMark): boolean => itemHeld(granted, { kind: 'online', ...markOf(mark) })
const homeHeld = (granted: readonly AiConsentItem[]): boolean =>
  itemHeld(granted, { kind: 'home', images: false }) || granted.some((held) => typeof held !== 'string' && held.kind === 'online')

const textHeld = (granted: readonly AiConsentItem[], destination: AiHubCandidate): boolean => (isOnline(destination) ? onlineHeld(granted, destination) : homeHeld(granted))

/** The photos of the conversation that were not agreed to for that destination. */
function photosMissing(granted: readonly AiConsentItem[], destination: AiHubCandidate, photos: readonly string[], conversation: string | null): readonly string[] {
  if (!isOnline(destination)) return itemHeld(granted, { kind: 'home', images: true }) ? [] : photos
  if (conversation === null) return photos
  return photos.filter((photo) => !itemHeld(granted, { kind: 'photo', conversation, photo, ...markOf(destination) }))
}

/** The earlier messages of this conversation were never on the hub, as far as the kit knows. */
export function earlierMissing(granted: readonly AiConsentItem[], need: AiChatNeed): boolean {
  return need.earlier && need.conversation !== null && !itemHeld(granted, { kind: 'conversation', conversation: need.conversation, away: true })
}

/** How many photos the person has not agreed to, at least one when the app did not say which; 0 when none is asked about. */
export function photosToAsk(granted: readonly AiConsentItem[], need: AiChatNeed): number {
  const destination = firstToAnswer(need.destinations)
  if (need.photos === null || destination === null) return 0
  if (need.photos.length === 0) return !isOnline(destination) && itemHeld(granted, { kind: 'home', images: true }) ? 0 : 1
  return photosMissing(granted, destination, need.photos, need.conversation).length
}

/** More photos of one conversation would go online than a yes can be kept for. */
export function tooManyPhotos(need: AiConsentNeed): boolean {
  if (typeof need === 'string' || need.photos === null) return false
  const destination = firstToAnswer(need.destinations)
  return destination !== null && isOnline(destination) && need.photos.length > AI_CONSENT_KEPT.photo
}

/** `false`: a yes could not be kept, so asking would only ask for ever. */
export function consentKeepable(need: AiConsentNeed): boolean {
  if (typeof need === 'string') return true
  const destination = firstToAnswer(need.destinations)
  if (destination === null || (need.conversation !== null && !isStoredId(need.conversation))) return false
  if (need.photos === null || !isOnline(destination)) return true
  return need.conversation !== null && need.photos.length > 0 && need.photos.every(isStoredId) && !tooManyPhotos(need)
}

/** Whether nothing has to be asked. */
export function consentCovers(granted: readonly AiConsentItem[], need: AiConsentNeed): boolean {
  if (typeof need === 'string') return reachHeld(granted, need)
  const destination = firstToAnswer(need.destinations)
  if (destination === null || earlierMissing(granted, need)) return false
  if (need.photos !== null) {
    // Asked about photos nobody named: which ones is not known, so none was agreed to.
    if (need.photos.length === 0 && isOnline(destination)) return false
    return need.photos.length === 0 ? itemHeld(granted, { kind: 'home', images: true }) : photosMissing(granted, destination, need.photos, need.conversation).length === 0
  }
  return (need.every ? need.destinations : [destination]).every((one) => textHeld(granted, one))
}

/** Everything one yes to that question says. */
export function consentItemsOf(need: AiConsentNeed): readonly AiConsentItem[] {
  if (typeof need === 'string') return need === 'device' ? [] : [need]
  const { photos, conversation } = need
  const moved: readonly AiConsentItem[] = need.earlier && conversation !== null ? [{ kind: 'conversation', conversation, away: true }] : []
  if (photos === null) {
    const online = need.destinations.filter(isOnline).map((one): AiConsentItem => ({ kind: 'online', ...markOf(one) }))
    return [...(online.length === need.destinations.length ? [] : [{ kind: 'home', images: false } as const]), ...online, ...moved]
  }
  const destination = firstToAnswer(need.destinations)
  if (destination === null) return []
  if (!isOnline(destination)) return [{ kind: 'home', images: true }, ...moved]
  return conversation === null ? [] : [...photos.map((photo): AiConsentItem => ({ kind: 'photo', conversation, photo, ...markOf(destination) })), ...moved]
}

/** The online ones of a hub's list that were agreed to for the texts of a chat. */
export const textMarks = (granted: readonly AiConsentItem[], destinations: readonly AiHubCandidate[]): readonly AiDestinationMark[] =>
  destinations.filter((one) => isOnline(one) && onlineHeld(granted, one)).map(markOf)

/** What a request without photos may say. `null`: the one that would answer now was not agreed to. */
export function textAccepted(granted: readonly AiConsentItem[], destinations: readonly AiHubCandidate[]): AiChatAccepted | null {
  const first = firstToAnswer(destinations)
  if (first === null || !textHeld(granted, first)) return null
  const marks = textMarks(granted, destinations)
  return { reach: marks.length === 0 ? 'hub-local' : 'hub-cloud', marks }
}

/**
 * The online ones a text that is no chat may name to the hub, which then goes to them alone, or `null`: nobody is named and
 * the hub takes one place by its own rule. Only when the one that would answer now is among them or is at home: naming
 * the others alone would pass over it in silence.
 */
export function namesForText(granted: readonly AiConsentItem[], destinations: readonly AiHubCandidate[]): readonly AiDestinationMark[] | null {
  const first = firstToAnswer(destinations)
  if (first === null || (isOnline(first) && !onlineHeld(granted, first))) return null
  const marks = textMarks(granted, destinations)
  return marks.length === 0 ? null : marks
}

/** What a request with photos may say. `null`: the yes does not cover EVERY photo. */
export function photosAccepted(granted: readonly AiConsentItem[], destination: AiHubCandidate, photos: readonly string[], conversation: string | null): AiChatAccepted | null {
  if (photos.length === 0 || photosMissing(granted, destination, photos, conversation).length > 0) return null
  return { reach: destination.reach, marks: isOnline(destination) ? [markOf(destination)] : [] }
}

function parseItem(value: unknown): AiConsentItem | null {
  if (isAiReach(value)) return value === 'device' ? null : value
  const kind = field(value, 'kind')
  const destinationId = field(value, 'destinationId')
  const usesYourData = field(value, 'usesYourData')
  const conversation = field(value, 'conversation')
  const photo = field(value, 'photo')
  const images = field(value, 'images')
  const away = field(value, 'away')
  if (kind === 'home') return typeof images === 'boolean' ? { kind, images } : null
  if (kind === 'conversation') return isStoredId(conversation) && typeof away === 'boolean' ? { kind, conversation, away } : null
  if (!isStoredId(destinationId) || typeof usesYourData !== 'boolean') return null
  if (kind === 'online') return { kind, destinationId, usesYourData }
  return kind === 'photo' && isStoredId(conversation) && isStoredId(photo) ? { kind, conversation, photo, destinationId, usesYourData } : null
}

/** What the store gave back, reduced to what this build knows. Anything else is "nothing agreed". */
export function parseAiConsent(stored: unknown): readonly AiConsentItem[] {
  const granted = field(stored, 'granted')
  if (!Array.isArray(granted)) return []
  return granted.flatMap((item) => parseItem(item) ?? []).reduce<readonly AiConsentItem[]>(withAiConsent, [])
}
