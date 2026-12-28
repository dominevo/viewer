/** The consent sheet of a chat, by the real shell, consent, runner and hub engine (planning#1665): what it shows, and whose yes it is. */
import type { AiSchema } from '@dominevo/types'
import { describe, expect, it } from 'vitest'

import type { AiHubCandidate } from '../kit-ai-engine.js'
import { createAiShell } from '../kit-ai-shell.js'
import { AI_CONSENT_HOLD_MS } from '../kit-ai-timers.js'
import type { AiChatInput, AiConsentAnswer } from '../kit-ai-types.js'
import { ask, askConsent, answer, groupOffer, HOME_CANDIDATE, mark, online, PHOTOS, replied, said, wantOf, yesTo } from './kit-ai-chat-pipe-rig.js'
import { fakeConsentStore, flush } from './kit-ai-fakes.js'
import { hubAvailable, hubRig } from './kit-ai-hub-fakes.js'

const ALICE = 'hub-a:alice'
const A = online('a')
const B = online('b')
const C = online('c')
const PHOTO_PLACE = online('a')

async function shellScene(offer: unknown, granted: readonly unknown[] = [], unreadable = false) {
  const rig = hubRig({ photos: PHOTOS, ids: ['r-1', 'r-2', 'r-3', 'r-4', 'r-5'] })
  await rig.ready(hubAvailable('hub-local', offer))
  const store = fakeConsentStore()
  store.put(ALICE, { version: 2, granted })
  store.failReads(unreadable)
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
  shell.setPerson(ALICE)
  shell.start()
  await flush()
  const app = shell.attach('chat')
  return {
    rig,
    shell,
    app,
    store,
    /** A tap on the app's button, and the person's answer; what the sheet showed. */
    async tap(input: AiChatInput, reply: AiConsentAnswer = 'granted', by = app) {
      const asked = by.requestConsent(wantOf(input))
      await flush()
      const shown = shell.sheet()
      if (shown !== null) shell.answerSheet(shown.id, reply)
      return { shown, answer: await asked }
    },
  }
}
const names = (list: readonly { readonly provider: string | null }[] | undefined) => list?.map((one) => one.provider)
const withImages = (place: AiHubCandidate) => ({ ...groupOffer(A), images: { ...place, maxPerRun: 4, maxBytes: 2048, maxTotalBytes: 4096, mimeTypes: ['image/jpeg'] } })

describe('what the sheet shows', () => {
  it('the whole group, and which one may use what is sent; nobody is new the first time', async () => {
    const s = await shellScene(groupOffer(A, { ...B, usesYourData: true }, HOME_CANDIDATE))
    const { shown, answer: said_ } = await s.tap(ask())
    expect(shown).toMatchObject({ reach: 'hub-cloud', photos: 0, earlier: false, fellBack: true })
    expect(shown?.destinations.map((one) => [one.provider, one.reach, one.usesYourData, one.isNew])).toEqual([
      ['Cloud a', 'hub-cloud', false, false],
      ['Cloud b', 'hub-cloud', true, false],
      ['Local', 'hub-local', false, false],
    ])
    expect(said_).toBe('granted')
    expect(s.app.availability(wantOf(ask())).state).toBe('available')
  })

  it('which one is new, or marked since', async () => {
    const s = await shellScene(groupOffer({ ...C, usesYourData: true }, A, B), [yesTo('a'), yesTo('c')])
    const { shown } = await s.tap(ask())
    expect(shown?.destinations.map((one) => [one.provider, one.isNew])).toEqual([['Cloud c', true], ['Cloud a', false], ['Cloud b', true]])
  })

  it('does not say the phone cannot when the person picked the model', async () => {
    const s = await shellScene(groupOffer(A))
    expect((await s.tap(ask({ choice: { chat: 'm-2' } }))).shown).toMatchObject({ fellBack: false, destinations: [{ provider: 'Online' }] })
  })

  it('how many photos are asked about: only those without a yes', async () => {
    const s = await shellScene(withImages(PHOTO_PLACE))
    const first = ask({ conversation: 'c-1', turns: [said('What', ['p-1'])] })
    expect((await s.tap(first)).shown).toMatchObject({ photos: 1, reach: 'hub-cloud' })
    const next = ask({ conversation: 'c-1', turns: [said('What', ['p-1']), replied('A house'), said('And', ['p-2'])] })
    expect((await s.tap(next, 'declined')).shown).toMatchObject({ photos: 1 })
    const three = ask({ conversation: 'c-1', turns: [said('What', ['p-1', 'p-2', 'p-3'])] })
    expect((await s.tap(three, 'declined')).shown).toMatchObject({ photos: 2 })
  })

  it('that the earlier messages go too, also to a place that was agreed to', async () => {
    const s = await shellScene(groupOffer(A), [yesTo('a')])
    const later = ask({ conversation: 'c-1', turns: [said('One'), replied('Two'), said('Three')] })
    expect((await s.tap(later)).shown).toMatchObject({ earlier: true })
    expect((await s.tap(later)).shown).toBeNull()
  })
})

describe('whose conversation it is', () => {
  it('reaches the hub as the app named it, without the app', async () => {
    const s = await shellScene(groupOffer(HOME_CANDIDATE), [{ kind: 'home', images: false }])
    const longest = '"'.repeat(200)
    for (const name of ['c-1', longest]) void s.app.chat(ask({ conversation: name }))
    await flush()
    expect(s.rig.hub.chat.map((chat) => chat.request())).toMatchObject([{ conversation: 'c-1' }, { conversation: longest }])
  })

  it('is the app’s that named it: the same name in another app is another conversation, for the photo and for the messages', async () => {
    const s = await shellScene(withImages(PHOTO_PLACE), [yesTo('a')])
    const photo = ask({ conversation: 'c-1', turns: [said('What', ['p-1'])] })
    const later = ask({ conversation: 'c-2', turns: [said('One'), replied('Two'), said('Three')] })
    expect((await s.tap(photo)).answer).toBe('granted')
    expect((await s.tap(later)).answer).toBe('granted')
    const other = s.shell.attach('other')
    expect([photo, later].map((input) => s.app.availability(wantOf(input)).state)).toEqual(['available', 'available'])
    expect([photo, later].map((input) => other.availability(wantOf(input)).state)).toEqual(['consent-needed', 'consent-needed'])
    expect(await other.chat(photo).result).toMatchObject({ status: 'consent-needed', for: 'images' })
    expect(s.rig.hub.chat).toHaveLength(0)
  })

  it('a name that is none, or too long to keep, is the app’s mistake and sends nothing', async () => {
    const s = await shellScene(groupOffer(A), [yesTo('a')])
    for (const conversation of ['', 'x'.repeat(201)]) expect(await s.app.chat(ask({ conversation })).result).toEqual({ status: 'error' })
    expect(s.rig.hub.chat).toHaveLength(0)
  })
})

describe('a sheet in the middle of a chat', () => {
  async function stopped() {
    const s = await shellScene(groupOffer(A), [yesTo('a')])
    const run = s.app.chat(ask())
    await flush()
    const [sent] = s.rig.hub.chat
    if (sent === undefined) throw new Error('not sent')
    askConsent(sent, 'text', A, B)
    await flush()
    return { ...s, run }
  }

  it('is the same sheet, says who is new, and the chat goes on with both after the yes', async () => {
    const s = await stopped()
    const shown = s.shell.sheet()
    expect(names(shown?.destinations)).toEqual(['Cloud a', 'Cloud b'])
    expect(shown?.destinations.map((one) => one.isNew)).toEqual([false, true])
    s.shell.answerSheet(shown?.id ?? -1, 'granted')
    await flush()
    const again = s.rig.hub.chat[1]
    expect(again?.request()).toMatchObject({ accepted: [mark('a'), mark('b')] })
    if (again === undefined) throw new Error('not sent again')
    again.begin()
    answer(again, 'hub-cloud')
    expect(await s.run.result).toMatchObject({ status: 'done', text: 'Yes' })
  })

  it.each([
    ['the person stops the run', (s: Awaited<ReturnType<typeof stopped>>) => s.run.cancel()],
    ['the app is hidden', (s: Awaited<ReturnType<typeof stopped>>) => s.app.setActive(false)],
    ['the person signs out', (s: Awaited<ReturnType<typeof stopped>>) => s.shell.setPerson(null)],
  ])('closes when %s: a late yes is no yes, and nothing is sent', async (_name, end) => {
    const s = await stopped()
    const id = s.shell.sheet()?.id ?? -1
    end(s)
    expect(s.shell.sheet()).toBeNull()
    s.shell.answerSheet(id, 'granted')
    await flush()
    expect(await s.run.result).toEqual({ status: 'cancelled' })
    expect(s.rig.hub.chat).toHaveLength(1)
    expect(s.store.writes).toEqual([])
  })

  it('ends by itself when nobody answers it: the sheet closes, the run is told, and a late yes is no yes', async () => {
    const s = await stopped()
    const id = s.shell.sheet()?.id ?? -1
    s.rig.time.advance(AI_CONSENT_HOLD_MS - 1)
    expect(s.shell.sheet()).not.toBeNull()
    s.rig.time.advance(1)
    expect(s.shell.sheet()).toBeNull()
    s.shell.answerSheet(id, 'granted')
    expect(await s.run.result).toEqual({ status: 'consent-needed', for: 'text', reach: 'hub-cloud' })
    expect(s.rig.hub.chat).toHaveLength(1)
    expect(s.store.writes).toEqual([])
  })

  it('stays open when another run of the same app is stopped, also one that waits for the same answer', async () => {
    const s = await stopped()
    const open = s.shell.sheet()
    const other = s.app.chat(ask({ turns: [said('Another')] }))
    await flush()
    const sent = s.rig.hub.chat[1]
    if (sent === undefined) throw new Error('not sent')
    askConsent(sent, 'text', A, B)
    await flush()
    other.cancel()
    expect(await other.result).toEqual({ status: 'cancelled' })
    expect(s.shell.sheet()).toBe(open)
    s.shell.answerSheet(open?.id ?? -1, 'granted')
    await flush()
    expect(s.rig.hub.chat).toHaveLength(3)
  })

  it('never opens for a run that was stopped while the stored answers were read again', async () => {
    const s = await shellScene(groupOffer(A), [], true)
    // The store cannot be read: this yes holds for the session, and the next question reads the store first.
    expect((await s.tap(ask())).answer).toBe('granted')
    const run = s.app.chat(ask())
    await flush()
    s.store.failReads(false)
    s.store.holdReads(true)
    const [sent] = s.rig.hub.chat
    if (sent === undefined) throw new Error('not sent')
    askConsent(sent, 'text', A, B)
    await flush()
    expect(s.shell.sheet()).toBeNull()
    run.cancel()
    s.store.holdReads(false)
    s.store.release()
    await flush()
    expect(s.shell.sheet()).toBeNull()
    expect(await run.result).toEqual({ status: 'cancelled' })
  })

  it('does not close the sheet of another app', async () => {
    const s = await shellScene(groupOffer(A), [])
    const other = s.shell.attach('other')
    const asked = other.requestConsent(wantOf(ask()))
    await flush()
    const open = s.shell.sheet()
    s.app.chat(ask()).cancel()
    expect(s.shell.sheet()).toBe(open)
    s.shell.answerSheet(open?.id ?? -1, 'declined')
    expect(await asked).toBe('declined')
  })
})
