/** A chat with the REAL hub engine under the real runner (planning#1563): consent, a hub that moves, a choice that turns. */
import type { AiSchema } from '@dominevo/types'
import { describe, expect, it } from 'vitest'

import { chooseAiEngine, type AiShellSettings } from '../kit-ai-choice.js'
import type { AiChatGrant, AiConsentItem } from '../kit-ai-consent.js'
import { createAiEngineReader } from '../kit-ai-engine.js'
import type { AiChatPhotoSource } from '../kit-ai-hub-chat.js'
import { createAiRunner } from '../kit-ai-run.js'
import { createAiEngineSlots } from '../kit-ai-slots.js'
import type { AiChatInput, AiRequirement } from '../kit-ai-types.js'
import { flush } from './kit-ai-fakes.js'
import { HUB_CHAT_OFFER, OTHER_CLIENT, hubAvailable, hubRig } from './kit-ai-hub-fakes.js'

const TEXT: AiChatGrant = { destinationId: 'model-t', reach: 'hub-local', images: false }
const PHOTOS: AiChatGrant = { destinationId: 'model-p', reach: 'hub-cloud', images: true }
const PHOTO_STORE: AiChatPhotoSource = { bytes: async () => new Uint8Array([0xff, 0xd8]) }
const CHATS = hubAvailable('hub-local', HUB_CHAT_OFFER)
const WANT: AiRequirement = { task: 'chat', languages: ['en'] }
const WANT_PHOTOS: AiRequirement = { ...WANT, images: true }

const ask = (images?: readonly string[]): AiChatInput => ({
  turns: [{ role: 'person', text: 'A short question', ...(images === undefined ? {} : { images }) }],
  languages: ['en'],
  onProgress: () => undefined,
})

async function scene(granted: readonly AiConsentItem[], photos: AiChatPhotoSource | null = PHOTO_STORE, answer: unknown = CHATS) {
  const rig = hubRig(photos === null ? {} : { photos })
  await rig.ready(answer)
  const settings: AiShellSettings = { enabled: true, engineChoice: 'hub', consent: { loaded: true, granted } }
  const reader = createAiEngineReader()
  const runner = createAiRunner<AiSchema>({
    engines: [rig.engine],
    settings: () => settings,
    validate: () => true,
    now: () => 1_000,
    log: () => undefined,
    timers: rig.time.timers,
    slots: createAiEngineSlots(),
    reader,
  })
  /** What the person would be asked about at this moment. */
  const toAsk = (requirement: AiRequirement): AiConsentItem | null =>
    chooseAiEngine({ ...settings, engines: [createAiEngineReader().read(rig.engine).snapshot], requirement }).chosen?.consent ?? null
  return { rig, runner, toAsk }
}

describe('a hub that chats', () => {
  it('answers a chat with its own model, its own limits and the photos it takes', async () => {
    const s = await scene([TEXT, PHOTOS])
    expect(s.runner.availability(WANT)).toMatchObject({ state: 'available', reach: 'hub-local', limits: { maxInputChars: 1000 }, capabilities: { incremental: true, images: { maxPerRun: 4 } } })
    expect(s.runner.availability(WANT_PHOTOS)).toMatchObject({ state: 'available', reach: 'hub-cloud' })
    const run = s.runner.chat(ask(['a']))
    await flush()
    const [sent] = s.rig.hub.chat
    expect(sent?.request()).toMatchObject({ requestId: 'run-1', acceptedDestinationId: 'model-p' })
    sent?.begin()
    sent?.write({ type: 'text', delta: 'A house' })
    sent?.write({ type: 'done', truncated: false, reach: 'hub-cloud' })
    expect(await run.result).toEqual({ status: 'done', reach: 'hub-cloud', text: 'A house', truncated: false, droppedTurns: 0 })
  })

  it('sends nothing before the person agreed: to every other text is no yes to a chat, to its text no yes to a photo', async () => {
    const other = await scene(['hub-cloud'])
    expect(other.runner.availability(WANT)).toEqual({ state: 'consent-needed', reach: 'hub-local' })
    expect(await other.runner.chat(ask()).result).toEqual({ status: 'consent-needed', reach: 'hub-local' })
    const text = await scene([TEXT, 'hub-cloud'])
    expect(text.toAsk(WANT_PHOTOS)).toEqual(PHOTOS)
    expect(await text.runner.chat(ask(['a'])).result).toEqual({ status: 'consent-needed', reach: 'hub-cloud' })
    expect(other.rig.hub.runs() + text.rig.hub.runs()).toBe(0)
  })

  it('without photos to send promises none, whatever the hub could look at', async () => {
    const s = await scene([TEXT, PHOTOS], null)
    expect(s.runner.availability(WANT)).toMatchObject({ state: 'available', capabilities: { images: null } })
    expect(s.runner.availability(WANT_PHOTOS)).toEqual({ state: 'unavailable', reason: 'images-not-supported' })
    expect(await s.runner.chat(ask(['a'])).result).toEqual({ status: 'unavailable', reason: 'images-not-supported' })
    expect(s.rig.hub.runs()).toBe(0)
  })

  it('whose online service is not allowed for photos still answers the text', async () => {
    const s = await scene([TEXT, PHOTOS], PHOTO_STORE, hubAvailable('hub-local', { ...HUB_CHAT_OFFER, images: null, imagesUnavailable: 'cloud-not-allowed' }))
    expect(s.runner.availability(WANT)).toMatchObject({ state: 'available', capabilities: { images: null } })
    expect(s.runner.availability(WANT_PHOTOS)).toEqual({ state: 'unavailable', reason: 'images-not-supported' })
  })
})

describe('a hub that would send the chat elsewhere', () => {
  async function refused(images?: readonly string[]) {
    const s = await scene([TEXT, PHOTOS])
    const run = s.runner.chat(ask(images))
    await flush()
    s.rig.hub.chat[0]?.begin()
    s.rig.hub.chat[0]?.write({ type: 'error', failure: 'consent-needed', reach: 'hub-cloud', destinationId: 'model-n', provider: 'Online' })
    expect(await run.result).toEqual({ status: 'consent-needed', reach: 'hub-cloud' })
    return s
  }

  it('is asked about by its new name at once, the text and the photos apart, and is read again', async () => {
    const text = await refused()
    expect(text.toAsk(WANT)).toEqual({ destinationId: 'model-n', reach: 'hub-cloud', images: false })
    expect(text.toAsk(WANT_PHOTOS)).toEqual(PHOTOS)
    expect(text.rig.hub.availability).toHaveLength(2)
    const photo = await refused(['a'])
    expect(photo.toAsk(WANT)).toEqual(TEXT)
    expect(photo.toAsk(WANT_PHOTOS)).toEqual({ destinationId: 'model-n', reach: 'hub-cloud', images: true })
    // Nothing is sent again by itself.
    expect(text.rig.hub.chat).toHaveLength(1)
  })

  it('does not change what another hub offers', async () => {
    const s = await scene([TEXT, PHOTOS])
    s.runner.chat(ask())
    await flush()
    s.rig.link.set({ client: OTHER_CLIENT, connected: true, person: 'person-a' })
    s.rig.hub.availability[1]?.answer(CHATS)
    await flush()
    s.rig.hub.chat[0]?.begin()
    s.rig.hub.chat[0]?.write({ type: 'error', failure: 'consent-needed', reach: 'hub-cloud', destinationId: 'model-n' })
    await flush()
    expect(s.toAsk(WANT)).toEqual(TEXT)
    expect(s.rig.hub.availability).toHaveLength(2)
  })
})

describe('what stops a chat', () => {
  it('the person’s stop closes the request, and the hub needs no other word', async () => {
    const s = await scene([TEXT])
    const run = s.runner.chat(ask())
    await flush()
    run.cancel()
    expect(await run.result).toEqual({ status: 'cancelled' })
    expect(s.rig.hub.chat[0]?.signal.aborted).toBe(true)
    expect(s.rig.hub.cancels).toEqual([])
  })

  it('a choice that turns away from the hub closes it too, and none starts after', async () => {
    const s = await scene([TEXT])
    s.runner.chat(ask())
    await flush()
    s.rig.engine.want(false)
    expect(s.rig.hub.chat[0]?.signal.aborted).toBe(true)
    await s.runner.chat(ask()).result
    expect(s.rig.hub.chat).toHaveLength(1)
  })

  it('a connection that breaks is unreachable; nothing is resent when it is there again', async () => {
    const s = await scene([TEXT])
    const run = s.runner.chat(ask())
    await flush()
    s.rig.hub.chat[0]?.drop()
    expect(await run.result).toEqual({ status: 'unavailable', reason: 'hub-unreachable' })
    s.rig.link.set({ client: OTHER_CLIENT, connected: true, person: 'person-a' })
    await flush()
    expect(s.rig.hub.chat).toHaveLength(1)
    expect(s.rig.hub.cancels).toEqual([])
  })
})
