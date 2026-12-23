import { describe, expect, it } from 'vitest'
import { consentCovers, createAiConsent, parseAiConsent, requestAiConsent, withAiConsent, type AiConsent, type AiConsentAsk } from '../kit-ai-consent.js'
import type { AiConsentAnswer, AiReach } from '../kit-ai-types.js'
import { fakeAiLog, fakeConsentStore, flush, type FakeConsentStore } from './kit-ai-fakes.js'

const PERSON = 'person-1@hub-1'

interface Asker {
  readonly ask: AiConsentAsk
  readonly asked: AiReach[]
  answer(value: AiConsentAnswer): void
}

/** A sheet the spec answers by hand. */
function asker(): Asker {
  const asked: AiReach[] = []
  let resolvers: readonly ((value: AiConsentAnswer) => void)[] = []
  return {
    asked,
    ask: (reach) => {
      asked.push(reach)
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
}

function rig(storage: FakeConsentStore = fakeConsentStore(), person = PERSON): Rig {
  let changes = 0
  const log = fakeAiLog()
  const consent = createAiConsent({ store: storage.store, person, onChange: () => void (changes += 1), log: log.sink })
  return {
    consent,
    storage,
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
    expect(consentCovers([], 'device')).toBe(false)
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

describe('consent of one person', () => {
  it('is not loaded until the stored answer was read, and a failed read keeps it so', async () => {
    const r = rig()
    expect(r.consent.state()).toEqual({ loaded: false })
    r.storage.failReads(true)
    await r.consent.load()
    expect(r.consent.state()).toEqual({ loaded: false })
    expect(r.changes()).toBe(0)
    r.storage.failReads(false)
    await r.consent.load()
    expect(r.consent.state()).toEqual({ loaded: true, granted: [] })
    expect(r.changes()).toBe(1)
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
    expect(r.storage.writes).toEqual([{ person: PERSON, record: { version: 1, granted: ['hub-local'] } }])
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
    expect(await r.consent.request('device', () => Promise.resolve('declined'))).toBe('declined')
    expect(r.storage.writes).toEqual([])
    expect(r.changes()).toBe(before)
    expect(await r.consent.request('device', yes)).toBe('granted')
  })

  it('a sheet that throws is a refusal', async () => {
    const r = rig()
    await r.consent.load()
    expect(await r.consent.request('device', () => Promise.reject(new Error('sheet broke')))).toBe('declined')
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

  it('shows one sheet at a time: the same reach joins it, another reach is not asked', async () => {
    const r = rig()
    await r.consent.load()
    const sheet = asker()
    const first = r.consent.request('hub-local', sheet.ask)
    const second = r.consent.request('hub-local', sheet.ask)
    const other = r.consent.request('hub-cloud', sheet.ask)
    await flush()
    expect(await other).toBe('declined')
    sheet.answer('granted')
    expect(await Promise.all([first, second])).toEqual(['granted', 'granted'])
    expect(sheet.asked).toEqual(['hub-local'])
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
    expect(await requestAiConsent({ state: 'unknown' }, r.consent, sheet.ask)).toBe('declined')
    expect(await requestAiConsent({ state: 'unavailable', reason: 'hub-unreachable' }, r.consent, sheet.ask)).toBe('declined')
    expect(sheet.asked).toEqual([])
    expect(await requestAiConsent({ state: 'consent-needed', reach: 'device' }, r.consent, yes)).toBe('granted')
  })
})
