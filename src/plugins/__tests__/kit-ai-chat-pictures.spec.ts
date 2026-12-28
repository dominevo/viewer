/** One run, one model: a conversation with a photo follows the pick for photos, every other one the pick for chat (planning#1665). */
import { describe, expect, it } from 'vitest'

import type { AiChatInput, AiChatRequirement, AiChatTurn } from '../kit-ai-types.js'
import { answer, ask, choicesOf, LOCAL, OFFER, ONLINE, scene, sentBy, TEXT, WANT, X_PHOTOS, X_TEXT } from './kit-ai-chat-pipe-rig.js'
import { flush } from './kit-ai-fakes.js'
import { HUB_CHAT_OFFER } from './kit-ai-hub-fakes.js'

/** It looks at photos and does not chat. */
const LOOKER = { ...ONLINE, id: 'm-3', label: 'Looks at photos', destinationId: 'model-l', abilities: ['pictures'] }
const WITH_LOOKER = { ...OFFER, models: [LOCAL, ONLINE, LOOKER] }
const L_PHOTOS = { ...X_PHOTOS, destinationId: 'model-l' }
/** Where an older hub, and Automatic, send photos. */
const P_PHOTOS = { ...X_PHOTOS, destinationId: 'model-p' }
const SEEING: AiChatRequirement = { ...WANT, images: true }

const PHOTO_TURN: AiChatTurn = { role: 'person', text: 'What is it', images: ['a'] }
const withPhoto = (over: Partial<AiChatInput> = {}): AiChatInput => ask({ turns: [PHOTO_TURN], ...over })
/** The photo is in an old turn, and the last one has only words. */
const LATER: readonly AiChatTurn[] = [PHOTO_TURN, { role: 'assistant', text: 'A cat' }, { role: 'person', text: 'And its name' }]

const fieldsOf = (request: unknown): readonly string[] => Object.keys(Object(request))
const refusal = (reason: string) => ({ status: 'unavailable', reason })

describe('the ability of a conversation decides whose pick applies', () => {
  it.each([
    ['in the last turn', [PHOTO_TURN]],
    ['in an old turn', LATER],
  ])('a photo %s follows the pick for photos', async (_name, turns) => {
    const s = await scene()
    void s.runner.chat(ask({ turns, choice: { chat: 'hub:m-1', pictures: 'hub:m-2' } }))
    expect((await sentBy(s)).request()).toMatchObject({ model: 'm-2', acceptedReach: 'hub-cloud', acceptedDestinationId: 'model-x', maxOutputChars: 700 })
  })

  it('without one the pick for photos is not looked at', async () => {
    const s = await scene()
    void s.runner.chat(ask({ choice: { chat: 'hub:m-1', pictures: 'hub:gone' } }))
    expect((await sentBy(s)).request()).toMatchObject({ model: 'm-1', acceptedReach: 'hub-local', maxOutputChars: 500 })
  })

  it('and with one the pick for chat is not', async () => {
    const s = await scene()
    void s.runner.chat(withPhoto({ choice: { chat: 'hub:gone', pictures: 'hub:m-2' } }))
    expect((await sentBy(s)).request()).toMatchObject({ model: 'm-2' })
  })

  it.each(['hub:m-1', 'hub:m-2', 'device'])('a pick for chat alone (%s) leaves photos automatic: the hub’s place for photos, and no model named', async (chat) => {
    const s = await scene({ granted: [P_PHOTOS] })
    void s.runner.chat(withPhoto({ choice: { chat, pictures: 'auto' } }))
    const request = (await sentBy(s)).request()
    expect(request).toMatchObject({ acceptedReach: 'hub-cloud', acceptedDestinationId: 'model-p', turns: [{ images: ['photo-1'] }] })
    expect(fieldsOf(request)).not.toContain('model')
  })

  it('a pick for photos alone leaves the chat automatic', async () => {
    const s = await scene({ device: false })
    void s.runner.chat(ask({ choice: { pictures: 'hub:m-2' } }))
    const request = (await sentBy(s)).request()
    expect(request).toMatchObject({ acceptedReach: 'hub-local' })
    expect(fieldsOf(request)).not.toContain('model')
  })

  it('one that looks at photos and does not chat is picked for photos, never for chat', async () => {
    const s = await scene({ offer: WITH_LOOKER, granted: [L_PHOTOS] })
    void s.runner.chat(withPhoto({ choice: { pictures: 'hub:m-3' } }))
    expect((await sentBy(s)).request()).toMatchObject({ model: 'm-3', acceptedDestinationId: 'model-l' })
    expect(s.runner.availability({ ...WANT, choice: { chat: 'hub:m-3' } })).toEqual({ state: 'unavailable', reason: 'model-not-available' })
  })

  it('the limits are those of the one that serves', async () => {
    const s = await scene({ granted: [TEXT, X_PHOTOS] })
    const choice = { chat: 'hub:m-1', pictures: 'hub:m-2' }
    expect(s.runner.availability({ ...WANT, choice })).toMatchObject({ limits: { maxInputChars: 1000 }, capabilities: { images: null } })
    expect(s.runner.availability({ ...SEEING, choice })).toMatchObject({ limits: { maxInputChars: 5000 }, capabilities: { images: { maxPerRun: 2, maxBytes: 2048 } } })
  })
})

describe('a photo nobody may look at', () => {
  it.each([
    ['a model without the ability', { ...OFFER }, 'hub:m-1', 'images-not-supported'],
    ['a model without limits for photos', { ...OFFER, models: [{ ...ONLINE, images: null }] }, 'hub:m-2', 'images-not-supported'],
    ['this device', { ...OFFER }, 'device', 'images-not-supported'],
    ['a model that is gone', { ...OFFER }, 'hub:gone', 'model-not-available'],
  ])('is refused by name when the pick for photos is %s, and nobody answers in its place', async (_name, offer, pictures, reason) => {
    const s = await scene({ offer, granted: [TEXT, X_TEXT, X_PHOTOS, P_PHOTOS] })
    expect(await s.runner.chat(withPhoto({ choice: { chat: 'hub:m-2', pictures } })).result).toEqual(refusal(reason))
    expect(s.rig.hub.runs() + s.phone.runs.total()).toBe(0)
  })

  it('is refused when it is automatic and the hub has nobody for it, also when the pick for chat could', async () => {
    const s = await scene({ offer: { ...OFFER, images: null } })
    expect(await s.runner.chat(withPhoto({ choice: { chat: 'hub:m-2' } })).result).toEqual(refusal('images-not-supported'))
  })
})

describe('the agreement is that of the model that serves', () => {
  it('a photo added to a conversation asks again when it goes elsewhere, and nothing is sent before', async () => {
    const s = await scene({ granted: [TEXT] })
    const choice = { chat: 'hub:m-1', pictures: 'hub:m-2' }
    expect(s.runner.availability({ ...WANT, choice })).toMatchObject({ state: 'available', reach: 'hub-local' })
    expect(await s.runner.chat(ask({ turns: LATER, choice })).result).toEqual({ status: 'consent-needed', reach: 'hub-cloud' })
    expect(s.runner.choice({ ...SEEING, choice }).chosen?.consent).toEqual({ ...X_PHOTOS, provider: 'Online' })
    expect(s.rig.hub.runs()).toBe(0)
  })

  it.each([
    ['its texts', X_TEXT],
    ['the photos of another place', P_PHOTOS],
  ])('a yes to %s is none to the photos of the picked one', async (_name, grant) => {
    const s = await scene({ granted: [TEXT, grant] })
    expect(await s.runner.chat(withPhoto({ choice: { pictures: 'hub:m-2' } })).result).toEqual({ status: 'consent-needed', reach: 'hub-cloud' })
  })

  it('a model that moved asks about its new place, and Automatic is not moved with it', async () => {
    const s = await scene({ granted: [X_PHOTOS, P_PHOTOS] })
    const choice = { pictures: 'hub:m-2' }
    const run = s.runner.chat(withPhoto({ choice }))
    const sent = await sentBy(s)
    sent.begin()
    sent.write({ type: 'error', failure: 'consent-needed', reach: 'hub-cloud', destinationId: 'model-y', provider: 'Another' })
    expect(await run.result).toEqual({ status: 'consent-needed', reach: 'hub-cloud' })
    expect(s.runner.choice({ ...SEEING, choice }).chosen?.consent).toMatchObject({ destinationId: 'model-y', images: true })
    expect(s.runner.choice(SEEING).chosen?.consent).toMatchObject({ destinationId: 'model-p' })
  })
})

describe('the model that answered', () => {
  const answeredBy = async (choice: AiChatInput['choice'], id: string) => {
    const s = await scene({ granted: [X_PHOTOS, P_PHOTOS] })
    const run = s.runner.chat(withPhoto({ choice }))
    const sent = await sentBy(s)
    sent.begin()
    sent.write({ type: 'done', truncated: false, reach: 'hub-cloud', model: { id, label: 'Some model' } })
    return run.result
  }

  it('is held against the pick for photos, not the one for chat', async () => {
    expect(await answeredBy({ chat: 'hub:m-1', pictures: 'hub:m-2' }, 'm-2')).toMatchObject({ status: 'done', answeredBy: { id: 'hub:m-2' } })
    expect(await answeredBy({ chat: 'hub:m-1', pictures: 'hub:m-2' }, 'm-1')).toEqual({ status: 'error' })
  })

  it('is held against nothing when photos are automatic', async () => {
    expect(await answeredBy({ chat: 'hub:m-1' }, 'm-9')).toMatchObject({ status: 'done', answeredBy: { id: 'hub:m-9' } })
  })
})

describe('a conversation whose photos no longer fit', () => {
  const choice = { chat: 'hub:m-1', pictures: 'hub:m-2' }
  /** The hub finds the first request too long; what is asked next has no photo any more. */
  const shortened = async (over: Partial<AiChatInput>, granted = [TEXT, X_PHOTOS]) => {
    const s = await scene({ granted })
    const run = s.runner.chat(ask({ turns: LATER, choice, ...over }))
    const first = await sentBy(s)
    first.begin()
    first.write({ type: 'error', failure: 'too-long' })
    await flush()
    return { s, run, second: s.rig.hub.chat[1] }
  }

  it('is one without photos: the pick for chat answers it, under its own agreement and limits', async () => {
    const { run, second } = await shortened({})
    expect(second?.request()).toMatchObject({ model: 'm-1', acceptedReach: 'hub-local', turns: [{ text: 'And its name' }], maxOutputChars: 500 })
    if (second === undefined) throw new Error('not asked again')
    second.begin()
    answer(second, 'hub-local')
    expect(await run.result).toMatchObject({ status: 'done', reach: 'hub-local', droppedTurns: 2 })
  })

  it('is not sent where the person did not agree to', async () => {
    const { run, second } = await shortened({}, [X_PHOTOS])
    expect(second).toBeUndefined()
    expect(await run.result).toMatchObject({ status: 'too-long' })
  })

  it('is not handed to the hub’s own model when the pick for chat is this device', async () => {
    const { run, second } = await shortened({ choice: { ...choice, chat: 'device' } })
    expect(second).toBeUndefined()
    expect(await run.result).toMatchObject({ status: 'too-long' })
  })

  it('says that the pick for chat is gone, and nobody answers in its place', async () => {
    const { run, second } = await shortened({ choice: { ...choice, chat: 'hub:gone' } })
    expect(second).toBeUndefined()
    expect(await run.result).toEqual(refusal('model-not-available'))
  })

  it('is measured by the limits of the pick for chat before it is sent', async () => {
    const { run, second } = await shortened({ turns: [...LATER.slice(0, 2), { role: 'person', text: 'x'.repeat(1001) }] })
    expect(second).toBeUndefined()
    expect(await run.result).toMatchObject({ status: 'too-long', limits: { maxInputChars: 1000 } })
  })
})

describe('the list of who may look at photos', () => {
  it('is a group of its own, of those with the ability, judged for a conversation with photos', async () => {
    const s = await scene({ offer: WITH_LOOKER, granted: [TEXT, X_TEXT, L_PHOTOS] })
    for (const requirement of [WANT, SEEING]) {
      expect(s.runner.chatChoices(requirement).map(({ ability, choices }) => [ability, choices.map((choice) => choice.id)])).toEqual([
        ['chat', ['device', 'hub:m-1', 'hub:m-2']],
        ['pictures', ['hub:m-2', 'hub:m-3']],
      ])
      expect(choicesOf(s, requirement).map((choice) => choice.availability.state)).toEqual(['available', 'available', 'available'])
      expect(choicesOf(s, requirement, 'pictures').map((choice) => choice.availability.state)).toEqual(['consent-needed', 'available'])
      for (const choice of choicesOf(s, requirement, 'pictures')) expect(choice.availability).toEqual(s.runner.availability({ ...SEEING, choice: { pictures: choice.id } }))
    }
  })

  it('is there without a model that chats, and keeps one without limits, with its reason', async () => {
    const s = await scene({ device: false, offer: { ...OFFER, models: [LOOKER, { ...LOOKER, id: 'm-4', images: null }] }, granted: [L_PHOTOS] })
    expect(s.runner.chatChoices(WANT).map((group) => group.ability)).toEqual(['pictures'])
    expect(choicesOf(s, WANT, 'pictures').map((choice) => choice.availability)).toMatchObject([{ state: 'available' }, { state: 'unavailable', reason: 'images-not-supported' }])
  })

  it.each([
    ['no model has the ability', { offer: { ...OFFER, models: [LOCAL] } }],
    ['no model has limits for photos', { offer: { ...OFFER, models: [LOCAL, { ...ONLINE, images: null }] } }],
    ['the shell has no photos to send', { photos: null }],
    ['the hub lists no models', { offer: HUB_CHAT_OFFER }],
  ])('is not there while %s: no setting that helps nobody', async (_name, options) => {
    const s = await scene(options)
    expect(s.runner.chatChoices(SEEING).map((group) => group.ability)).toEqual(['chat'])
  })
})

describe('a hub that lists no models', () => {
  it('has one pick for the whole conversation, photos included, as before', async () => {
    const s = await scene({ offer: HUB_CHAT_OFFER, granted: [TEXT, P_PHOTOS] })
    expect(await s.runner.chat(withPhoto({ choice: { chat: 'device' } })).result).toEqual(refusal('images-not-supported'))
    expect(choicesOf(s, SEEING).map((choice) => choice.availability)).toMatchObject([{ state: 'unavailable', reason: 'images-not-supported' }, { state: 'available', reach: 'hub-cloud' }])
    void s.runner.chat(withPhoto({ choice: { chat: 'hub' } }))
    const request = (await sentBy(s)).request()
    expect(request).toMatchObject({ acceptedDestinationId: 'model-p' })
    expect(fieldsOf(request)).not.toContain('model')
  })
})
