/** Who answers a conversation, picked by the person, and what passes through a chat unread (planning#1665). */
import type { AiSchema } from '@dominevo/types'
import { describe, expect, it } from 'vitest'

import type { AiShellSettings } from '../kit-ai-choice.js'
import type { AiChatGrant, AiConsentItem } from '../kit-ai-consent.js'
import { createAiEngineReader, type AiEngine } from '../kit-ai-engine.js'
import type { AiChatPhotoSource } from '../kit-ai-hub-chat.js'
import { parseHubChat } from '../kit-ai-hub-offer.js'
import { createAiRunner } from '../kit-ai-run.js'
import { createAiEngineSlots } from '../kit-ai-slots.js'
import type { AiChatInput, AiChatLine, AiChatRequirement } from '../kit-ai-types.js'
import { deviceReady, fakeDeviceEngine, flush, languages, pretend } from './kit-ai-fakes.js'
import { HUB_CHAT_OFFER, HUB_LIMITS, hubAvailable, hubRig } from './kit-ai-hub-fakes.js'

const LOCAL = {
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
const ONLINE = {
  id: 'm-2',
  label: 'Large model',
  reach: 'hub-cloud',
  destinationId: 'model-x',
  provider: 'Online',
  images: { maxPerRun: 2, maxBytes: 2048, maxTotalBytes: 4096, mimeTypes: ['image/jpeg'] },
  abilities: ['chat', 'pictures', 'later-word'],
  features: ['internet'],
  contextTokens: null,
  maxTotalChars: 5000,
  maxOutputChars: 700,
}
const OFFER = { ...HUB_CHAT_OFFER, ext: true, models: [LOCAL, ONLINE] }
const TEXT: AiChatGrant = { destinationId: 'model-t', reach: 'hub-local', images: false }
const X_TEXT: AiChatGrant = { destinationId: 'model-x', reach: 'hub-cloud', images: false }
const X_PHOTOS: AiChatGrant = { ...X_TEXT, images: true }
const PHOTOS: AiChatPhotoSource = { bytes: async () => new Uint8Array([0xff, 0xd8]) }
const WANT: AiChatRequirement = { task: 'chat', languages: ['en'] }

const ask = (over: Partial<AiChatInput> = {}): AiChatInput => ({ turns: [{ role: 'person', text: 'A question' }], languages: ['en'], onProgress: () => undefined, ...over })

interface SceneOptions {
  readonly granted?: readonly AiConsentItem[]
  readonly offer?: unknown
  readonly settings?: Partial<AiShellSettings>
  readonly device?: boolean
  readonly photos?: AiChatPhotoSource | null
}

/** The real hub engine and the real runner, with a device that chats unless told. */
async function scene({ granted = [TEXT, X_TEXT, X_PHOTOS], offer = OFFER, settings = {}, device = true, photos = PHOTOS }: SceneOptions = {}) {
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
type Scene = Awaited<ReturnType<typeof scene>>

/** The choices of the one ability there is. */
const choicesOf = (s: Scene, requirement: AiChatRequirement) => s.runner.chatChoices(requirement).flatMap((group) => group.choices)

/** The one request the hub got, once the chat was sent. */
async function sentBy(s: Scene) {
  await flush()
  const [only, ...more] = s.rig.hub.chat
  if (only === undefined || more.length > 0) throw new Error(`sent ${s.rig.hub.chat.length} times`)
  return only
}
const answer = (chat: Awaited<ReturnType<typeof sentBy>>, reach: string): void => {
  chat.write({ type: 'text', delta: 'Yes' })
  chat.write({ type: 'done', truncated: false, reach })
}

describe('the models a hub lists', () => {
  const models = (list: unknown) => parseHubChat({ ...HUB_CHAT_OFFER, models: list }, HUB_LIMITS)?.models

  it('are read with their own limits, or those of the chat', () => {
    expect(models([LOCAL, ONLINE])).toEqual([
      {
        id: 'm-1',
        label: 'Small model',
        abilities: ['chat', 'read'],
        features: ['home-questions', 'memories'],
        limits: { contextTokens: 8192, maxInputChars: 1000, maxOutputChars: 500, maxBatch: 1 },
        text: { ...TEXT, provider: 'Local' },
        images: null,
      },
      {
        id: 'm-2',
        label: 'Large model',
        abilities: ['chat', 'pictures'],
        features: ['internet'],
        limits: { contextTokens: null, maxInputChars: 5000, maxOutputChars: 700, maxBatch: 1 },
        text: { ...X_TEXT, provider: 'Online' },
        images: { destination: { ...X_PHOTOS, provider: 'Online' }, ability: { maxPerRun: 2, maxBytes: 2048 }, maxTotalBytes: 4096 },
      },
    ])
  })

  it.each([
    ['no id', { id: '' }],
    ['an id that is no text', { id: 3 }],
    ['no label', { label: ' ' }],
    ['a label of two lines', { label: 'a\nb' }],
    ['a reach of the device', { reach: 'device' }],
    ['no destination', { destinationId: undefined }],
  ])('leave out one with %s, and keep the others', (_name, over) => {
    expect(models([{ ...LOCAL, ...over }, ONLINE])?.map((model) => model.id)).toEqual(['m-2'])
  })

  it('do what the hub says they may, and nothing it does not say', () => {
    expect(models([{ ...ONLINE, abilities: ['chat'] }])?.[0]).toMatchObject({ abilities: ['chat'], images: null })
    expect([undefined, 'chat', [], [3, 'later-word']].map((abilities) => models([{ ...LOCAL, abilities }])?.[0]?.abilities)).toEqual([[], [], [], []])
  })

  it('count an id once, drop words that are none, and are none when they are no list', () => {
    expect(models([LOCAL, { ...ONLINE, id: 'm-1' }])).toHaveLength(1)
    expect(models([{ ...LOCAL, features: ['internet', 'internet', 'Not A Word', 4] }])?.[0]?.features).toEqual(['internet'])
    expect([undefined, null, {}, 'x', [], [null, 4]].map(models)).toEqual([[], [], [], [], [], []])
  })
})

describe('the list of who may answer', () => {
  it('is this device and every model of the hub, each with what it can do now', async () => {
    const s = await scene({ granted: [TEXT] })
    expect(choicesOf(s, WANT)).toMatchObject([
      { id: 'device', label: null, reach: 'device', provider: null, images: null, takesExt: false, availability: { state: 'available', reach: 'device' } },
      { id: 'hub:m-1', label: 'Small model', reach: 'hub-local', provider: 'Local', images: null, features: ['home-questions', 'memories'], contextTokens: 8192, takesExt: true, availability: { state: 'available', limits: { maxInputChars: 1000 } } },
      { id: 'hub:m-2', label: 'Large model', reach: 'hub-cloud', provider: 'Online', images: { maxPerRun: 2, maxBytes: 2048 }, contextTokens: null, availability: { state: 'consent-needed', reach: 'hub-cloud' } },
    ])
  })

  it('says of every entry what `availability` says when it is picked', async () => {
    const s = await scene({ granted: [TEXT] })
    for (const requirement of [WANT, { ...WANT, images: true }, { ...WANT, reach: 'device-only' }] satisfies readonly AiChatRequirement[]) {
      for (const choice of choicesOf(s, requirement)) expect(choice.availability).toEqual(s.runner.availability({ ...requirement, choice: { chat: choice.id } }))
    }
  })

  it('keeps one that cannot be used, with its reason', async () => {
    const s = await scene()
    const states = choicesOf(s, { ...WANT, images: true }).map((choice) => choice.availability)
    const blind = { state: 'unavailable', reason: 'images-not-supported' }
    expect(states).toMatchObject([blind, blind, { state: 'available', reach: 'hub-cloud' }])
  })

  it('has one entry for a hub that lists no models, and it is what the hub does by itself', async () => {
    const s = await scene({ offer: HUB_CHAT_OFFER, granted: [TEXT] })
    expect(choicesOf(s, WANT).slice(1)).toMatchObject([{ id: 'hub', label: null, reach: 'hub-local', provider: 'Local', takesExt: false, availability: { state: 'available' } }])
    // With photos an older hub goes elsewhere, and the entry says so.
    expect(choicesOf(s, { ...WANT, images: true }).at(-1)).toMatchObject({ id: 'hub', reach: 'hub-cloud', provider: 'Online', availability: { state: 'consent-needed', reach: 'hub-cloud' } })
  })

  it('has one entry for a hub that is not reached, and no device where the shell has none', async () => {
    const s = await scene({ device: false })
    s.rig.link.set({ client: null, connected: false, person: 'person-a' })
    // Nobody can be picked: no ability is listed, and an app draws no setting.
    expect(s.runner.chatChoices(WANT)).toEqual([])
    const both = await scene()
    both.rig.link.set({ client: null, connected: false, person: 'person-a' })
    expect(choicesOf(both, WANT)).toMatchObject([{ id: 'device' }, { id: 'hub', reach: null, provider: null, availability: { state: 'unavailable', reason: 'hub-unreachable' } }])
  })

  it('has the one ability with an engine, and a model that may not chat is not in it', async () => {
    const s = await scene({ device: false, offer: { ...OFFER, models: [LOCAL, { ...ONLINE, abilities: ['pictures', 'talk'] }] } })
    expect(s.runner.chatChoices(WANT).map(({ ability, choices }) => [ability, choices.map((choice) => [choice.id, choice.abilities])])).toEqual([['chat', [['hub:m-1', ['chat', 'read']]]]])
    expect(s.runner.availability({ ...WANT, choice: { chat: 'hub:m-2' } })).toEqual({ state: 'unavailable', reason: 'model-not-available' })
  })

  it('stays when only the photos of this conversation rule everybody out: the setting is what helps', async () => {
    const s = await scene({ offer: { ...OFFER, models: [LOCAL] } })
    expect(choicesOf(s, { ...WANT, images: true }).map((choice) => choice.availability.state)).toEqual(['unavailable', 'unavailable'])
  })

  it('names nobody while the person’s choice is not read; another task has nobody', async () => {
    const rig = hubRig()
    await rig.ready(hubAvailable('hub-local', OFFER))
    const runner = createAiRunner<AiSchema>({
      engines: [rig.engine],
      settings: () => {
        throw new Error('not read')
      },
      validate: () => true,
      now: () => 0,
      log: () => undefined,
      timers: rig.time.timers,
      slots: createAiEngineSlots(),
      reader: createAiEngineReader(),
    })
    expect(runner.chatChoices(WANT)).toEqual([])
    // Not known is not refused: that is what `availability` says.
    expect(runner.availability(WANT)).toEqual({ state: 'unknown' })
    expect(runner.chatChoices(pretend({ task: 'generate', languages: ['en'] }))).toEqual([])
    expect(runner.chatChoices(pretend(null))).toEqual([])
  })
})

describe('what the person set on the Assistant page', () => {
  it('stays the upper bound: an app that names somebody else is told so, and nothing is sent', async () => {
    const s = await scene({ settings: { engineChoice: 'device' } })
    expect(await s.runner.chat(ask({ choice: { chat: 'hub:m-1' } })).result).toEqual({ status: 'unavailable', reason: 'excluded-by-choice' })
    s.set({ engineChoice: 'hub' })
    expect(await s.runner.chat(ask({ choice: { chat: 'device' } })).result).toEqual({ status: 'unavailable', reason: 'excluded-by-choice' })
    s.set({ engineChoice: 'automatic', enabled: false })
    expect(await s.runner.chat(ask({ choice: { chat: 'device' } })).result).toEqual({ status: 'unavailable', reason: 'switched-off' })
    expect(s.rig.hub.runs() + s.phone.runs.total()).toBe(0)
  })

  it('and so does the app’s own "device only"', async () => {
    const s = await scene()
    expect(s.runner.availability({ ...WANT, reach: 'device-only', choice: { chat: 'hub:m-1' } })).toEqual({ state: 'unavailable', reason: 'excluded-by-choice' })
  })
})

describe('a chat with a model picked', () => {
  it('goes to that model, past a device that could answer, and names it to the hub', async () => {
    const s = await scene()
    const run = s.runner.chat(ask({ choice: { chat: 'hub:m-2' } }))
    const sent = await sentBy(s)
    expect(sent.request()).toMatchObject({ model: 'm-2', acceptedReach: 'hub-cloud', acceptedDestinationId: 'model-x', maxOutputChars: 700 })
    sent.begin()
    answer(sent, 'hub-cloud')
    expect(await run.result).toEqual({ status: 'done', reach: 'hub-cloud', text: 'Yes', truncated: false, droppedTurns: 0 })
    expect(s.phone.runs.total()).toBe(0)
  })

  it('without one says nothing new to the hub: an older one would refuse the word', async () => {
    const s = await scene({ device: false })
    void s.runner.chat(ask())
    void s.runner.chat(ask({ choice: { chat: 'hub' } }))
    await flush()
    const keys = s.rig.hub.chat.map((chat) => Object.keys(Object(chat.request())).sort())
    const today = ['acceptedReach', 'languages', 'maxOutputChars', 'requestId', 'turns']
    expect(keys).toEqual([today, today])
  })

  it('sends its photos to the same model, under the agreement for photos', async () => {
    const photo = ask({ choice: { chat: 'hub:m-2' }, turns: [{ role: 'person', text: 'What is it', images: ['a'] }] })
    const texts = await scene({ granted: [X_TEXT] })
    expect(await texts.runner.chat(photo).result).toEqual({ status: 'consent-needed', reach: 'hub-cloud' })
    const s = await scene({ granted: [X_PHOTOS] })
    void s.runner.chat(photo)
    expect((await sentBy(s)).request()).toMatchObject({ model: 'm-2', acceptedDestinationId: 'model-x' })
  })

  it('looks at photos by its own ability, whatever the hub does by itself', async () => {
    const s = await scene({ offer: { ...OFFER, images: null } })
    void s.runner.chat(ask({ choice: { chat: 'hub:m-2' }, turns: [{ role: 'person', text: 'What is it', images: ['a'] }] }))
    expect((await sentBy(s)).request()).toMatchObject({ model: 'm-2', turns: [{ images: ['photo-1'] }] })
  })

  it.each([
    ['one that cannot see', 'hub:m-1', 'images-not-supported'],
    ['this device', 'device', 'images-not-supported'],
  ])('never hands a photo to another: %s', async (_name, choice, reason) => {
    const s = await scene()
    expect(await s.runner.chat(ask({ choice: { chat: choice }, turns: [{ role: 'person', text: 'What', images: ['a'] }] })).result).toEqual({ status: 'unavailable', reason })
    expect(s.rig.hub.runs() + s.phone.runs.total()).toBe(0)
  })

  it.each(['hub:gone', 'hub:', 'elsewhere', ''])('that is not there (%s) fails with that reason, and nobody else answers', async (choice) => {
    const s = await scene()
    expect(s.runner.availability({ ...WANT, choice: { chat: choice } })).toEqual({ state: 'unavailable', reason: 'model-not-available' })
    expect(await s.runner.chat(ask({ choice: { chat: choice } })).result).toEqual({ status: 'unavailable', reason: 'model-not-available' })
    expect(s.rig.hub.runs() + s.phone.runs.total()).toBe(0)
  })

  it('is automatic when the pick is `auto` or empty, and a pick for an ability nobody serves is refused by name', async () => {
    const s = await scene()
    for (const choice of [{}, { chat: 'auto' }, { chat: undefined }, { talk: 'auto' }]) expect(s.runner.choice({ ...WANT, ...pretend<object>({ choice }) }).chosen?.id).toBe('device-model')
    expect(await s.runner.chat(ask(pretend({ choice: { chat: 'device', talk: 'hub:m-1' } }))).result).toEqual({ status: 'unavailable', reason: 'model-not-available' })
    expect(s.phone.runs.total()).toBe(0)
  })

  it('says which model answered, also when nobody was picked', async () => {
    const s = await scene({ device: false })
    const run = s.runner.chat(ask())
    const sent = await sentBy(s)
    sent.begin()
    sent.write({ type: 'done', truncated: false, reach: 'hub-local', model: { id: 'm-1', label: 'Small model' } })
    expect(await run.result).toMatchObject({ status: 'done', answeredBy: { id: 'hub:m-1', label: 'Small model' } })
  })

  it('does not hand over the answer of another model as if it were the picked one', async () => {
    const s = await scene()
    const run = s.runner.chat(ask({ choice: { chat: 'hub:m-2' } }))
    const sent = await sentBy(s)
    sent.begin()
    sent.write({ type: 'text', delta: 'Yes' })
    sent.write({ type: 'done', truncated: false, reach: 'hub-local', model: { id: 'm-1', label: 'Small model' } })
    expect(await run.result).toEqual({ status: 'error' })
  })

  it('of a hub that is not reached says that, not that the model is gone', async () => {
    const s = await scene()
    s.rig.link.set({ client: null, connected: false, person: 'person-a' })
    expect(s.runner.availability({ ...WANT, choice: { chat: 'hub:m-1' } })).toEqual({ state: 'unavailable', reason: 'hub-unreachable' })
  })

  it('that the hub says is gone ends with that reason, is not asked elsewhere, and the hub is read again', async () => {
    const s = await scene()
    const run = s.runner.chat(ask({ choice: { chat: 'hub:m-1' } }))
    const sent = await sentBy(s)
    sent.begin()
    sent.write({ type: 'error', failure: 'unavailable', reason: 'model-not-available' })
    expect(await run.result).toEqual({ status: 'unavailable', reason: 'model-not-available' })
    await flush()
    expect(s.rig.hub.chat).toHaveLength(1)
    expect(s.phone.runs.total()).toBe(0)
    expect(s.rig.hub.availability).toHaveLength(2)
  })

  it('that would go elsewhere now asks about the new place, for that model alone', async () => {
    const s = await scene()
    const run = s.runner.chat(ask({ choice: { chat: 'hub:m-2' } }))
    const sent = await sentBy(s)
    sent.begin()
    sent.write({ type: 'error', failure: 'consent-needed', reach: 'hub-cloud', destinationId: 'model-y', provider: 'Another' })
    expect(await run.result).toEqual({ status: 'consent-needed', reach: 'hub-cloud' })
    expect(s.runner.choice({ ...WANT, choice: { chat: 'hub:m-2' } }).chosen?.consent).toEqual({ destinationId: 'model-y', reach: 'hub-cloud', images: false, provider: 'Another' })
    expect(s.runner.choice({ ...WANT, images: true, choice: { chat: 'hub:m-2' } }).chosen?.consent).toMatchObject({ destinationId: 'model-y', images: true })
    expect(s.runner.availability({ ...WANT, choice: { chat: 'hub:m-1' } })).toMatchObject({ state: 'available' })
    expect(s.runner.choice({ ...WANT, choice: { chat: 'hub' } }).chosen?.consent).toMatchObject({ destinationId: 'model-t' })
  })

  it('an agreement to one online place is none to another', async () => {
    const s = await scene({ granted: [TEXT, { ...X_TEXT, destinationId: 'model-z' }] })
    expect(await s.runner.chat(ask({ choice: { chat: 'hub:m-2' } })).result).toEqual({ status: 'consent-needed', reach: 'hub-cloud' })
    expect(s.rig.hub.runs()).toBe(0)
  })

  it('takes no photos where the shell has none to send', async () => {
    const s = await scene({ photos: null })
    expect(choicesOf(s, WANT).map((choice) => choice.images)).toEqual([null, null, null])
  })

  it('a choice that is no set of picks is the app’s mistake', async () => {
    const s = await scene()
    expect(await s.runner.chat(ask(pretend({ choice: 4 }))).result).toEqual({ status: 'error' })
  })
})

describe('what an app sends along', () => {
  const ext = { turnId: 't-1', list: [1, { deep: true }] }

  it('reaches a hub that reads it, untouched, and the result says so', async () => {
    const s = await scene({ device: false })
    const run = s.runner.chat(ask({ ext }))
    const sent = await sentBy(s)
    expect(sent.request()).toMatchObject({ ext })
    sent.begin()
    answer(sent, 'hub-local')
    expect(await run.result).toMatchObject({ status: 'done', ext: 'sent' })
  })

  it('is kept back from a hub that did not say it reads one, and from this device, and the result says so', async () => {
    const older = await scene({ device: false, offer: HUB_CHAT_OFFER })
    const run = older.runner.chat(ask({ ext }))
    const sent = await sentBy(older)
    expect(Object.keys(Object(sent.request()))).not.toContain('ext')
    sent.begin()
    answer(sent, 'hub-local')
    expect(await run.result).toMatchObject({ status: 'done', ext: 'not-taken' })
    const s = await scene()
    const local = s.runner.chat(ask({ ext }))
    s.phone.runs.chat[0]?.finish({ status: 'done', value: { text: 'Yes', truncated: false } })
    expect(await local.result).toMatchObject({ status: 'done', ext: 'not-taken' })
  })

  it('cannot say who answers or what was agreed: it stays in its own field', async () => {
    const s = await scene({ device: false })
    void s.runner.chat(ask({ ext: { model: 'm-2', acceptedReach: 'hub-cloud' } }))
    const request = (await sentBy(s)).request()
    expect(request).toMatchObject({ acceptedReach: 'hub-local' })
    expect(Object.keys(Object(request))).not.toContain('model')
  })

  it('that is not plain JSON ends the run, and nothing is sent', async () => {
    const s = await scene()
    for (const bad of [[], 'text', { f: () => 1 }]) expect(await s.runner.chat(ask(pretend({ ext: bad }))).result).toEqual({ status: 'error' })
    expect(s.rig.hub.runs() + s.phone.runs.total()).toBe(0)
  })
})

describe('a line nobody here knows', () => {
  const CALL = { type: 'tool-call', id: 'c-1', name: 'devices.list' }

  it('goes to the app in its place, and the known ones do not', async () => {
    const s = await scene({ device: false })
    const heard: (string | AiChatLine)[] = []
    const run = s.runner.chat(ask({ onProgress: ({ text }) => void heard.push(text), onLine: (line) => void heard.push(line) }))
    const sent = await sentBy(s)
    sent.begin()
    sent.write({ type: 'phase', phase: 'thinking' })
    sent.write({ type: 'text', delta: 'One' })
    sent.write(CALL)
    sent.write({ type: 'ping' })
    sent.write({ noType: 1 })
    sent.write({ type: 'text', delta: ' two' })
    sent.write({ type: 'done', truncated: false, reach: 'hub-local' })
    sent.write({ type: 'late' })
    expect(await run.result).toMatchObject({ status: 'done', text: 'One two' })
    expect(heard).toEqual(['', 'One', CALL, 'One two'])
  })

  it('is no part of the answer when the app does not ask for it, and a listener that throws loses only that line', async () => {
    const quiet = await scene({ device: false })
    const loud = await scene({ device: false })
    const broken = (): void => {
      throw new Error('the app broke')
    }
    for (const [s, over] of [[quiet, {}], [loud, { onLine: broken }]] satisfies readonly (readonly [Scene, Partial<AiChatInput>])[]) {
      const run = s.runner.chat(ask(over))
      const sent = await sentBy(s)
      sent.begin()
      sent.write(CALL)
      answer(sent, 'hub-local')
      expect(await run.result).toMatchObject({ status: 'done', text: 'Yes' })
    }
  })

  it('begins the answer: the hub is not asked again with fewer turns, and the app hears it once', async () => {
    const s = await scene({ device: false })
    const lines: AiChatLine[] = []
    const turns = [{ role: 'person', text: 'a' }, { role: 'assistant', text: 'b' }, { role: 'person', text: 'c' }] as const
    const run = s.runner.chat(ask({ turns, onLine: (line) => void lines.push(line) }))
    const sent = await sentBy(s)
    sent.begin()
    sent.write(CALL)
    sent.write({ type: 'error', failure: 'too-long' })
    expect(await run.result).toMatchObject({ status: 'too-long' })
    expect(s.rig.hub.chat).toHaveLength(1)
    expect(lines).toEqual([CALL])
  })

  it('reaches nobody after a cancel', async () => {
    const s = await scene({ device: false })
    const lines: AiChatLine[] = []
    const run = s.runner.chat(ask({ onLine: (line) => void lines.push(line) }))
    const sent = await sentBy(s)
    sent.begin()
    await flush()
    run.cancel()
    sent.write(CALL)
    await flush()
    expect(lines).toEqual([])
  })
})
