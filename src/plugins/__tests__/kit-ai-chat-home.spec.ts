/** The data of the house in a chat (planning#1665, contract section L): the shell asks, the hub keeps the answer, the same run goes on. */
import type { AiSchema } from '@dominevo/types'
import { describe, expect, it } from 'vitest'

import { createAiShell } from '../kit-ai-shell.js'
import { AI_CONSENT_HOLD_MS } from '../kit-ai-timers.js'
import type { AiChatProgress } from '../kit-ai-types.js'
import { answer, ask, askConsent, groupOffer, HOME_CANDIDATE, mark, online, PHOTOS, scene, sentBy, yesTo, type Scene, type SceneOptions } from './kit-ai-chat-pipe-rig.js'
import { fakeConsentStore, flush } from './kit-ai-fakes.js'
import { hubAvailable, hubRig } from './kit-ai-hub-fakes.js'

const A = online('a', { usesYourData: true })
const B = online('b')
const NEEDS_HOME = { status: 'consent-needed', for: 'home', reach: 'hub-cloud' }
const GRANTED = [yesTo('a', true), yesTo('b')]

const homeScene = (over: SceneOptions = {}): Promise<Scene> => scene({ device: false, granted: GRANTED, offer: groupOffer(A, B), ...over })
async function answered(s: Scene, at: number): Promise<void> {
  await flush()
  const sent = s.rig.hub.chat[at]
  if (sent === undefined) throw new Error(`no request ${at + 1}`)
  sent.begin()
  answer(sent, 'hub-cloud')
}

describe('a model that wants to read the house', () => {
  it.each(['allow', 'not-this-time'] as const)('%s goes to the hub with every online mark, and the same chat goes on', async (home) => {
    const s = await homeScene({ home })
    const run = s.runner.chat(ask())
    askConsent(await sentBy(s), 'home', A, B, HOME_CANDIDATE)
    await flush()
    expect(s.homeAsked.map((list) => list.map((one) => [one.destinationId, one.usesYourData, one.isNew]))).toEqual([[['a', true, true], ['b', false, true], ['model-t', false, true]]])
    expect(s.rig.hub.homeAnswers).toEqual([{ destinations: [mark('a', true), mark('b')], answer: home }])
    expect(s.rig.hub.chat[1]?.request()).toMatchObject({ accepted: [mark('a', true), mark('b')], turns: [{ text: 'A question' }] })
    await answered(s, 1)
    expect(await run.result).toMatchObject({ status: 'done', text: 'Yes' })
    // It is no yes of the shell's: nothing is kept on the phone.
    expect(s.consent.state().granted).toEqual(GRANTED)
    expect(s.store.writes).toEqual([])
    expect(s.asked).toEqual([])
  })

  it('may have written before it asked: the next answer replaces that text', async () => {
    const s = await homeScene({ home: 'allow' })
    const heard: AiChatProgress[] = []
    const run = s.runner.chat(ask({ onProgress: (progress) => heard.push(progress) }))
    const first = await sentBy(s)
    first.begin()
    first.write({ type: 'text', delta: 'Let me look' })
    askConsent(first, 'home', A)
    await answered(s, 1)
    expect(await run.result).toMatchObject({ status: 'done', text: 'Yes' })
    expect(heard.map((progress) => progress.text)).toEqual(['', 'Let me look', 'Yes'])
  })

  it('is not asked for again once a line was handed to the app', async () => {
    const s = await homeScene({ home: 'allow' })
    const run = s.runner.chat(ask({ onLine: () => undefined }))
    const first = await sentBy(s)
    first.begin()
    first.write({ type: 'step', name: 'x' })
    askConsent(first, 'home', A)
    expect(await run.result).toEqual(NEEDS_HOME)
    expect(s.homeAsked).toEqual([])
  })

  it('ends as consent-needed when nobody answered, and the hub is told nothing', async () => {
    const s = await homeScene()
    const run = s.runner.chat(ask())
    askConsent(await sentBy(s), 'home', A)
    expect(await run.result).toEqual(NEEDS_HOME)
    expect(s.rig.hub.homeAnswers).toEqual([])
    expect(s.rig.hub.chat).toHaveLength(1)
  })

  it('ends there when the hub did not take the answer: nothing counts on a yes it does not have', async () => {
    const s = await homeScene({ home: 'allow' })
    s.rig.hub.refuseHomeAnswers(true)
    const run = s.runner.chat(ask())
    askConsent(await sentBy(s), 'home', A)
    expect(await run.result).toEqual(NEEDS_HOME)
    expect(s.rig.hub.chat).toHaveLength(1)
  })

  it('a no is said again to a hub that used it up, without asking the person again', async () => {
    const s = await homeScene({ home: 'not-this-time' })
    const run = s.runner.chat(ask())
    askConsent(await sentBy(s), 'home', A)
    await flush()
    const second = s.rig.hub.chat[1]
    if (second === undefined) throw new Error('not sent again')
    askConsent(second, 'home', A)
    await answered(s, 2)
    expect(await run.result).toMatchObject({ status: 'done' })
    expect(s.homeAsked).toHaveLength(1)
    expect(s.rig.hub.homeAnswers.map((one) => one.answer)).toEqual(['not-this-time', 'not-this-time'])
  })

  it('a hub that asks again after the yes is not followed; somebody else on the list is a new question', async () => {
    const s = await homeScene({ home: 'allow' })
    const run = s.runner.chat(ask())
    askConsent(await sentBy(s), 'home', A)
    await flush()
    const second = s.rig.hub.chat[1]
    if (second === undefined) throw new Error('not sent again')
    askConsent(second, 'home', A, B)
    await flush()
    expect(s.homeAsked).toHaveLength(2)
    const third = s.rig.hub.chat[2]
    if (third === undefined) throw new Error('not sent again')
    askConsent(third, 'home', B)
    expect(await run.result).toEqual(NEEDS_HOME)
    expect(s.homeAsked).toHaveLength(2)
  })
})

describe('the sheet about the data of the house', () => {
  async function stopped() {
    const rig = hubRig({ photos: PHOTOS })
    await rig.ready(hubAvailable('hub-local', groupOffer(A, B)))
    const store = fakeConsentStore()
    store.put('hub-a:ann', { version: 2, granted: GRANTED })
    const shell = createAiShell<AiSchema>({
      loadEngines: () => ({ engines: [rig.engine], subscribe: () => () => undefined, use: () => undefined, dispose: () => undefined }),
      consentStore: store.store,
      settings: { read: async () => ({ enabled: true, engineChoice: 'automatic' }), write: async () => undefined },
      validate: () => true,
      now: () => 0,
      log: () => undefined,
      timers: rig.time.timers,
      nativeModals: false,
    })
    shell.setSheetHost(true)
    shell.setPerson('hub-a:ann')
    shell.start()
    await flush()
    const app = shell.attach('chat')
    const run = app.chat(ask())
    await flush()
    const [sent] = rig.hub.chat
    if (sent === undefined) throw new Error('not sent')
    sent.begin()
    sent.write({ type: 'error', failure: 'consent-needed', for: 'home', destinations: [{ ...A, isNew: false }, { ...B, isNew: true }] })
    await flush()
    return { rig, shell, app, run, store }
  }

  it('shows whom the hub named, who may use the data and who the hub says is new', async () => {
    const { shell } = await stopped()
    expect(shell.sheet()).toMatchObject({
      home: true,
      reach: 'hub-cloud',
      photos: 0,
      earlier: false,
      fellBack: false,
      destinations: [
        { provider: 'Cloud a', usesYourData: true, isNew: false },
        { provider: 'Cloud b', usesYourData: false, isNew: true },
      ],
    })
  })

  it.each([
    ['granted', 'allow'],
    ['declined', 'not-this-time'],
  ] as const)('%s is %s for the hub, and the chat goes on', async (reply, told) => {
    const s = await stopped()
    s.shell.answerSheet(s.shell.sheet()?.id ?? -1, reply)
    await flush()
    expect(s.rig.hub.homeAnswers).toMatchObject([{ answer: told }])
    expect(s.rig.hub.chat).toHaveLength(2)
    expect(s.store.writes).toEqual([])
  })

  it.each([
    ['the person stops the run', (s: Awaited<ReturnType<typeof stopped>>) => s.run.cancel(), 'cancelled'],
    ['the app is hidden', (s: Awaited<ReturnType<typeof stopped>>) => s.app.setActive(false), 'cancelled'],
    ['the person signs out', (s: Awaited<ReturnType<typeof stopped>>) => s.shell.setPerson(null), 'cancelled'],
    ['nobody answers it in time', (s: Awaited<ReturnType<typeof stopped>>) => s.rig.time.advance(AI_CONSENT_HOLD_MS), 'consent-needed'],
  ])('closes when %s, and that is no answer for the hub', async (_name, end, status) => {
    const s = await stopped()
    const id = s.shell.sheet()?.id ?? -1
    end(s)
    expect(s.shell.sheet()).toBeNull()
    s.shell.answerSheet(id, 'granted')
    expect(await s.run.result).toMatchObject({ status })
    expect(s.rig.hub.homeAnswers).toEqual([])
    expect(s.rig.hub.chat).toHaveLength(1)
  })
})

describe('the answer about the house', () => {
  it('is handed only to the hub of the person who was asked', async () => {
    const s = await homeScene()
    const tell = s.rig.engine.chat?.answerHome ?? null
    if (tell === null) throw new Error('the hub takes no such answer')
    // Nobody was asked yet.
    expect(await tell([mark('a')], 'allow')).toBe(false)
    const run = s.runner.chat(ask())
    askConsent(await sentBy(s), 'home', A)
    await run.result
    expect(await tell([mark('a')], 'allow')).toBe(true)
    s.rig.link.set({ ...s.rig.link.current(), person: 'somebody-else' })
    expect(await tell([mark('a')], 'allow')).toBe(false)
    expect(s.rig.hub.homeAnswers).toHaveLength(1)
  })
})
