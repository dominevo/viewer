/** The hub's shapes of planning#1665 as its release has them, with what its own route writes, and a hub from before it. */
import { describe, expect, it } from 'vitest'

import { parseAiFailure } from '../kit-ai-parse.js'
import type { AiGenerateInput, AiTranslateInput } from '../kit-ai-types.js'
import { answer, ask, choicesOf, groupOffer, HOME, HOME_CANDIDATE, mark, online, scene, sentBy, WANT, yesTo, type Scene, type SceneOptions } from './kit-ai-chat-pipe-rig.js'
import { flush, LIMITS } from './kit-ai-fakes.js'
import { hubAvailable, HUB_CHAT_OFFER } from './kit-ai-hub-fakes.js'

const PLACE = { usesYourData: false, owner: 'house', resting: false, restingUntil: null }
const AT_HOME = { ...PLACE, reach: 'hub-local', destinationId: '8377ca43cccb76a731eb143d2f958ffb', provider: 'Local' }
const AWAY = { ...PLACE, reach: 'hub-cloud', destinationId: 'b57279cccf11ec11fd6b397a6a63f778', provider: 'Online' }
const PHOTO_LIMITS = { maxPerRun: 4, maxBytes: 2_097_152, maxTotalBytes: 8_388_608, mimeTypes: ['image/jpeg'] }
const FIRST_ID = 'm-2b7a95c772403c967c23116cebbb9b'
const SECOND_ID = 'm-c570d915bab228f7f7a57b87521526'
const FEATURES = ['home-questions', 'home-changes']
/** `twoModels` of the hub's own fixture. */
const TWO_MODELS = {
  maxTurns: 40,
  maxTotalChars: 6000,
  maxOutputChars: 4000,
  text: [AT_HOME, AWAY],
  images: { ...AWAY, ...PHOTO_LIMITS },
  models: [
    { ...AT_HOME, id: FIRST_ID, label: 'test profile', images: null, abilities: ['chat'], features: FEATURES, contextTokens: null },
    { ...AWAY, id: SECOND_ID, label: 'Second', images: PHOTO_LIMITS, abilities: ['chat', 'pictures'], features: FEATURES, contextTokens: null },
  ],
  tools: [],
}
const NAMED = { id: FIRST_ID, label: 'test profile' }
const finalScene = (over: SceneOptions = {}) => scene({ device: false, offer: TWO_MODELS, ...over })

/** What the app gets from a chat whose answer ends with this line. */
async function ended(line: Readonly<Record<string, unknown>>) {
  const s = await finalScene()
  const run = s.runner.chat(ask())
  const sent = await sentBy(s)
  sent.begin()
  sent.write({ type: 'text', delta: 'Yes' })
  sent.write(line)
  return run.result
}

describe('the end of an answer', () => {
  const DONE = { type: 'done', truncated: false, usage: { inputTokens: 30, outputTokens: 12 }, reach: 'hub-local', model: NAMED }

  it('names the model by the id the hub keeps a choice under', async () => {
    expect(await ended(DONE)).toEqual({ status: 'done', reach: 'hub-local', text: 'Yes', truncated: false, droppedTurns: 0, answeredBy: NAMED })
  })

  it.each([
    ['declined', 'declined'],
    ['nobody-asked', 'nobody-asked'],
    ['a-later-word', 'other'],
    [7, 'other'],
  ])('says that the data of the house was left out (%s)', async (homeLeftOut, told) => {
    expect(await ended({ ...DONE, homeLeftOut })).toMatchObject({ status: 'done', homeLeftOut: told })
  })

  it('says nothing of the house when nothing was left out', async () => {
    expect(await ended({ ...DONE, homeLeftOut: null })).not.toHaveProperty('homeLeftOut')
  })
})

describe('a limit', () => {
  it.each([
    ['its own, per minute', { retryAfterMs: 60_000, limit: 'runs-per-minute' }, { retryAfterMs: 60_000, limit: 'runs-per-minute' }],
    ['its own, per day', { retryAfterMs: null, limit: 'tokens-per-day' }, { retryAfterMs: null, limit: 'tokens-per-day' }],
    ['a word of a later hub', { retryAfterMs: 5, limit: 'per-moon' }, { retryAfterMs: 5 }],
    ['every account rests', { retryAfterMs: 5, reason: 'quotas-resting', retryAt: 9 }, { retryAfterMs: 5, reason: 'quotas-resting', retryAt: 9 }],
    ['every account rests, nobody knows until when', { retryAfterMs: null, reason: 'quotas-resting', retryAt: null }, { retryAfterMs: null, reason: 'quotas-resting', retryAt: null }],
  ])('is one object for every verb: %s', async (_name, said, told) => {
    expect(parseAiFailure({ status: 'limit-reached', ...said }, LIMITS)).toEqual({ status: 'limit-reached', ...told })
    expect(await ended({ type: 'error', failure: 'limit-reached', ...said })).toEqual({ status: 'limit-reached', ...told })
  })
})

it('a photo that could not be read is named by its id, and by nothing else', () => {
  expect(parseAiFailure({ status: 'error', photo: 'chat.x' }, LIMITS)).toEqual({ status: 'error', photo: 'chat.x' })
  for (const photo of [undefined, null, 7, '', 'x'.repeat(2001)]) expect(parseAiFailure({ status: 'error', photo }, LIMITS)).toEqual({ status: 'error' })
  expect(parseAiFailure({ status: 'busy', photo: 'chat.x' }, LIMITS)).toEqual({ status: 'busy' })
})

describe('who answers', () => {
  it('is listed by the ids of the hub, with the photos as one of its places plus the limits', async () => {
    const s = await finalScene({ granted: [HOME, yesTo(AWAY.destinationId)] })
    expect(choicesOf(s, WANT)).toMatchObject([
      { id: FIRST_ID, images: null },
      { id: SECOND_ID, images: { maxPerRun: 4, maxBytes: 2_097_152 } },
    ])
    void s.runner.chat(ask({ choice: { chat: SECOND_ID } }))
    expect((await sentBy(s)).request()).toMatchObject({ model: SECOND_ID })
  })

  it('stays the one that was chosen when that one is gone: it is said, and nobody is asked in its place', async () => {
    const s = await finalScene()
    const gone = { chat: 'm-00000000000000000000000000000' }
    expect(s.runner.availability({ ...WANT, choice: gone })).toEqual({ state: 'unavailable', reason: 'model-not-available' })
    expect(await s.runner.chat(ask({ choice: gone })).result).toEqual({ status: 'unavailable', reason: 'model-not-available' })
    expect(s.rig.hub.runs()).toBe(0)
  })

  it('that the hub finds gone in the middle is said in the same words, and is not sent again', async () => {
    const s = await finalScene()
    const run = s.runner.chat(ask({ choice: { chat: FIRST_ID } }))
    const sent = await sentBy(s)
    sent.begin()
    sent.write({ type: 'error', failure: 'model-not-available' })
    expect(await run.result).toEqual({ status: 'unavailable', reason: 'model-not-available' })
    expect(s.rig.hub.runs()).toBe(1)
  })

  it.each(['device', 'auto'])('is never a model that calls itself %s: that word is taken', async (id) => {
    const s = await finalScene({ offer: { ...TWO_MODELS, models: [{ ...TWO_MODELS.models[0], id }, TWO_MODELS.models[1]] } })
    expect(choicesOf(s, WANT).map((choice) => choice.id)).toEqual([SECOND_ID])
  })
})

describe('the answer about the data of the house', () => {
  it('names somebody: with nobody named the hub is told nothing', async () => {
    const s = await finalScene({ home: 'allow' })
    void s.runner.chat(ask())
    const sent = await sentBy(s)
    sent.begin()
    sent.write({ type: 'error', failure: 'consent-needed', for: 'home', destinations: [{ ...AWAY, isNew: true }] })
    await flush()
    expect(s.rig.hub.homeAnswers).toEqual([{ destinations: [mark(AWAY.destinationId)], answer: 'allow' }])
    expect(await s.rig.engine.chat?.answerHome?.([], 'allow')).toBe(false)
    expect(s.rig.hub.homeAnswers).toHaveLength(1)
  })
})

const TEXT: AiGenerateInput = { prompt: 'A question', languages: ['en'] }
const WORDS: AiTranslateInput = { texts: ['one', 'two'], from: 'en', to: 'it' }
const SCHEMA = { type: 'object', properties: { ok: { type: 'boolean' } } } as const
const cloudHub = (chat: unknown) => ({ granted: ['hub-cloud' as const, HOME, yesTo('a')], hub: hubAvailable('hub-cloud', chat) })

/** Every verb that is no chat, and the call of the hub it makes. */
const VERBS = [
  { verb: 'generate', start: (s: Scene) => s.runner.generate(TEXT), sent: (s: Scene) => s.rig.hub.generate, gave: { result: { kind: 'text', text: 'Yes', truncated: false } } },
  { verb: 'stream', start: (s: Scene) => s.runner.stream({ ...TEXT, onText: () => undefined }), sent: (s: Scene) => s.rig.hub.generate, gave: { result: { kind: 'text', text: 'Yes', truncated: false } } },
  { verb: 'structured', start: (s: Scene) => s.runner.structured({ ...TEXT, schema: SCHEMA }), sent: (s: Scene) => s.rig.hub.generate, gave: { result: { kind: 'value', value: { ok: true } } } },
  { verb: 'translate', start: (s: Scene) => s.runner.translate(WORDS), sent: (s: Scene) => s.rig.hub.translate, gave: { texts: ['uno', 'due'], engine: 'model' } },
]

describe.each(VERBS)('a text that is no chat: $verb', ({ start, sent, gave }) => {
  const asked = async (over: SceneOptions) => {
    const s = await finalScene(over)
    const run = start(s)
    await flush()
    const [call] = sent(s)
    if (call === undefined) throw new Error('nothing was sent')
    return { run, call }
  }

  it('names the online places the person agreed to, and only those', async () => {
    const { call } = await asked(cloudHub(groupOffer(online('a'), online('b'))))
    expect(call.input).toMatchObject({ acceptedReach: 'hub-cloud', accepted: [mark('a')] })
  })

  it.each([
    ['the first of the list was not agreed to by name', groupOffer(online('b'), online('a'))],
    ['the first may now use what is sent', groupOffer(online('a', { usesYourData: true }))],
    ['nobody online is on the list', groupOffer(HOME_CANDIDATE)],
  ])('names nobody when %s: the hub then takes one place', async (_name, offer) => {
    const { call } = await asked(cloudHub(offer))
    expect(call.input).toMatchObject({ acceptedReach: 'hub-cloud' })
    expect(call.input).not.toHaveProperty('accepted')
  })

  it('names nobody to a hub from before, which would refuse the request', async () => {
    const { call } = await asked(cloudHub({ ...HUB_CHAT_OFFER, text: online('a') }))
    expect(call.input).not.toHaveProperty('accepted')
  })

  it('says which model answered when the hub does, and nothing when it does not', async () => {
    const told = await asked(cloudHub(groupOffer(online('a'))))
    told.call.answer({ status: 'done', reach: 'hub-cloud', model: NAMED, ...gave })
    expect(await told.run.result).toMatchObject({ status: 'done', reach: 'hub-cloud', answeredBy: NAMED })
    const silent = await asked(cloudHub(groupOffer(online('a'))))
    silent.call.answer({ status: 'done', reach: 'hub-cloud', ...gave })
    expect(await silent.run.result).not.toHaveProperty('answeredBy')
  })

  it('whose place changed meanwhile needs a yes, with no word of a chat', async () => {
    const { run, call } = await asked(cloudHub(groupOffer(online('a'))))
    call.answer({ status: 'consent-needed', reach: 'hub-cloud', for: 'text', destinations: [online('b')] })
    expect(await run.result).toEqual({ status: 'consent-needed', reach: 'hub-cloud' })
  })
})

describe('a hub from before this release', () => {
  it('serves no chat, says so, and is sent none', async () => {
    const s = await finalScene({ offer: { ...HUB_CHAT_OFFER, text: HOME_CANDIDATE } })
    expect(s.runner.availability(WANT)).toEqual({ state: 'unavailable', reason: 'not-supported' })
    expect(s.runner.availability({ ...WANT, choice: { chat: FIRST_ID } })).toEqual({ state: 'unavailable', reason: 'not-supported' })
    expect(s.runner.chatChoices(WANT)).toEqual([])
    expect(await s.runner.chat(ask()).result).toEqual({ status: 'unavailable', reason: 'not-supported' })
    expect(s.rig.hub.runs()).toBe(0)
  })
})

describe('a conversation the app does not name', () => {
  it('is not named to the hub', async () => {
    const s = await finalScene()
    const run = s.runner.chat(ask())
    const sent = await sentBy(s)
    expect(sent.request()).not.toHaveProperty('conversation')
    sent.begin()
    answer(sent, 'hub-local')
    expect(await run.result).toMatchObject({ status: 'done' })
  })
})
