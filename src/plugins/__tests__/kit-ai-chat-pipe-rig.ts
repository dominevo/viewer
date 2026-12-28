/** One scene for the specs of who answers a conversation (planning#1665): the real hub engine and the real runner. */
import type { AiSchema } from '@dominevo/types'

import type { AiShellSettings } from '../kit-ai-choice.js'
import type { AiChatGrant, AiConsentItem } from '../kit-ai-consent.js'
import { createAiEngineReader, type AiEngine } from '../kit-ai-engine.js'
import type { AiChatPhotoSource } from '../kit-ai-hub-chat.js'
import { createAiRunner } from '../kit-ai-run.js'
import { createAiEngineSlots } from '../kit-ai-slots.js'
import type { AiAbility, AiChatInput, AiChatRequirement } from '../kit-ai-types.js'
import { deviceReady, fakeDeviceEngine, flush, languages, pretend } from './kit-ai-fakes.js'
import { HUB_CHAT_OFFER, hubAvailable, hubRig } from './kit-ai-hub-fakes.js'

export const LOCAL = {
  id: 'm-1',
  label: 'Small model',
  reach: 'hub-local',
  destinationId: 'model-t',
  provider: 'Local',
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
  images: { maxPerRun: 2, maxBytes: 2048, maxTotalBytes: 4096, mimeTypes: ['image/jpeg'] },
  abilities: ['chat', 'pictures', 'later-word'],
  features: ['home-changes'],
  contextTokens: null,
  maxTotalChars: 5000,
  maxOutputChars: 700,
}
export const OFFER = { ...HUB_CHAT_OFFER, ext: true, models: [LOCAL, ONLINE] }
export const TEXT: AiChatGrant = { destinationId: 'model-t', reach: 'hub-local', images: false }
export const X_TEXT: AiChatGrant = { destinationId: 'model-x', reach: 'hub-cloud', images: false }
export const X_PHOTOS: AiChatGrant = { ...X_TEXT, images: true }
export const PHOTOS: AiChatPhotoSource = { bytes: async () => new Uint8Array([0xff, 0xd8]) }
export const WANT: AiChatRequirement = { task: 'chat', languages: ['en'] }

export const ask = (over: Partial<AiChatInput> = {}): AiChatInput => ({ turns: [{ role: 'person', text: 'A question' }], languages: ['en'], onProgress: () => undefined, ...over })

export interface SceneOptions {
  readonly granted?: readonly AiConsentItem[]
  readonly offer?: unknown
  readonly settings?: Partial<AiShellSettings>
  readonly device?: boolean
  readonly photos?: AiChatPhotoSource | null
}

/** The real hub engine and the real runner, with a device that chats unless told. */
export async function scene({ granted = [TEXT, X_TEXT, X_PHOTOS], offer = OFFER, settings = {}, device = true, photos = PHOTOS }: SceneOptions = {}) {
  const rig = hubRig(photos === null ? {} : { photos })
  await rig.ready(hubAvailable('hub-local', offer))
  const phone = fakeDeviceEngine('device-model', deviceReady({ languages: languages('en') }), { translator: false, chat: true })
  let now: AiShellSettings = { enabled: true, engineChoice: 'automatic', consent: { loaded: true, granted }, ...settings }
  // The fake's schema type is its own; nothing here reads a schema.
  const engines: readonly AiEngine<AiSchema>[] = device ? [pretend(phone.engine), rig.engine] : [rig.engine]
  const runner = createAiRunner<AiSchema>({
    engines,
    settings: () => now,
    validate: () => true,
    now: () => 1_000,
    log: () => undefined,
    timers: rig.time.timers,
    slots: createAiEngineSlots(),
    reader: createAiEngineReader(),
  })
  return { rig, runner, phone, set: (next: Partial<AiShellSettings>) => void (now = { ...now, ...next }) }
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
