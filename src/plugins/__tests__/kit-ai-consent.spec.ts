import { describe, expect, it } from 'vitest'
import { createAiConsent, requestAiConsent, type AiConsent, type AiConsentAsk } from '../kit-ai-consent.js'
import {
  AI_CONSENT_KEPT,
  consentCovers,
  consentItemsOf,
  firstToAnswer,
  parseAiConsent,
  photosAccepted,
  textAccepted,
  withAiConsent,
  withOneYes,
  withStoredConsent,
  type AiChatNeed,
  type AiConsentItem,
  type AiConsentNeed,
} from '../kit-ai-consent-items.js'
import { chooseAiEngine, type AiChoice } from '../kit-ai-choice.js'
import type { AiEngineSnapshot } from '../kit-ai-engine.js'
import type { AiTimers } from '../kit-ai-timers.js'
import type { AiAvailability, AiConsentAnswer, AiReach } from '../kit-ai-types.js'
import { fakeAiTimers, type FakeAiTimers } from './kit-ai-fake-timers.js'
import { away, HOME, HOME_CANDIDATE, HOME_PHOTOS, online, yesTo, yesToPhoto } from './kit-ai-chat-pipe-rig.js'
import { fakeAiLog, fakeConsentStore, flush, hubReady, type FakeConsentStore } from './kit-ai-fakes.js'

const PERSON = 'person-1@hub-1'
const HUB: AiEngineSnapshot = { id: 'hub', place: 'hub', tasks: ['generate', 'translate'], status: hubReady('hub-local') }

interface Asker {
  readonly ask: AiConsentAsk
  readonly asked: AiConsentNeed[]
  answer(value: AiConsentAnswer): void
}

/** A sheet the spec answers by hand. */
function asker(): Asker {
  const asked: AiConsentNeed[] = []
  let resolvers: readonly ((value: AiConsentAnswer) => void)[] = []
  return {
    asked,
    ask: (need) => {
      asked.push(need)
      return new Promise<AiConsentAnswer>((resolve) => {
        resolvers = [...resolvers, resolve]
      })
    },
    answer(value) {
      const [next, ...rest] = resolvers
      resolvers = rest
      next?.(value)
    },
  }
}

interface Rig {
  readonly consent: AiConsent
  readonly storage: FakeConsentStore
  readonly changes: () => number
  readonly lines: readonly string[]
  readonly time: FakeAiTimers
}

function rig(storage: FakeConsentStore = fakeConsentStore(), person = PERSON): Rig {
  let changes = 0
  const log = fakeAiLog()
  const time = fakeAiTimers()
  const consent = createAiConsent({ store: storage.store, person, onChange: () => void (changes += 1), log: log.sink, timers: time.timers })
  return {
    consent,
    storage,
    time,
    changes: () => changes,
    get lines() {
      return log.lines.map((line) => line.message)
    },
  }
}

const yes: AiConsentAsk = () => Promise.resolve('granted')

describe('consent rules', () => {
  it('a reach covers itself and every narrower one, never a wider one', () => {
    expect(consentCovers(['hub-local'], 'device')).toBe(true)
    expect(consentCovers(['hub-local'], 'hub-local')).toBe(true)
    expect(consentCovers(['hub-local'], 'hub-cloud')).toBe(false)
    expect(consentCovers(['device'], 'hub-local')).toBe(false)
    expect(consentCovers([], 'hub-local')).toBe(false)
  })

  it('a text that stays on the device needs no agreement, and is never added to the list', () => {
    const none: readonly AiReach[] = []
    expect(consentCovers(none, 'device')).toBe(true)
    expect(withAiConsent(none, 'device')).toBe(none)
  })

  it('grants the device reach without a sheet or a record, before and after the store was read', async () => {
    const r = rig()
    const sheet = asker()
    expect(await r.consent.request('device', sheet.ask)).toBe('granted')
    await r.consent.load()
    expect(await r.consent.request('device', sheet.ask)).toBe('granted')
    expect(sheet.asked).toEqual([])
    expect(r.storage.writeCalls()).toBe(0)
    expect(r.consent.state()).toEqual({ loaded: true, granted: [] })
  })

  it('adding a covered reach gives back the same list', () => {
    const granted: readonly AiReach[] = ['hub-local']
    expect(withAiConsent(granted, 'device')).toBe(granted)
    expect(withAiConsent(granted, 'hub-cloud')).toEqual(['hub-local', 'hub-cloud'])
  })

  it('reads a stored value as nothing agreed unless it is a list of known reaches', () => {
    expect(parseAiConsent({ version: 1, granted: ['hub-local', 'somewhere-else', 7] })).toEqual(['hub-local'])
    expect(parseAiConsent(null)).toEqual([])
    expect(parseAiConsent('hub-cloud')).toEqual([])
    expect(parseAiConsent({ granted: 'hub-cloud' })).toEqual([])
  })
})

describe('consent to a chat on the hub', () => {
  const need = (over: Partial<AiChatNeed> = {}): AiChatNeed => ({ kind: 'chat', destinations: [online('a')], photos: null, conversation: null, earlier: false, picked: false, every: false, ...over })
  const photo = need({ photos: ['p-1'], conversation: 'c-1' })

  it('keeps the pair and nothing of what is only shown', async () => {
    const r = rig()
    const sheet = asker()
    const first = r.consent.request(need(), sheet.ask)
    await flush()
    sheet.answer('granted')
    expect(await first).toBe('granted')
    expect(r.storage.writes.at(-1)?.record).toEqual({ version: 2, granted: [yesTo('a')] })
    // Another word for the same destination is no new question.
    expect(await r.consent.request(need({ destinations: [online('a', { provider: 'Renamed' })] }), sheet.ask)).toBe('granted')
    expect(sheet.asked).toHaveLength(1)
    expect(r.lines.join()).not.toMatch(/Cloud|Renamed|destination/)
  })

  it('is for one destination and one mark: another, or the same one marked since, asks again', () => {
    expect(consentCovers([yesTo('a')], need())).toBe(true)
    expect(consentCovers([yesTo('b')], need())).toBe(false)
    expect(consentCovers([yesTo('a')], need({ destinations: [online('a', { usesYourData: true })] }))).toBe(false)
    // The newer yes takes the place of the older one.
    expect(withAiConsent([yesTo('a')], yesTo('a', true))).toEqual([yesTo('a', true)])
  })

  it('a yes to texts never covers a photo, nor a photo another photo, provider or conversation', () => {
    expect(consentCovers([yesTo('a'), HOME_PHOTOS, 'hub-cloud'], photo)).toBe(false)
    expect(consentCovers([yesToPhoto('p-1', 'a')], photo)).toBe(true)
    for (const other of [yesToPhoto('p-2', 'a'), yesToPhoto('p-1', 'b'), yesToPhoto('p-1', 'a', 'c-2'), yesToPhoto('p-1', 'a', 'c-1', true)]) expect(consentCovers([other], photo)).toBe(false)
    expect(consentCovers([yesToPhoto('p-1', 'a')], { ...photo, photos: ['p-1', 'p-2'] })).toBe(false)
    // And no pair is sent while one photo of the request is missing.
    expect(photosAccepted([yesToPhoto('p-1', 'a')], online('a'), ['p-1', 'p-2'], 'c-1')).toBeNull()
    expect(photosAccepted([yesToPhoto('p-1', 'a')], online('a'), ['p-1'], 'c-1')).toEqual({ reach: 'hub-cloud', marks: [{ destinationId: 'a', usesYourData: false }] })
    // Which photos is not said: none of them was agreed to.
    expect(consentCovers([yesToPhoto('p-1', 'a')], { ...photo, photos: [] })).toBe(false)
  })

  it('a photo for a model at home is agreed to once, apart from the texts', () => {
    const home = { ...photo, destinations: [HOME_CANDIDATE] }
    expect([[HOME], [HOME_PHOTOS], [yesTo('a')]].map((granted) => consentCovers(granted, home))).toEqual([false, true, false])
  })

  it('is apart from the reach of the other runs, both ways', () => {
    expect(consentCovers(['hub-cloud'], need())).toBe(false)
    expect(consentCovers([yesTo('a')], 'hub-local')).toBe(false)
  })

  it('is looked for at the first who is not resting; the hub’s own question is about every member', () => {
    const list = [online('a', { resting: true }), online('b')]
    expect(firstToAnswer(list)?.destinationId).toBe('b')
    expect(consentCovers([yesTo('a')], need({ destinations: list }))).toBe(false)
    expect(consentCovers([yesTo('b')], need({ destinations: list }))).toBe(true)
    expect(consentCovers([yesTo('b')], need({ destinations: list, every: true }))).toBe(false)
    expect(textAccepted([yesTo('a')], list)).toBeNull()
  })

  it('is read back; what is not of its shape, or of an earlier build, is no yes', () => {
    const kept: readonly AiConsentItem[] = ['hub-local', HOME, yesTo('a', true), yesToPhoto('p-1', 'a'), away()]
    const broken = [{ kind: 'online', destinationId: 'x' }, { kind: 'online', destinationId: '', usesYourData: false }, { kind: 'photo', photo: 'p', destinationId: 'x', usesYourData: false }, { kind: 'home' }, null]
    expect(parseAiConsent({ version: 2, granted: [...broken, ...kept] })).toEqual(kept)
    expect(parseAiConsent({ version: 1, granted: [{ destinationId: 'x', reach: 'hub-cloud', images: true }] })).toEqual([])
  })

  it('what was said in this session is newer than what the store held about the same thing', () => {
    expect(withStoredConsent([yesTo('a', true), away()], [yesTo('a'), yesTo('b'), { kind: 'conversation', conversation: 'c-1', away: false }])).toEqual([yesTo('b'), yesTo('a', true), away()])
    const full = Array.from({ length: AI_CONSENT_KEPT.photo }, (_, index) => yesToPhoto(`p-${index}`, 'a'))
    // What was said before the store was read is the newest: a full store does not push it out.
    expect(withStoredConsent([yesToPhoto('p-now', 'a')], full)).toEqual([...full.slice(1), yesToPhoto('p-now', 'a')])
  })

  it('does not grow for ever: the oldest photo is forgotten, and is asked about again', () => {
    expect(AI_CONSENT_KEPT.photo).toBe(1000)
    const all = Array.from({ length: AI_CONSENT_KEPT.photo + 1 }, (_, index) => yesToPhoto(`p-${index}`, 'a')).reduce(withAiConsent, [HOME])
    expect(all).toHaveLength(AI_CONSENT_KEPT.photo + 1)
    expect(all[0]).toEqual(HOME)
    expect(consentCovers(all, { ...photo, photos: ['p-0'] })).toBe(false)
    expect(consentCovers(all, { ...photo, photos: [`p-${AI_CONSENT_KEPT.photo}`] })).toBe(true)
  })

  it('one yes is kept whole, also over photos agreed to long ago, and the limit holds', () => {
    const old = Array.from({ length: AI_CONSENT_KEPT.photo }, (_, index) => yesToPhoto(`p-${index}`, 'a'))
    const given = Array.from({ length: AI_CONSENT_KEPT.photo }, (_, index) => `p-${index < 100 ? index : index + 100}`)
    const all = withOneYes(old, consentItemsOf({ ...photo, photos: given }))
    expect(consentCovers(all, { ...photo, photos: given })).toBe(true)
    expect(all).toHaveLength(AI_CONSENT_KEPT.photo)
    expect(parseAiConsent({ version: 2, granted: all })).toEqual(all)
  })

  it('reads back a conversation whose name is written with escapes only', () => {
    const conversation = JSON.stringify(['chat', '\u0001'.repeat(200)])
    expect(conversation.length).toBeGreaterThan(1000)
    expect(parseAiConsent({ version: 2, granted: [away(conversation)] })).toEqual([away(conversation)])
  })

  it('says in the log whether photos were asked about, and never where they went', async () => {
    const r = rig()
    await r.consent.request(photo, yes)
    await r.consent.request(need(), yes)
    await r.consent.request(need(), yes)
    expect(r.lines).toEqual([
      'ai-consent reach=hub-cloud chat=photos outcome=granted stored=true',
      'ai-consent reach=hub-cloud chat=text outcome=granted stored=true',
      'ai-consent reach=hub-cloud chat=text outcome=covered',
    ])
  })
})

describe('consent of one person', () => {
  it('tells a read that failed from one that is still going, logs it once, and reads again', async () => {
    const r = rig()
    expect(r.consent.state()).toEqual({ loaded: false, read: 'pending', granted: [] })
    r.storage.failReads(true)
    await r.consent.load()
    expect(r.consent.state()).toEqual({ loaded: false, read: 'failed', granted: [] })
    expect(r.changes()).toBe(1)
    await r.consent.load()
    expect(r.lines).toEqual(['ai-consent-read outcome=failed cause=error'])
    expect(r.changes()).toBe(1)
    r.storage.failReads(false)
    await r.consent.load()
    expect(r.storage.reads()).toBe(3)
    expect(r.consent.state()).toEqual({ loaded: true, granted: [] })
    expect(r.changes()).toBe(2)
    expect(r.lines).toEqual(['ai-consent-read outcome=failed cause=error', 'ai-consent-read outcome=recovered'])
    expect(r.time.pending()).toBe(0)
  })

  it('a tap after a failed read reads again before it decides, and does not ask for what the store holds', async () => {
    const r = rig()
    r.storage.put(PERSON, { version: 1, granted: ['hub-cloud'] })
    r.storage.failReads(true)
    await r.consent.load()
    r.storage.failReads(false)
    const sheet = asker()
    expect(await r.consent.request('hub-local', sheet.ask)).toBe('granted')
    expect(sheet.asked).toEqual([])
    expect(r.storage.writes).toEqual([])
    expect(r.consent.state()).toEqual({ loaded: true, granted: ['hub-cloud'] })
  })

  it('never writes over a store it could not read: the answer holds for the session and is merged in later', async () => {
    const r = rig()
    r.storage.put(PERSON, { version: 1, granted: ['hub-cloud'] })
    r.storage.failReads(true)
    await r.consent.load()
    expect(await r.consent.request('hub-local', yes)).toBe('granted')
    expect(r.storage.reads()).toBe(2)
    expect(r.storage.writeCalls()).toBe(0)
    expect(r.consent.state()).toEqual({ loaded: false, read: 'failed', granted: ['hub-local'] })
    expect(r.lines).toContain('ai-consent reach=hub-local outcome=granted stored=false')
    r.storage.failReads(false)
    expect(await r.consent.request('hub-cloud', () => Promise.resolve('declined'))).toBe('granted')
    await flush()
    expect(r.consent.state()).toEqual({ loaded: true, granted: ['hub-cloud', 'hub-local'] })
    // The store already holds the wider reach: there is nothing to write.
    expect(r.storage.writeCalls()).toBe(0)
  })

  it('writes a session answer the store did not hold once the store can be read', async () => {
    const r = rig()
    r.storage.put(PERSON, { version: 1, granted: ['device'] })
    r.storage.failReads(true)
    await r.consent.load()
    expect(await r.consent.request('hub-local', yes)).toBe('granted')
    expect(r.storage.writeCalls()).toBe(0)
    r.storage.failReads(false)
    await r.consent.load()
    await flush()
    expect(r.storage.writes).toEqual([{ person: PERSON, record: { version: 2, granted: ['hub-local'] } }])
    expect(r.time.pending()).toBe(0)
  })

  it('does not reject and does not lose the answer when the log sink and the listener throw', async () => {
    const storage = fakeConsentStore()
    const broken = (): void => {
      throw new Error('not the shell’s code')
    }
    const timers = fakeAiTimers().timers
    const consent = createAiConsent({ store: storage.store, person: PERSON, onChange: broken, log: broken, timers })
    await expect(consent.load()).resolves.toBeUndefined()
    await expect(consent.request('hub-local', yes)).resolves.toBe('granted')
    expect(consent.state()).toEqual({ loaded: true, granted: ['hub-local'] })
    expect(storage.writes).toHaveLength(1)
    storage.failReads(true)
    const unread = createAiConsent({ store: storage.store, person: PERSON, onChange: broken, log: broken, timers })
    await expect(unread.load()).resolves.toBeUndefined()
    expect(unread.state()).toEqual({ loaded: false, read: 'failed', granted: [] })
    const brokenTimers: AiTimers = {
      set: () => {
        throw new Error('no timers')
      },
    }
    const untimed = createAiConsent({ store: storage.store, person: PERSON, onChange: broken, log: broken, timers: brokenTimers })
    await expect(untimed.load()).resolves.toBeUndefined()
  })

  it('asks once per reach: the second request is answered without a sheet', async () => {
    const r = rig()
    await r.consent.load()
    const sheet = asker()
    const first = r.consent.request('hub-local', sheet.ask)
    await flush()
    sheet.answer('granted')
    expect(await first).toBe('granted')
    expect(await r.consent.request('hub-local', sheet.ask)).toBe('granted')
    expect(await r.consent.request('device', sheet.ask)).toBe('granted')
    expect(sheet.asked).toEqual(['hub-local'])
    expect(r.storage.writes).toEqual([{ person: PERSON, record: { version: 2, granted: ['hub-local'] } }])
  })

  it('asks again for a wider reach', async () => {
    const r = rig()
    r.storage.put(PERSON, { version: 1, granted: ['hub-local'] })
    await r.consent.load()
    const sheet = asker()
    const wider = r.consent.request('hub-cloud', sheet.ask)
    await flush()
    expect(sheet.asked).toEqual(['hub-cloud'])
    sheet.answer('declined')
    expect(await wider).toBe('declined')
    expect(r.consent.state()).toEqual({ loaded: true, granted: ['hub-local'] })
  })

  it('keeps the answer of one person away from another', async () => {
    const storage = fakeConsentStore()
    const first = rig(storage)
    await first.consent.load()
    expect(await first.consent.request('hub-cloud', yes)).toBe('granted')
    const other = rig(storage, 'person-2@hub-1')
    await other.consent.load()
    expect(other.consent.state()).toEqual({ loaded: true, granted: [] })
    const again = rig(storage)
    await again.consent.load()
    expect(again.consent.state()).toEqual({ loaded: true, granted: ['hub-cloud'] })
  })

  it('does not store a refusal, and asks again at the next tap', async () => {
    const r = rig()
    await r.consent.load()
    const before = r.changes()
    expect(await r.consent.request('hub-local', () => Promise.resolve('declined'))).toBe('declined')
    expect(r.storage.writes).toEqual([])
    expect(r.changes()).toBe(before)
    expect(await r.consent.request('hub-local', yes)).toBe('granted')
  })

  it('a sheet that throws is a refusal', async () => {
    const r = rig()
    await r.consent.load()
    expect(await r.consent.request('hub-local', () => Promise.reject(new Error('sheet broke')))).toBe('declined')
    expect(r.consent.state()).toEqual({ loaded: true, granted: [] })
  })

  it('keeps an answer for the session when the write fails, and says it was not stored', async () => {
    const r = rig()
    await r.consent.load()
    r.storage.failWrites(true)
    expect(await r.consent.request('hub-local', yes)).toBe('granted')
    expect(r.consent.state()).toEqual({ loaded: true, granted: ['hub-local'] })
    expect(r.lines).toContain('ai-consent reach=hub-local outcome=granted stored=false')
  })

  it('shows one sheet at a time: a request that the open sheet covers waits for its answer and is granted with it', async () => {
    const r = rig()
    await r.consent.load()
    const sheet = asker()
    const wide = r.consent.request('hub-cloud', sheet.ask)
    const same = r.consent.request('hub-cloud', sheet.ask)
    const narrow = r.consent.request('hub-local', sheet.ask)
    let narrowAnswered = false
    void narrow.then(() => {
      narrowAnswered = true
    })
    await flush()
    expect(narrowAnswered).toBe(false)
    sheet.answer('granted')
    expect(await Promise.all([wide, same, narrow])).toEqual(['granted', 'granted', 'granted'])
    expect(sheet.asked).toEqual(['hub-cloud'])
    expect(r.lines).toEqual([
      'ai-consent reach=hub-cloud outcome=granted stored=true',
      'ai-consent reach=hub-cloud outcome=joined-granted',
      'ai-consent reach=hub-local outcome=joined-granted',
    ])
  })

  it('a request that waited is declined when the open sheet is declined, or when its answer does not reach that far', async () => {
    const r = rig()
    await r.consent.load()
    const sheet = asker()
    const wide = r.consent.request('hub-cloud', sheet.ask)
    const narrow = r.consent.request('hub-local', sheet.ask)
    await flush()
    sheet.answer('declined')
    expect(await Promise.all([wide, narrow])).toEqual(['declined', 'declined'])
    expect(r.lines).toContain('ai-consent reach=hub-local outcome=joined-declined')
    const local = r.consent.request('hub-local', sheet.ask)
    const wider = r.consent.request('hub-cloud', sheet.ask)
    await flush()
    sheet.answer('granted')
    expect(await Promise.all([local, wider])).toEqual(['granted', 'declined'])
    expect(sheet.asked).toEqual(['hub-cloud', 'hub-local'])
  })

  it('tells of a change only when something changed', async () => {
    const r = rig()
    await r.consent.load()
    await r.consent.load()
    expect(r.changes()).toBe(1)
    await r.consent.request('hub-local', yes)
    expect(r.changes()).toBe(2)
    await r.consent.request('device', yes)
    expect(r.changes()).toBe(2)
  })

  it('requestConsent asks only when consent is what is missing', async () => {
    const r = rig()
    await r.consent.load()
    const sheet = asker()
    const answers = (availability: AiAvailability): (() => AiChoice) => () => ({ availability, chosen: null })
    expect(await requestAiConsent(answers({ state: 'unknown' }), r.consent, sheet.ask)).toBe('declined')
    expect(await requestAiConsent(answers({ state: 'unavailable', reason: 'hub-unreachable' }), r.consent, sheet.ask)).toBe('declined')
    expect(sheet.asked).toEqual([])
    const needed = (): AiChoice => chooseAiEngine({ enabled: true, engineChoice: 'hub', consent: r.consent.state(), engines: [HUB], requirement: { task: 'generate', languages: ['de'] } })
    expect(needed().availability).toEqual({ state: 'consent-needed', reach: 'hub-local' })
    expect(await requestAiConsent(needed, r.consent, yes)).toBe('granted')
    expect(
      await requestAiConsent(
        () => {
          throw new Error('choice broke')
        },
        r.consent,
        yes,
      ),
    ).toBe('declined')
  })

  it('requestConsent reads the stored answer again after a failed read, and decides on what the store holds', async () => {
    const r = rig()
    r.storage.put(PERSON, { version: 1, granted: ['hub-local'] })
    r.storage.failReads(true)
    await r.consent.load()
    r.storage.failReads(false)
    const sheet = asker()
    const choose = (): AiChoice => chooseAiEngine({ enabled: true, engineChoice: 'hub', consent: r.consent.state(), engines: [HUB], requirement: { task: 'generate', languages: ['de'] } })
    expect(choose().availability).toEqual({ state: 'unknown' })
    expect(await requestAiConsent(choose, r.consent, sheet.ask)).toBe('granted')
    expect(sheet.asked).toEqual([])
  })

  it('requestConsent asks for the reach of the engine that is fixed when the store still cannot be read', async () => {
    const r = rig()
    r.storage.failReads(true)
    const asked: AiConsentNeed[] = []
    const choose = (): AiChoice => chooseAiEngine({ enabled: true, engineChoice: 'hub', consent: r.consent.state(), engines: [HUB], requirement: { task: 'generate', languages: ['de'] } })
    const ask: AiConsentAsk = (reach) => {
      asked.push(reach)
      return Promise.resolve('granted')
    }
    expect(await requestAiConsent(choose, r.consent, ask)).toBe('granted')
    expect(asked).toEqual(['hub-local'])
    expect(r.storage.writes).toEqual([])
    expect(choose().availability).toMatchObject({ state: 'available', reach: 'hub-local' })
  })
})
