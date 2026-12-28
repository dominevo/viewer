/** What the person agreed to in ONE conversation: each photo, and the earlier messages (planning#1665). The kit asks, keeps and decides. */
import { describe, expect, it } from 'vitest'

import type { AiChatInput } from '../kit-ai-types.js'
import { ask, askConsent, away, groupOffer, HOME, HOME_PHOTOS, mark, OFFER, online, replied, said, scene, sentBy, wantOf, yesTo, yesToPhoto } from './kit-ai-chat-pipe-rig.js'
import { flush } from './kit-ai-fakes.js'

const chat = (over: Partial<AiChatInput> = {}): AiChatInput => ask({ conversation: 'c-1', ...over })
const oneYes = { conversation: 'c-1', turns: [said('What is it', ['p-1'])] }

describe('a photo that goes online', () => {
  it('is asked about by itself, and the yes is for that photo, that provider and that conversation', async () => {
    const s = await scene({ granted: [HOME, yesTo('model-x')], answers: 'granted' })
    const input = chat(oneYes)
    expect(await s.runner.chat(input).result).toEqual({ status: 'consent-needed', for: 'images', reach: 'hub-cloud' })
    expect(s.rig.hub.runs()).toBe(0)
    expect(await s.tap(wantOf(input))).toBe('granted')
    expect(s.consent.state().granted).toContainEqual(yesToPhoto('p-1', 'model-p'))
    expect(s.runner.availability(wantOf(input))).toMatchObject({ state: 'available' })
    void s.runner.chat(input)
    expect((await sentBy(s)).request()).toMatchObject({ acceptedReach: 'hub-cloud', accepted: [], acceptedImages: [mark('model-p')] })
  })

  it.each([
    ['another photo', chat({ turns: [said('And this', ['p-2'])] })],
    ['a second photo beside it', chat({ turns: [said('Both', ['p-1', 'p-2'])] })],
    ['another conversation', chat({ ...oneYes, conversation: 'c-2' })],
    ['another provider', chat({ ...oneYes, choice: { chat: 'hub:m-2' } })],
    ['no conversation at all', ask({ turns: oneYes.turns })],
  ])('asks again for %s, and nothing is sent before', async (_name, input) => {
    const s = await scene({ granted: [HOME, yesTo('model-x'), yesTo('model-p'), yesToPhoto('p-1', 'model-p')] })
    expect(s.runner.availability(wantOf(input))).toEqual({ state: 'consent-needed', reach: 'hub-cloud' })
    expect(await s.runner.chat(input).result).toMatchObject({ status: 'consent-needed', for: 'images' })
    expect(s.rig.hub.runs()).toBe(0)
  })

  it('asks again when the provider’s mark was switched on since', async () => {
    const s = await scene({ granted: [yesToPhoto('p-1', 'model-p')], offer: { ...OFFER, images: { ...OFFER.images, usesYourData: true } } })
    expect(await s.runner.chat(chat(oneYes)).result).toMatchObject({ status: 'consent-needed', for: 'images' })
  })

  it('a yes nobody could keep is not asked for: without a conversation the answer is no, with no sheet', async () => {
    const s = await scene({ granted: [HOME], answers: 'granted' })
    expect(await s.tap(wantOf(ask({ turns: oneYes.turns })))).toBe('declined')
    expect(await s.tap({ task: 'chat', languages: ['en'], images: true, conversation: 'c-1' })).toBe('declined')
    expect(s.asked).toEqual([])
  })

  it('that now goes to another provider: the hub says so, the same sheet asks, and the run goes on', async () => {
    const s = await scene({ granted: [away(), yesToPhoto('p-1', 'model-p')], answers: 'granted' })
    void s.runner.chat(chat(oneYes))
    askConsent(await sentBy(s), 'images', online('model-q'))
    await flush()
    expect(s.asked).toMatchObject([{ photos: ['p-1'], destinations: [{ destinationId: 'model-q' }] }])
    expect(s.rig.hub.chat[1]?.request()).toMatchObject({ acceptedImages: [mark('model-q')], turns: [{ images: ['photo-1'] }] })
  })

  it('a photo for a model at home is asked about once for all, and has no pair', async () => {
    const s = await scene({ granted: [HOME], offer: { ...OFFER, images: { ...OFFER.images, reach: 'hub-local' } }, answers: 'granted' })
    expect(await s.runner.chat(chat(oneYes)).result).toMatchObject({ status: 'consent-needed', for: 'images', reach: 'hub-local' })
    expect(await s.tap(wantOf(chat(oneYes)))).toBe('granted')
    expect(s.consent.state().granted).toContainEqual(HOME_PHOTOS)
    void s.runner.chat(chat({ conversation: 'c-2', turns: [said('Another', ['p-9'])] }))
    expect((await sentBy(s)).request()).toMatchObject({ acceptedReach: 'hub-local', acceptedImages: [] })
  })
})

describe('a conversation that leaves this phone', () => {
  const LATER = [said('My secret'), replied('Noted'), said('And now')]
  const HUB = { chat: 'hub:m-1' }

  it('asks in that conversation although the place was agreed to, says that the earlier messages go, and only once', async () => {
    const s = await scene({ answers: 'granted' })
    const first = s.runner.chat(chat({ turns: [LATER[0] ?? said('')] }))
    s.phone.runs.chat[0]?.finish({ status: 'done', value: { text: 'Noted', truncated: false } })
    expect(await first.result).toMatchObject({ status: 'done', reach: 'device' })

    const input = chat({ turns: LATER, choice: HUB })
    expect(s.runner.availability(wantOf(input))).toEqual({ state: 'consent-needed', reach: 'hub-local' })
    expect(await s.runner.chat(input).result).toMatchObject({ status: 'consent-needed' })
    expect(s.rig.hub.runs()).toBe(0)
    expect(await s.tap(wantOf(input))).toBe('granted')
    expect(s.asked).toMatchObject([{ earlier: true, conversation: 'c-1' }])
    void s.runner.chat(input)
    await sentBy(s)
    expect(s.runner.availability(wantOf(input))).toMatchObject({ state: 'available' })
  })

  it('asks also for an online model agreed to, and when Automatic falls back to the hub', async () => {
    const s = await scene()
    expect(await s.runner.chat(chat({ turns: LATER, choice: { chat: 'hub:m-2' } })).result).toMatchObject({ status: 'consent-needed', reach: 'hub-cloud' })
    s.phone.set({ state: 'unavailable', reason: 'system-setting-off' })
    expect(await s.runner.chat(chat({ turns: LATER })).result).toMatchObject({ status: 'consent-needed', reach: 'hub-local' })
    expect(s.rig.hub.runs()).toBe(0)
  })

  it('asks again after this phone answered in it once more', async () => {
    const s = await scene({ granted: [HOME, away()] })
    expect(s.runner.availability(wantOf(chat({ turns: LATER, choice: HUB })))).toMatchObject({ state: 'available' })
    void s.runner.chat(chat({ turns: LATER, choice: { chat: 'device' } }))
    expect(s.runner.availability(wantOf(chat({ turns: LATER, choice: HUB })))).toMatchObject({ state: 'consent-needed' })
    await flush()
    expect(s.store.writes.at(-1)?.record.granted).toContainEqual({ kind: 'conversation', conversation: 'c-1', away: false })
  })

  it('asks when the kit does not know the conversation: not known is not a yes', async () => {
    const s = await scene()
    expect(await s.runner.chat(chat({ conversation: 'never-seen', turns: LATER, choice: HUB })).result).toMatchObject({ status: 'consent-needed' })
  })

  it('asks nothing of a conversation that began on the hub, nor of a first message', async () => {
    const s = await scene()
    void s.runner.chat(chat({ choice: HUB }))
    await sentBy(s)
    expect(s.runner.availability(wantOf(chat({ turns: LATER, choice: HUB })))).toMatchObject({ state: 'available' })
    expect(s.asked).toEqual([])
  })

  it('a no leaves everything where it was', async () => {
    const s = await scene()
    const input = chat({ turns: LATER, choice: HUB })
    expect(await s.tap(wantOf(input))).toBe('declined')
    expect(await s.runner.chat(input).result).toMatchObject({ status: 'consent-needed' })
    expect(s.consent.state().granted).toEqual([HOME, yesTo('model-x')])
    expect(s.rig.hub.runs()).toBe(0)
  })

  it('and a new group are one question', async () => {
    const s = await scene({ granted: [], offer: groupOffer(online('a'), online('b')), device: false, answers: 'granted' })
    const input = chat({ turns: LATER })
    expect(await s.tap(wantOf(input))).toBe('granted')
    expect(s.asked).toHaveLength(1)
    expect(s.runner.availability(wantOf(input))).toMatchObject({ state: 'available' })
  })

  it.each([4, '', null])('a conversation that is no name (%s) is the app’s mistake', async (conversation) => {
    const s = await scene()
    const broken: AiChatInput = Object.assign(ask(), { conversation })
    expect(await s.runner.chat(broken).result).toEqual({ status: 'error' })
  })
})
