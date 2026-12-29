/** Looking at photos is an ability of a model and no choice of its own (planning#1665, contract section 9). */
import { describe, expect, it } from 'vitest'

import type { AiChatInput, AiChatTurn } from '../kit-ai-types.js'
import { answer, ask, away, choicesOf, HOME, LOCAL, mark, OFFER, online, ONLINE, replied, said, scene, sentBy, WANT, wantOf, yesTo, yesToPhoto } from './kit-ai-chat-pipe-rig.js'
import { flush, pretend } from './kit-ai-fakes.js'

const LOOKER = { ...ONLINE, id: 'm-3', label: 'Looks at photos', destinationId: 'model-l', abilities: ['pictures'] }
const PHOTO_TURN = said('What is it', ['a'])
/** The photo is in an old turn, and the last one has only words. */
const LATER: readonly AiChatTurn[] = [PHOTO_TURN, replied('A cat'), said('And its name')]
const AGREED = [HOME, yesTo('model-x'), away(), yesToPhoto('a', 'model-x'), yesToPhoto('a', 'model-p')]
const withPhoto = (over: Partial<AiChatInput> = {}): AiChatInput => ask({ turns: [PHOTO_TURN], conversation: 'c-1', ...over })
const fieldsOf = (request: unknown): readonly string[] => Object.keys(Object(request))
const refusal = (reason: string) => ({ status: 'unavailable', reason })

describe('who gets a photo', () => {
  it.each([
    ['in the last turn', [PHOTO_TURN]],
    ['in an old turn', LATER],
  ])('%s: the picked model when it looks at photos', async (_name, turns) => {
    const s = await scene({ granted: AGREED })
    void s.runner.chat(withPhoto({ turns, choice: { chat: 'm-2' } }))
    expect((await sentBy(s)).request()).toMatchObject({ model: 'm-2', acceptedImages: [mark('model-x')], maxOutputChars: 700 })
  })

  it.each([
    ['in the last turn', [PHOTO_TURN]],
    ['in an old turn', LATER],
  ])('%s: the hub’s own for photos when the picked one does not, with no model named', async (_name, turns) => {
    const s = await scene({ granted: AGREED })
    void s.runner.chat(withPhoto({ turns, choice: { chat: 'm-1' } }))
    const request = (await sentBy(s)).request()
    expect(request).toMatchObject({ acceptedReach: 'hub-cloud', acceptedImages: [mark('model-p')], maxOutputChars: 500 })
    expect(fieldsOf(request)).not.toContain('model')
  })

  it('with the marks given for the texts next to his own', async () => {
    const s = await scene({ granted: [yesTo('t'), yesToPhoto('a', 'model-p')], offer: { ...OFFER, text: [online('new'), online('t')] } })
    void s.runner.chat(withPhoto())
    expect((await sentBy(s)).request()).toMatchObject({ accepted: [mark('t'), mark('model-p')], acceptedImages: [mark('model-p')] })
  })

  it('nobody when neither can, and nothing is sent', async () => {
    const s = await scene({ granted: AGREED, offer: { ...OFFER, images: null } })
    expect(await s.runner.chat(withPhoto({ choice: { chat: 'm-1' } })).result).toEqual(refusal('images-not-supported'))
    expect(await s.runner.chat(withPhoto()).result).toEqual(refusal('images-not-supported'))
    expect(s.rig.hub.runs() + s.phone.runs.total()).toBe(0)
  })

  it('never anybody off this phone when this phone was picked', async () => {
    const s = await scene({ granted: AGREED, answers: 'granted' })
    const input = withPhoto({ choice: { chat: 'device' } })
    expect(await s.runner.chat(input).result).toEqual(refusal('images-not-supported'))
    expect(await s.tap(wantOf(input))).toBe('declined')
    expect(s.asked).toEqual([])
    expect(s.rig.hub.runs() + s.phone.runs.total()).toBe(0)
  })

  it('nobody in place of a model that is gone', async () => {
    const s = await scene({ granted: AGREED })
    expect(await s.runner.chat(withPhoto({ choice: { chat: 'gone' } })).result).toEqual(refusal('model-not-available'))
  })
})

describe('the name under the answer', () => {
  const answered = async (chat: string, id: string) => {
    const s = await scene({ granted: AGREED })
    const run = s.runner.chat(withPhoto({ choice: { chat } }))
    const sent = await sentBy(s)
    sent.begin()
    sent.write({ type: 'done', truncated: false, reach: 'hub-cloud', model: { id, label: 'Some model' } })
    return run.result
  }
  it('is whoever answered when no model was sent, and is held against the pick when one was', async () => {
    expect(await answered('m-1', 'm-9')).toMatchObject({ status: 'done', answeredBy: { id: 'm-9', label: 'Some model' } })
    expect(await answered('m-2', 'm-2')).toMatchObject({ status: 'done', answeredBy: { id: 'm-2' } })
    expect(await answered('m-2', 'm-9')).toEqual({ status: 'error' })
  })
})

describe('pictures in the choices', () => {
  it('have no group, and a model that only looks at photos is not listed', async () => {
    const s = await scene({ offer: { ...OFFER, models: [LOCAL, ONLINE, LOOKER] } })
    expect(s.runner.chatChoices(WANT).map(({ ability, choices }) => [ability, choices.map((choice) => choice.id)])).toEqual([['chat', ['device', 'm-1', 'm-2']]])
    expect(s.runner.availability({ ...WANT, choice: { chat: 'm-3' } })).toEqual({ state: 'unavailable', reason: 'model-not-available' })
  })

  it('say who looks at a photo in place of a model that cannot, by name when the hub leaves no doubt', async () => {
    const seeing = async (offer: object) => (await scene({ offer: { ...OFFER, ...offer } })).runner.chatChoices(WANT)[0]?.seeing
    const place = OFFER.images
    expect(await seeing({})).toEqual({ label: null, reach: place.reach, provider: place.provider })
    const named = { ...ONLINE, id: 'm-4', label: 'Sees well', destinationId: place.destinationId }
    expect(await seeing({ models: [LOCAL, ONLINE, named] })).toMatchObject({ label: 'Sees well' })
    expect(await seeing({ models: [LOCAL, named, { ...named, id: 'm-5', label: 'Sees too' }] })).toMatchObject({ label: null })
    expect(await seeing({ images: null })).toBeNull()
    const s = await scene()
    expect(s.runner.chatChoices({ ...WANT, reach: 'device-only' })[0]?.seeing).toBeNull()
  })

  it('cannot be picked for: such a pick is refused by name', async () => {
    const s = await scene()
    expect(await s.runner.chat(ask(pretend({ choice: { pictures: 'm-2' } }))).result).toEqual(refusal('model-not-available'))
  })

  it('each choice says what this conversation gets from it; the list stays although nobody can look', async () => {
    const s = await scene({ granted: AGREED, offer: { ...OFFER, images: null, models: [LOCAL] } })
    expect(choicesOf(s, wantOf(withPhoto())).map((choice) => choice.availability)).toEqual([
      { state: 'unavailable', reason: 'images-not-supported' },
      { state: 'unavailable', reason: 'images-not-supported' },
    ])
  })
})

describe('a conversation whose photos no longer fit', () => {
  /** The hub finds the first request too long; what is asked next has no photo any more. */
  const shortened = async (granted = AGREED, turns = LATER) => {
    const s = await scene({ granted })
    const run = s.runner.chat(withPhoto({ turns, choice: { chat: 'm-1' } }))
    const first = await sentBy(s)
    first.begin()
    first.write({ type: 'error', failure: 'too-long' })
    await flush()
    return { run, second: s.rig.hub.chat[1] }
  }

  it('is one without photos: the picked model answers it, under its own agreement', async () => {
    const { run, second } = await shortened()
    expect(second?.request()).toMatchObject({ model: 'm-1', acceptedReach: 'hub-local', accepted: [], acceptedImages: [], turns: [{ text: 'And its name' }] })
    if (second === undefined) throw new Error('not asked again')
    second.begin()
    answer(second, 'hub-local')
    expect(await run.result).toMatchObject({ status: 'done', reach: 'hub-local', droppedTurns: 2 })
  })

  it.each([
    ['granted', 2],
    ['declined', 1],
  ] as const)('is asked about where the person did not agree to its texts, and sent only after a yes (%s)', async (answers, requests) => {
    const s = await scene({ granted: [away(), yesToPhoto('a', 'model-x')], answers })
    const run = s.runner.chat(withPhoto({ turns: LATER, choice: { chat: 'm-2' } }))
    const first = await sentBy(s)
    first.begin()
    first.write({ type: 'error', failure: 'too-long' })
    await flush()
    expect(s.asked).toMatchObject([{ photos: null, destinations: [{ destinationId: 'model-x' }] }])
    expect(s.rig.hub.chat).toHaveLength(requests)
    if (answers === 'declined') expect(await run.result).toEqual({ status: 'consent-needed', for: 'text', reach: 'hub-cloud' })
    else expect(s.rig.hub.chat[1]?.request()).toMatchObject({ accepted: [mark('model-x')], acceptedImages: [] })
  })

  it('is measured by the limits of the hub for photos, and never sent when its last message alone is too long', async () => {
    const s = await scene({ granted: AGREED })
    const run = s.runner.chat(withPhoto({ turns: [...LATER.slice(0, 2), said('x'.repeat(1001))], choice: { chat: 'm-1' } }))
    expect(await run.result).toMatchObject({ status: 'too-long', limits: { maxInputChars: 1000 } })
    expect(s.rig.hub.chat).toEqual([])
  })
})
