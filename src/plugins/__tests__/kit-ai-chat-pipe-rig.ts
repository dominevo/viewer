/** One scene for the specs of who answers a conversation (planning#1665): the real hub engine, runner and consent. */
import type { AiSchema } from '@dominevo/types'

import type { AiShellSettings } from '../kit-ai-choice.js'
import { createAiConsent } from '../kit-ai-consent.js'
import type { AiAsked } from '../kit-ai-chat.js'
import type { AiChatNeed, AiConsentItem, AiConsentNeed } from '../kit-ai-consent-items.js'
import { createAiEngineReader, type AiEngine, type AiHomeAnswer, type AiHubCandidate, type AiHubHomeCandidate } from '../kit-ai-engine.js'
import type { AiChatPhotoSource } from '../kit-ai-hub-chat.js'
import { createAiRunner } from '../kit-ai-run.js'
import { createAiEngineSlots } from '../kit-ai-slots.js'
import type { AiAbility, AiChatInput, AiChatRequirement, AiChatTurn, AiConsentAnswer } from '../kit-ai-types.js'
import { deviceReady, fakeConsentStore, fakeDeviceEngine, flush, languages, pretend } from './kit-ai-fakes.js'
import { HUB_CHAT_OFFER, hubAvailable, hubRig } from './kit-ai-hub-fakes.js'

const REST = { owner: 'house', resting: false, restingUntil: null } as const
/** One member of the hub's list, online unless told. */
export const online = (destinationId: string, over: Partial<AiHubCandidate> = {}): AiHubCandidate => ({ reach: 'hub-cloud', destinationId, provider: `Cloud ${destinationId}`, usesYourData: false, ...REST, ...over })
export const HOME_CANDIDATE: AiHubCandidate = online('model-t', { reach: 'hub-local', provider: 'Local' })

export const LOCAL = {
  id: 'm-1',
  label: 'Small model',
  reach: 'hub-local',
  destinationId: 'model-t',
  provider: 'Local',
  usesYourData: false,
  owner: 'house',
  images: null,
  abilities: ['chat', 'read'],
  features: ['home-questions', 'memories'],
  contextTokens: 8192,
}
export const ONLINE = {
  id: 'm-2',
  label: 'Large model',
  reach: 'hub-cloud',
  destinationId: 'model-x',
  provider: 'Online',
  usesYourData: false,
  owner: 'mine',
  images: { maxPerRun: 2, maxBytes: 2048, maxTotalBytes: 4096, mimeTypes: ['image/jpeg'] },
  abilities: ['chat', 'pictures', 'make-pictures', 'later-word'],
  features: ['home-changes'],
  contextTokens: null,
  maxTotalChars: 5000,
  maxOutputChars: 700,
}
export const OFFER = { ...HUB_CHAT_OFFER, ext: true, models: [LOCAL, ONLINE] }
/** An offer whose Automatic is this list. */
export const groupOffer = (...text: readonly AiHubCandidate[]) => ({ ...OFFER, text })

export const HOME: AiConsentItem = { kind: 'home', images: false }
export const HOME_PHOTOS: AiConsentItem = { kind: 'home', images: true }
export const yesTo = (destinationId: string, usesYourData = false): AiConsentItem => ({ kind: 'online', destinationId, usesYourData })
export const yesToPhoto = (photo: string, destinationId: string, conversation = 'c-1', usesYourData = false): AiConsentItem => ({ kind: 'photo', conversation, photo, destinationId, usesYourData })
/** The messages of that conversation may be on the hub. */
export const away = (conversation = 'c-1'): AiConsentItem => ({ kind: 'conversation', conversation, away: true })
export const mark = (destinationId: string, usesYourData = false) => ({ destinationId, usesYourData })

export const PHOTOS: AiChatPhotoSource = { bytes: async () => new Uint8Array([0xff, 0xd8]) }
export const WANT: AiChatRequirement = { task: 'chat', languages: ['en'] }

export const said = (text: string, images?: readonly string[]): AiChatTurn => ({ role: 'person', text, ...(images === undefined ? {} : { images }) })
export const replied = (text: string): AiChatTurn => ({ role: 'assistant', text })
export const ask = (over: Partial<AiChatInput> = {}): AiChatInput => ({ turns: [said('A question')], languages: ['en'], onProgress: () => undefined, ...over })
/** The requirement of a chat, as an app writes it: the same conversation and turns. */
export const wantOf = ({ turns, languages: tags, choice, conversation, reach }: AiChatInput): AiChatRequirement => ({
  task: 'chat',
  languages: tags,
  turns,
  ...(choice === undefined ? {} : { choice }),
  ...(conversation === undefined ? {} : { conversation }),
  ...(reach === undefined ? {} : { reach }),
})

export interface SceneOptions {
  readonly granted?: readonly AiConsentItem[]
  readonly offer?: unknown
  /** The whole availability of the hub, in place of the one made from `offer`. */
  readonly hub?: unknown
  readonly settings?: Partial<Omit<AiShellSettings, 'consent'>>
  readonly device?: boolean
  readonly photos?: AiChatPhotoSource | null
  /** What the person answers to a sheet; a sheet nobody expects is declined. */
  readonly answers?: AiConsentAnswer
  /** What the person answers about the data of the house. */
  readonly home?: AiHomeAnswer | 'not-asked'
}

/** The real hub engine, runner and consent, with a device that chats unless told. */
export async function scene({ granted = [HOME, yesTo('model-x')], offer = OFFER, hub, settings = {}, device = true, photos = PHOTOS, answers = 'declined', home = 'not-asked' }: SceneOptions = {}) {
  const rig = hubRig(photos === null ? {} : { photos })
  await rig.ready(hub ?? hubAvailable('hub-local', offer))
  const phone = fakeDeviceEngine('device-model', deviceReady({ languages: languages('en') }), { translator: false, chat: true })
  const store = fakeConsentStore()
  store.put('person-a', { version: 2, granted })
  const consent = createAiConsent({ store: store.store, person: 'person-a', onChange: () => undefined, log: () => undefined, timers: rig.time.timers })
  await consent.load()
  let now: Omit<AiShellSettings, 'consent'> = { enabled: true, engineChoice: 'automatic', ...settings }
  let answer = answers
  let withdrawn = 0
  const asked: AiChatNeed[] = []
  const homeAsked: (readonly AiHubHomeCandidate[])[] = []
  const withdrawable = <T>(answer_: Promise<T>): AiAsked<T> => ({ answer: answer_, withdraw: () => void (withdrawn += 1) })
  const sheet = async (need: AiConsentNeed): Promise<AiConsentAnswer> => {
    if (typeof need !== 'string') asked.push(need)
    return answer
  }
  // The fake's schema type is its own; nothing here reads a schema.
  const engines: readonly AiEngine<AiSchema>[] = device ? [pretend(phone.engine), rig.engine] : [rig.engine]
  const runner = createAiRunner<AiSchema>({
    engines,
    settings: () => ({ ...now, consent: consent.state() }),
    chatConsent: {
      ask: (need, wanted) => withdrawable(consent.request(need, sheet, wanted)),
      askHome: (destinations) => {
        homeAsked.push(destinations)
        return withdrawable(Promise.resolve(home))
      },
      granted: () => consent.state().granted,
      place: consent.place,
    },
    validate: () => true,
    now: () => 1_000,
    log: () => undefined,
    timers: rig.time.timers,
    slots: createAiEngineSlots(),
    reader: createAiEngineReader(),
  })
  return {
    rig,
    runner,
    phone,
    store,
    consent,
    /** What the person was asked, in order. */
    asked,
    /** Whom the sheet about the data of the house named, each time it opened. */
    homeAsked,
    withdrawn: () => withdrawn,
    answerWith: (next: AiConsentAnswer) => void (answer = next),
    /** A tap on the app's button that asks. */
    tap: async (requirement: AiChatRequirement): Promise<AiConsentAnswer> => {
      const { chosen, availability } = runner.choice(requirement)
      if (availability.state === 'available') return 'granted'
      return chosen === null ? 'declined' : consent.request(chosen.consent, sheet)
    },
    set: (next: Partial<Omit<AiShellSettings, 'consent'>>) => void (now = { ...now, ...next }),
  }
}
export type Scene = Awaited<ReturnType<typeof scene>>

/** Who may be picked for one ability; nobody when it is not listed. */
export const choicesOf = (s: Scene, requirement: AiChatRequirement, ability: AiAbility = 'chat') => s.runner.chatChoices(requirement).flatMap((group) => (group.ability === ability ? group.choices : []))

/** The one request the hub got, once the chat was sent. */
export async function sentBy(s: Scene) {
  await flush()
  const [only, ...more] = s.rig.hub.chat
  if (only === undefined || more.length > 0) throw new Error(`sent ${s.rig.hub.chat.length} times`)
  return only
}
export const answer = (chat: Awaited<ReturnType<typeof sentBy>>, reach: string): void => {
  chat.write({ type: 'text', delta: 'Yes' })
  chat.write({ type: 'done', truncated: false, reach })
}
/** The hub stops before a member the person has not agreed to. */
export const askConsent = (chat: Awaited<ReturnType<typeof sentBy>>, what: 'text' | 'images' | 'home', ...destinations: readonly AiHubCandidate[]): void => {
  chat.begin()
  chat.write({ type: 'error', failure: 'consent-needed', for: what, destinations: destinations.map((one) => ({ ...one, isNew: true })) })
}
