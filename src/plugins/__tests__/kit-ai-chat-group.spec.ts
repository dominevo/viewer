/** The hub's Automatic is a list, and the person says yes to all of it once (planning#1665, contract section L). */
import { describe, expect, it } from 'vitest'

import { parseHubChat } from '../kit-ai-hub-offer.js'
import { answer, ask, askConsent, choicesOf, groupOffer, HOME, HOME_CANDIDATE, mark, OFFER, online, scene, sentBy, WANT, yesTo } from './kit-ai-chat-pipe-rig.js'
import { flush } from './kit-ai-fakes.js'
import { HUB_CHAT_OFFER, HUB_LIMITS, hubAvailable } from './kit-ai-hub-fakes.js'

const A = online('a')
const B = online('b')
const C = online('c')
const NEEDS = { state: 'consent-needed', reach: 'hub-cloud' }

describe('the list a hub offers', () => {
  const text = (value: unknown) => parseHubChat({ ...HUB_CHAT_OFFER, text: value }, HUB_LIMITS)?.text

  it('is read whole, in the hub’s order, with whose account it is and until when it rests', () => {
    const resting = { ...B, owner: 'mine', resting: true, restingUntil: 1_900_000_000_000 } as const
    expect(text([HOME_CANDIDATE, { ...A, usesYourData: true }, resting])).toEqual([HOME_CANDIDATE, { ...A, usesYourData: true }, resting])
  })

  it('is the only form: one destination on its own, or an empty list, is a hub without chat', () => {
    for (const value of [{ ...A }, [], undefined, null, 'a']) expect(parseHubChat({ ...HUB_CHAT_OFFER, text: value }, HUB_LIMITS)).toBeNull()
  })

  it.each([
    ['no mark', { usesYourData: undefined }],
    ['a mark that is no yes or no', { usesYourData: 'no' }],
    ['no owner', { owner: undefined }],
    ['an owner nobody knows', { owner: 'neighbour' }],
    ['no id', { destinationId: '' }],
    ['an id too long for the request', { destinationId: 'x'.repeat(201) }],
    ['a reach of the device', { reach: 'device' }],
    ['no word on resting', { resting: undefined }],
  ])('leaves out a member with %s, so it can never be agreed to', (_name, over) => {
    expect(text([{ ...A, ...over }, B])).toEqual([B])
  })

  it('never marks a model at home, and keeps at most twenty', () => {
    expect(text([{ ...HOME_CANDIDATE, usesYourData: true }])).toEqual([HOME_CANDIDATE])
    expect(text(Array.from({ length: 25 }, (_, index) => online(`d-${index}`)))).toHaveLength(20)
  })
})

describe('one yes for the group', () => {
  it('names every member in one sheet and is sent as pairs', async () => {
    const s = await scene({ device: false, granted: [], offer: groupOffer(A, { ...B, usesYourData: true }, C), answers: 'granted' })
    expect(s.runner.availability(WANT)).toEqual(NEEDS)
    expect(await s.tap(WANT)).toBe('granted')
    expect(s.asked.map((need) => need.destinations.map((one) => [one.destinationId, one.usesYourData]))).toEqual([[['a', false], ['b', true], ['c', false]]])
    void s.runner.chat(ask())
    const request = (await sentBy(s)).request()
    expect(request).toMatchObject({ acceptedReach: 'hub-cloud', accepted: [mark('a'), mark('b', true), mark('c')], acceptedImages: [] })
    expect(Object.keys(Object(request))).not.toContain('acceptedDestinationId')
  })

  it('nothing is sent before it', async () => {
    const s = await scene({ device: false, granted: [], offer: groupOffer(A, B) })
    expect(await s.runner.chat(ask()).result).toEqual({ status: 'consent-needed', reach: 'hub-cloud', for: 'text' })
    expect(await s.tap(WANT)).toBe('declined')
    expect(await s.runner.chat(ask()).result).toMatchObject({ status: 'consent-needed' })
    expect(s.rig.hub.runs()).toBe(0)
  })

  it.each([
    ['a member removed', [B]],
    ['the order changed', [C, B, A]],
    ['the first one resting', [{ ...A, resting: true }, B, C]],
  ])('%s asks nothing', async (_name, members) => {
    const s = await scene({ device: false, granted: [yesTo('a'), yesTo('b'), yesTo('c')], offer: groupOffer(...members) })
    expect(s.runner.availability(WANT)).toMatchObject({ state: 'available' })
    void s.runner.chat(ask())
    expect((await sentBy(s)).request()).toMatchObject({ accepted: members.map(({ destinationId }) => mark(destinationId)) })
    expect(s.asked).toEqual([])
  })

  it.each([
    ['a new member', online('new')],
    ['a mark switched on later', { ...A, usesYourData: true }],
  ])('%s asks again when it is the one that would answer', async (_name, first) => {
    const s = await scene({ device: false, granted: [yesTo('a'), yesTo('b')], offer: groupOffer(first, B) })
    expect(s.runner.availability(WANT)).toEqual(NEEDS)
    expect(await s.runner.chat(ask()).result).toMatchObject({ status: 'consent-needed' })
    expect(s.rig.hub.runs()).toBe(0)
  })

  it('sends no pair for a member that was not agreed to, nor for one whose mark changed', async () => {
    const s = await scene({ device: false, granted: [yesTo('a'), yesTo('b')], offer: groupOffer(A, { ...B, usesYourData: true }, C) })
    void s.runner.chat(ask())
    expect((await sentBy(s)).request()).toMatchObject({ accepted: [mark('a')] })
  })

  it('a model at home has no pair, and the reach says that nothing online was agreed to', async () => {
    const s = await scene({ device: false, granted: [HOME], offer: groupOffer(HOME_CANDIDATE, A) })
    void s.runner.chat(ask())
    expect((await sentBy(s)).request()).toMatchObject({ acceptedReach: 'hub-local', accepted: [], acceptedImages: [] })
  })

  it('a model that was picked sends a list of one, and its yes is no yes to the group', async () => {
    const s = await scene({ granted: [yesTo('model-x')], offer: groupOffer(A), device: false })
    void s.runner.chat(ask({ choice: { chat: 'hub:m-2' } }))
    expect((await sentBy(s)).request()).toMatchObject({ model: 'm-2', accepted: [mark('model-x')] })
    expect(s.runner.availability(WANT)).toEqual(NEEDS)
  })
})

describe('a hub that stops at a member nobody agreed to', () => {
  const started = async (answers: 'granted' | 'declined') => {
    const s = await scene({ device: false, granted: [yesTo('a')], offer: groupOffer(A), answers })
    const run = s.runner.chat(ask())
    askConsent(await sentBy(s), 'text', A, B)
    await flush()
    return { s, run }
  }

  it('has the same sheet opened with its whole list, and the run goes on after the yes', async () => {
    const { s, run } = await started('granted')
    expect(s.asked.map((need) => need.destinations.map((one) => one.destinationId))).toEqual([['a', 'b']])
    const second = s.rig.hub.chat[1]
    expect(second?.request()).toMatchObject({ accepted: [mark('a'), mark('b')], turns: [{ text: 'A question' }] })
    second?.begin()
    if (second !== undefined) answer(second, 'hub-cloud')
    expect(await run.result).toMatchObject({ status: 'done', text: 'Yes' })
  })

  it('ends there after a no: nothing more is sent, and nothing is kept', async () => {
    const { s, run } = await started('declined')
    expect(await run.result).toEqual({ status: 'consent-needed', for: 'text', reach: 'hub-cloud' })
    expect(s.rig.hub.chat).toHaveLength(1)
    expect(s.consent.state().granted).toEqual([yesTo('a')])
  })

  it('is asked again without a sheet for what was agreed to since the offer was read', async () => {
    const s = await scene({ device: false, granted: [yesTo('a'), yesTo('b')], offer: groupOffer(A) })
    void s.runner.chat(ask())
    askConsent(await sentBy(s), 'text', A, B)
    await flush()
    expect(s.asked).toEqual([])
    expect(s.rig.hub.chat[1]?.request()).toMatchObject({ accepted: [mark('a'), mark('b')] })
  })

  it('is not asked for ever: one that names what it was just sent ends the run', async () => {
    const s = await scene({ device: false, granted: [yesTo('a')], offer: groupOffer(A), answers: 'granted' })
    const run = s.runner.chat(ask())
    askConsent(await sentBy(s), 'text', A)
    expect(await run.result).toMatchObject({ status: 'consent-needed' })
    expect(s.asked).toEqual([])
    expect(s.rig.hub.chat).toHaveLength(1)
  })

  it('waits for the person as long as they take, and a cancel takes the question back', async () => {
    const s = await scene({ device: false, granted: [yesTo('a')], offer: groupOffer(A) })
    let settle: (value: 'granted') => void = () => undefined
    const slow = new Promise<'granted'>((resolve) => (settle = resolve))
    // A sheet that stays open for longer than any bound of a run.
    const held = s.consent.request({ kind: 'chat', destinations: [B], photos: null, conversation: null, earlier: false, picked: false, every: true }, () => slow)
    const run = s.runner.chat(ask())
    askConsent(await sentBy(s), 'text', A, B)
    await flush()
    // The offer is read again after such an answer; the run does not wait for it.
    s.rig.hub.availability[1]?.answer(hubAvailable('hub-local', groupOffer(A, B)))
    await flush()
    s.rig.time.advance(60 * 60_000)
    settle('granted')
    await held
    await flush()
    expect(s.rig.hub.chat).toHaveLength(2)
    run.cancel()
    expect(await run.result).toEqual({ status: 'cancelled' })
    expect(s.withdrawn()).toBe(0)
  })

  it('that asks about home data is a value of its own: no sheet of the shell can answer it', async () => {
    const s = await scene({ device: false, granted: [yesTo('a')], offer: groupOffer(A), answers: 'granted' })
    const run = s.runner.chat(ask())
    askConsent(await sentBy(s), 'home', A)
    expect(await run.result).toEqual({ status: 'consent-needed', for: 'home', reach: 'hub-cloud' })
    expect(s.asked).toEqual([])
  })

  it('that names one destination and no list is not understood', async () => {
    const s = await scene({ device: false, granted: [yesTo('a')], offer: groupOffer(A), answers: 'granted' })
    const run = s.runner.chat(ask())
    const sent = await sentBy(s)
    sent.begin()
    sent.write({ type: 'error', failure: 'consent-needed', reach: 'hub-cloud', destinationId: 'b', provider: 'B' })
    expect(await run.result).toEqual({ status: 'error' })
    expect(s.asked).toEqual([])
  })
})

describe('free quotas that all rest', () => {
  it.each([1_900_000_000_000, null])('reach the app as their own reason, with the time (%s)', async (retryAt) => {
    const s = await scene({ device: false, granted: [yesTo('a')], offer: groupOffer(A) })
    const run = s.runner.chat(ask())
    const sent = await sentBy(s)
    sent.begin()
    sent.write({ type: 'error', failure: 'limit-reached', reason: 'quotas-resting', retryAt })
    expect(await run.result).toEqual({ status: 'limit-reached', reason: 'quotas-resting', retryAt, retryAfterMs: null })
  })

  it('are not the person’s own limit, which has no such reason', async () => {
    const s = await scene({ device: false, granted: [yesTo('a')], offer: groupOffer(A) })
    const run = s.runner.chat(ask())
    const sent = await sentBy(s)
    sent.begin()
    sent.write({ type: 'error', failure: 'limit-reached', retryAfterMs: 500, reason: 'made-up' })
    expect(await run.result).toEqual({ status: 'limit-reached', retryAfterMs: 500 })
  })
})

describe('what an app reads of each choice', () => {
  it('is whose account it is and whether its provider may use what is sent', async () => {
    const marked = { ...OFFER, models: [OFFER.models[0], { ...OFFER.models[1], usesYourData: true }] }
    const s = await scene({ offer: marked })
    expect(choicesOf(s, WANT)).toMatchObject([
      { id: 'device', owner: null, usesYourData: false },
      { id: 'hub:m-1', owner: 'house', usesYourData: false },
      { id: 'hub:m-2', owner: 'mine', usesYourData: true, abilities: ['chat', 'pictures'] },
    ])
  })
})
