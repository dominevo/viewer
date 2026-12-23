import { describe, expect, it } from 'vitest'
import { chooseAiEngine, type AiChoice } from '../kit-ai-choice.js'
import { createAiConsent, createAiConsentRegistry, requestAiConsent, type AiConsent, type AiConsentAsk } from '../kit-ai-consent.js'
import type { AiEngineSnapshot } from '../kit-ai-engine.js'
import { AI_CONSENT_STORE_TIMEOUT_MS } from '../kit-ai-timers.js'
import type { AiConsentAnswer } from '../kit-ai-types.js'
import { fakeAiTimers, type FakeAiTimers } from './kit-ai-fake-timers.js'
import { deviceReady, fakeAiLog, fakeConsentStore, flush, hubReady, type FakeConsentStore } from './kit-ai-fakes.js'

const PERSON = 'person-1@hub-1'
const DEVICE: AiEngineSnapshot = { id: 'device-model', place: 'device', tasks: ['generate'], status: deviceReady() }
const HUB: AiEngineSnapshot = { id: 'hub', place: 'hub', tasks: ['generate', 'translate'], status: hubReady('hub-local') }
const yes: AiConsentAsk = () => Promise.resolve('granted')

interface Rig {
  readonly consent: AiConsent
  readonly storage: FakeConsentStore
  readonly time: FakeAiTimers
  lines(): readonly string[]
}

function rig(): Rig {
  const storage = fakeConsentStore()
  const log = fakeAiLog()
  const time = fakeAiTimers()
  const consent = createAiConsent({ store: storage.store, person: PERSON, onChange: () => undefined, log: log.sink, timers: time.timers })
  return { consent, storage, time, lines: () => log.lines.map((line) => line.message) }
}

/** Whether a promise has settled, read without waiting for it. */
function watch(work: Promise<AiConsentAnswer>): () => AiConsentAnswer | null {
  let answer: AiConsentAnswer | null = null
  void work.then((value) => {
    answer = value
  })
  return () => answer
}

describe('a store that does not answer', () => {
  it('a read that hangs counts as failed after the bound, the tap answers, and the late answer is still taken', async () => {
    const r = rig()
    r.storage.put(PERSON, { version: 1, granted: ['hub-local'] })
    r.storage.holdReads(true)
    const tap = r.consent.request('device', yes)
    const answered = watch(tap)
    await flush()
    r.time.advance(AI_CONSENT_STORE_TIMEOUT_MS - 1)
    await flush()
    expect(answered()).toBeNull()
    expect(r.consent.state()).toEqual({ loaded: false, read: 'pending', granted: [] })
    r.time.advance(1)
    expect(await tap).toBe('granted')
    expect(r.consent.state()).toEqual({ loaded: false, read: 'failed', granted: ['device'] })
    expect(r.lines()).toEqual(['ai-consent-read outcome=failed cause=timeout', 'ai-consent reach=device outcome=granted stored=false'])
    expect(r.storage.writeCalls()).toBe(0)
    r.storage.holdReads(false)
    r.storage.release()
    await flush()
    expect(r.consent.state()).toEqual({ loaded: true, granted: ['device', 'hub-local'] })
    expect(r.lines()).toContain('ai-consent-read outcome=recovered')
    expect(r.time.pending()).toBe(0)
  })

  it('a write that hangs does not hold the tap, is logged, and no second write goes out while it is still out', async () => {
    const r = rig()
    await r.consent.load()
    r.storage.holdWrites(true)
    const tap = r.consent.request('hub-local', yes)
    const answered = watch(tap)
    await flush()
    expect(answered()).toBeNull()
    r.time.advance(AI_CONSENT_STORE_TIMEOUT_MS)
    expect(await tap).toBe('granted')
    expect(r.lines()).toEqual(['ai-consent-save outcome=failed cause=timeout', 'ai-consent reach=hub-local outcome=granted stored=false'])
    expect(await r.consent.request('hub-cloud', yes)).toBe('granted')
    expect(r.storage.writeCalls()).toBe(1)
    expect(r.lines()).toContain('ai-consent reach=hub-cloud outcome=granted stored=false')
    // The first write lands late: it stored the first grant only, and the second one is still owed.
    r.storage.holdWrites(false)
    r.storage.release()
    await flush()
    expect(r.storage.writes).toEqual([{ person: PERSON, record: { version: 1, granted: ['hub-local'] } }])
    await r.consent.load()
    await flush()
    expect(r.storage.writes[1]).toEqual({ person: PERSON, record: { version: 1, granted: ['hub-local', 'hub-cloud'] } })
    await r.consent.load()
    await flush()
    expect(r.storage.writeCalls()).toBe(2)
    expect(r.time.pending()).toBe(0)
  })
})

describe('a grant that did not reach the store', () => {
  it('is logged, and written again with the next grant', async () => {
    const r = rig()
    await r.consent.load()
    r.storage.failWrites(true)
    expect(await r.consent.request('device', yes)).toBe('granted')
    expect(r.lines()).toEqual(['ai-consent-save outcome=failed cause=error', 'ai-consent reach=device outcome=granted stored=false'])
    r.storage.failWrites(false)
    expect(await r.consent.request('hub-local', yes)).toBe('granted')
    expect(r.storage.writes).toEqual([{ person: PERSON, record: { version: 1, granted: ['device', 'hub-local'] } }])
    expect(r.lines()).toContain('ai-consent reach=hub-local outcome=granted stored=true')
  })

  it('is written again at the next load, once, and a request it covers does not write', async () => {
    const r = rig()
    await r.consent.load()
    r.storage.failWrites(true)
    expect(await r.consent.request('hub-local', yes)).toBe('granted')
    expect(await r.consent.request('device', yes)).toBe('granted')
    expect(r.storage.writeCalls()).toBe(1)
    r.storage.failWrites(false)
    await r.consent.load()
    await flush()
    expect(r.storage.writes).toEqual([{ person: PERSON, record: { version: 1, granted: ['hub-local'] } }])
    await r.consent.load()
    await flush()
    expect(r.storage.writeCalls()).toBe(2)
    expect(r.time.pending()).toBe(0)
  })
})

describe('an answer of the session while the store is unread', () => {
  const choose = (consent: AiConsent, engineChoice: 'device' | 'hub'): AiChoice =>
    chooseAiEngine({ enabled: true, engineChoice, consent: consent.state(), engines: [DEVICE, HUB], requirement: { task: 'generate', languages: ['de'] } })

  it('covers its own reach, and a wider one reads unknown, never consent-needed', async () => {
    const r = rig()
    r.storage.failReads(true)
    expect(await r.consent.request('device', yes)).toBe('granted')
    expect(choose(r.consent, 'device').availability).toMatchObject({ state: 'available', reach: 'device' })
    const wider = choose(r.consent, 'hub')
    expect(wider.availability).toEqual({ state: 'unknown' })
    expect(wider.chosen?.reach).toBe('hub-local')
  })

  it('requestConsent then asks for the wider reach, for the session', async () => {
    const r = rig()
    r.storage.failReads(true)
    await r.consent.request('device', yes)
    expect(await requestAiConsent(() => choose(r.consent, 'hub'), r.consent, yes)).toBe('granted')
    expect(choose(r.consent, 'hub').availability).toMatchObject({ state: 'available', reach: 'hub-local' })
    expect(r.storage.writeCalls()).toBe(0)
  })
})

describe('one consent per person', () => {
  it('hands out the same consent for a person every time, and another one for another person', async () => {
    const storage = fakeConsentStore()
    const registry = createAiConsentRegistry({ store: storage.store, onChange: () => undefined, log: fakeAiLog().sink, timers: fakeAiTimers().timers })
    const first = registry.of(PERSON)
    expect(registry.of(PERSON)).toBe(first)
    const other = registry.of('person-2@hub-1')
    expect(other).not.toBe(first)
    await first.load()
    expect(await registry.of(PERSON).request('hub-local', yes)).toBe('granted')
    expect(first.state()).toEqual({ loaded: true, granted: ['hub-local'] })
    await other.load()
    expect(other.state()).toEqual({ loaded: true, granted: [] })
  })
})
