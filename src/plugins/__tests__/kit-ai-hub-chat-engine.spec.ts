/** A chat with the REAL hub engine under the real runner (planning#1563): consent, a hub that moves on, a choice that turns. */
import type { AiSchema } from '@dominevo/types'
import { describe, expect, it } from 'vitest'

import { chooseAiEngine, type AiShellSettings } from '../kit-ai-choice.js'
import type { AiConsentItem, AiConsentNeed } from '../kit-ai-consent-items.js'
import { createAiEngineReader, type AiEngineChatRequest } from '../kit-ai-engine.js'
import type { AiChatPhotoSource } from '../kit-ai-hub-chat.js'
import { createAiRunner } from '../kit-ai-run.js'
import { createAiEngineSlots } from '../kit-ai-slots.js'
import type { AiChatInput, AiRequirement } from '../kit-ai-types.js'
import { HOME, mark, online, yesToPhoto } from './kit-ai-chat-pipe-rig.js'
import { flush, HOME_ACCEPTED, NO_CHAT_CONSENT } from './kit-ai-fakes.js'
import { HUB_CHAT_OFFER, OTHER_CLIENT, hubAvailable, hubRig } from './kit-ai-hub-fakes.js'

const PHOTO = yesToPhoto('a', 'model-p')
const PHOTO_STORE: AiChatPhotoSource = { bytes: async () => new Uint8Array([0xff, 0xd8]) }
const CHATS = hubAvailable('hub-local', HUB_CHAT_OFFER)
const WANT: AiRequirement = { task: 'chat', languages: ['en'] }
const WANT_PHOTOS: AiRequirement = { ...WANT, conversation: 'c-1', turns: [{ role: 'person', text: 'A short question', images: ['a'] }] }

const ask = (images?: readonly string[]): AiChatInput => ({
  turns: [{ role: 'person', text: 'A short question', ...(images === undefined ? {} : { images }) }],
  languages: ['en'],
  conversation: 'c-1',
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
    chatConsent: NO_CHAT_CONSENT,
    validate: () => true,
    now: () => 1_000,
    log: () => undefined,
    timers: rig.time.timers,
    slots: createAiEngineSlots(),
    reader,
  })
  /** What the person would be asked about at this moment. */
  const toAsk = (requirement: AiRequirement): AiConsentNeed | null =>
    chooseAiEngine({ ...settings, engines: [createAiEngineReader().read(rig.engine).snapshot], requirement }).chosen?.consent ?? null
  return { rig, runner, toAsk }
}

describe('a hub that chats', () => {
  it('answers a chat with its own model, its own limits and the photos it takes', async () => {
    const s = await scene([HOME, PHOTO])
    expect(s.runner.availability(WANT)).toMatchObject({ state: 'available', reach: 'hub-local', limits: { maxInputChars: 1000 }, capabilities: { incremental: true, images: { maxPerRun: 4 } } })
    expect(s.runner.availability(WANT_PHOTOS)).toMatchObject({ state: 'available', reach: 'hub-cloud' })
    const run = s.runner.chat(ask(['a']))
    await flush()
    const [sent] = s.rig.hub.chat
    expect(sent?.request()).toMatchObject({ requestId: 'run-1', accepted: [mark('model-p')], acceptedImages: [mark('model-p')] })
    sent?.begin()
    sent?.write({ type: 'text', delta: 'A house' })
    sent?.write({ type: 'done', truncated: false, reach: 'hub-cloud' })
    expect(await run.result).toEqual({ status: 'done', reach: 'hub-cloud', text: 'A house', truncated: false, droppedTurns: 0 })
  })

  it('sends nothing before the person agreed: to every other text is no yes to a chat, to its text no yes to a photo', async () => {
    const other = await scene(['hub-cloud'])
    expect(other.runner.availability(WANT)).toEqual({ state: 'consent-needed', reach: 'hub-local' })
    expect(await other.runner.chat(ask()).result).toEqual({ status: 'consent-needed', reach: 'hub-local', for: 'text' })
    const text = await scene([HOME, 'hub-cloud'])
    expect(text.toAsk(WANT_PHOTOS)).toMatchObject({ destinations: [online('model-p', { provider: 'Online' })], photos: ['a'] })
    expect(await text.runner.chat(ask(['a'])).result).toEqual({ status: 'consent-needed', reach: 'hub-cloud', for: 'images' })
    expect(other.rig.hub.runs() + text.rig.hub.runs()).toBe(0)
  })

  it('without photos to send promises none, whatever the hub could look at', async () => {
    const s = await scene([HOME, PHOTO], null)
    expect(s.runner.availability(WANT)).toMatchObject({ state: 'available', capabilities: { images: null } })
    expect(s.runner.availability(WANT_PHOTOS)).toEqual({ state: 'unavailable', reason: 'images-not-supported' })
    expect(await s.runner.chat(ask(['a'])).result).toEqual({ status: 'unavailable', reason: 'images-not-supported' })
    expect(s.rig.hub.runs()).toBe(0)
  })

  it('whose online service is not allowed for photos still answers the text', async () => {
    const s = await scene([HOME, PHOTO], PHOTO_STORE, hubAvailable('hub-local', { ...HUB_CHAT_OFFER, images: null, imagesUnavailable: 'cloud-not-allowed' }))
    expect(s.runner.availability(WANT)).toMatchObject({ state: 'available', capabilities: { images: null } })
    expect(s.runner.availability(WANT_PHOTOS)).toEqual({ state: 'unavailable', reason: 'images-not-supported' })
  })
})

describe('a hub that stops before somebody the person has not agreed to', () => {
  it('ends the run when nobody says yes, sends nothing again, and is read again', async () => {
    const s = await scene([HOME, PHOTO])
    const run = s.runner.chat(ask())
    await flush()
    s.rig.hub.chat[0]?.begin()
    s.rig.hub.chat[0]?.write({ type: 'error', failure: 'consent-needed', for: 'text', destinations: [{ ...online('model-n'), isNew: true }] })
    expect(await run.result).toEqual({ status: 'consent-needed', for: 'text', reach: 'hub-cloud' })
    expect(s.rig.hub.chat).toHaveLength(1)
    expect(s.rig.hub.availability).toHaveLength(2)
    // The next question is about what the hub says it offers now.
    s.rig.hub.availability[1]?.answer(hubAvailable('hub-local', { ...HUB_CHAT_OFFER, text: [online('model-n')] }))
    await flush()
    expect(s.toAsk(WANT)).toMatchObject({ destinations: [online('model-n')] })
  })
})

describe('a sign-in that ran out', () => {
  const REFUSED = { status: 'unavailable', reason: 'hub-session-renewing' }

  it('asks the app to renew it once, says so, and leaves sending again to the person', async () => {
    const s = await scene([HOME])
    const run = s.runner.chat(ask())
    await flush()
    s.rig.hub.chat[0]?.begin(401)
    s.rig.hub.chat[0]?.close()
    expect(await run.result).toEqual(REFUSED)
    await flush()
    expect(s.rig.renewals()).toBe(1)
    expect(s.rig.hub.chat).toHaveLength(1)
    // It says nothing about what the hub offers: the next tap can go.
    expect(s.runner.availability(WANT)).toMatchObject({ state: 'available' })
    expect(s.rig.hub.availability).toHaveLength(1)
  })

  it('renews nothing for a 403, nor for a hub that is no longer the one in use', async () => {
    const forbidden = await scene([HOME])
    const run = forbidden.runner.chat(ask())
    await flush()
    forbidden.rig.hub.chat[0]?.begin(403)
    forbidden.rig.hub.chat[0]?.close()
    expect(await run.result).toEqual({ status: 'unavailable', reason: 'hub-not-permitted' })
    expect(forbidden.rig.renewals()).toBe(0)

    const gone = await scene([HOME])
    const late = gone.runner.chat(ask())
    await flush()
    gone.rig.link.set({ client: OTHER_CLIENT, connected: true, person: 'person-b' })
    gone.rig.hub.chat[0]?.begin(401)
    gone.rig.hub.chat[0]?.close()
    expect(await late.result).toEqual(REFUSED)
    expect(gone.rig.renewals()).toBe(0)
  })
})

describe('a chat asked for while what the hub offers is not known', () => {
  const request: AiEngineChatRequest = {
    instructions: null,
    turns: [{ role: 'person', text: 'A short question', images: [] }],
    languages: ['en'],
    maxOutputChars: 40,
    reach: 'hub-local',
    agreed: { text: HOME_ACCEPTED, images: null, textMarks: [] },
    model: null,
    conversation: null,
    ext: null,
    onLine: null,
    onText: () => undefined,
    onHeard: () => undefined,
  }

  it('right after the connection moved is not "not supported": it answers as every run that cannot know yet', async () => {
    const s = await scene([HOME])
    s.rig.link.set({ client: OTHER_CLIENT, connected: true, person: 'person-a' })
    expect(s.rig.engine.status()).toEqual({ state: 'unknown' })
    expect(await s.rig.engine.chat?.chat(request).result).toEqual({ status: 'error' })
    expect(s.rig.hub.runs()).toBe(0)
  })

  it('says what the hub said once it did: its own reason, or that it serves no chat', async () => {
    const silent = await scene([HOME], null, hubAvailable())
    expect(await silent.rig.engine.chat?.chat(request).result).toEqual({ status: 'unavailable', reason: 'not-supported' })
    const refused = await scene([HOME], null, { state: 'unavailable', reason: 'hub-not-configured' })
    expect(await refused.rig.engine.chat?.chat(request).result).toEqual({ status: 'unavailable', reason: 'hub-not-configured' })
  })
})

describe('what stops a chat', () => {
  it('the person’s stop closes the request, and the hub needs no other word', async () => {
    const s = await scene([HOME])
    const run = s.runner.chat(ask())
    await flush()
    run.cancel()
    expect(await run.result).toEqual({ status: 'cancelled' })
    expect(s.rig.hub.chat[0]?.signal.aborted).toBe(true)
    expect(s.rig.hub.cancels).toEqual([])
  })

  it('a choice that turns away from the hub closes it too, and none starts after', async () => {
    const s = await scene([HOME])
    s.runner.chat(ask())
    await flush()
    s.rig.engine.want(false)
    expect(s.rig.hub.chat[0]?.signal.aborted).toBe(true)
    await s.runner.chat(ask()).result
    expect(s.rig.hub.chat).toHaveLength(1)
  })

  it('a connection that breaks is unreachable; nothing is resent when it is there again', async () => {
    const s = await scene([HOME])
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
