/** Where a conversation has been, and what goes when its person does (planning#1665). */
import { describe, expect, it } from 'vitest'

import { createAiConsent, createAiConsentRegistry } from '../kit-ai-consent.js'
import type { AiConsentItem } from '../kit-ai-consent-items.js'
import { fakeAiTimers } from './kit-ai-fake-timers.js'
import { away, HOME, yesTo } from './kit-ai-chat-pipe-rig.js'
import { fakeConsentStore, flush, type FakeConsentStore } from './kit-ai-fakes.js'

const ANN = 'hub-1:ann'
const BOB = 'hub-1:bob'
const here = (conversation = 'c-1'): AiConsentItem => ({ kind: 'conversation', conversation, away: false })
const record = (...granted: readonly AiConsentItem[]) => ({ version: 2, granted })

function depsOf(storage: FakeConsentStore) {
  return { store: storage.store, onChange: () => undefined, log: () => undefined, timers: fakeAiTimers().timers }
}
async function consentOver(stored: readonly AiConsentItem[], read = true) {
  const storage = fakeConsentStore()
  storage.put(ANN, record(...stored))
  const consent = createAiConsent({ ...depsOf(storage), person: ANN })
  if (read) await consent.load()
  return { storage, consent, granted: () => consent.state().granted }
}

describe('where a conversation has been', () => {
  it('is kept from the first answer of this device, and a run on the hub does not change it', async () => {
    const { consent, granted, storage } = await consentOver([])
    consent.place('c-1', false)
    consent.place('c-1', true)
    expect(granted()).toEqual([here()])
    await flush()
    expect(storage.writes.at(-1)?.record.granted).toEqual([here()])
  })

  it('is away when its first message went to the hub, until this device answers in it', async () => {
    const { consent, granted } = await consentOver([])
    consent.place('c-1', true)
    expect(granted()).toEqual([away()])
    consent.place('c-1', false)
    expect(granted()).toEqual([here()])
  })

  it('a run on the hub before the store was read says nothing against what the store holds', async () => {
    const { consent, granted } = await consentOver([here()], false)
    consent.place('c-1', true)
    consent.place('c-2', true)
    // Not known yet, so it is no yes either.
    expect(granted()).toEqual([])
    await consent.load()
    expect(granted()).toEqual([here(), away('c-2')])
  })

  it('an answer of this device before the store was read is newer than what the store holds', async () => {
    const { consent, granted } = await consentOver([away()], false)
    consent.place('c-1', false)
    await consent.load()
    expect(granted()).toEqual([here()])
  })
})

describe('a person whose record is deleted', () => {
  it('is forgotten in memory too, and nobody else is', async () => {
    const storage = fakeConsentStore()
    storage.put(ANN, record(HOME, yesTo('a')))
    storage.put(BOB, record(yesTo('b')))
    const people = createAiConsentRegistry(depsOf(storage))
    const [ann, bob] = [people.of(ANN), people.of(BOB)]
    await Promise.all([ann.load(), bob.load()])
    storage.forget((person) => person === ANN)
    expect(ann.state().granted).toEqual([])
    expect(people.of(BOB)).toBe(bob)
    expect(bob.state().granted).toEqual([yesTo('b')])
    await people.of(ANN).load()
    expect(people.of(ANN).state()).toEqual({ loaded: true, granted: [] })
  })

  it('leaves nothing that is written afterwards: a yes on its sheet, a place, a write that was late', async () => {
    const storage = fakeConsentStore()
    const people = createAiConsentRegistry(depsOf(storage))
    const ann = people.of(ANN)
    await ann.load()
    let yes: (answer: 'granted') => void = () => undefined
    const asked = ann.request('hub-local', () => new Promise((resolve) => (yes = resolve)))
    await flush()
    storage.forget((person) => person === ANN)
    yes('granted')
    ann.place('c-1', false)
    expect(await asked).toBe('declined')
    expect(ann.state().granted).toEqual([])
    expect(storage.writeCalls()).toBe(0)
  })
})
