import { describe, expect, it } from 'vitest'

import {
  parseRingList,
  parseRingSetAnswer,
  ringOptions,
  ringRefusalKey,
  ringShortfall,
  type RingPhone,
} from '../doorbell-ring.js'

const phone = (extra: Partial<RingPhone> = {}): RingPhone => ({
  deviceId: 7,
  label: 'Phone A',
  mode: 'off',
  setByUser: 'own',
  ...extra,
})

const blocked = (p: RingPhone): Record<string, string | null> =>
  Object.fromEntries(ringOptions(p).map((o) => [o.choice, o.blocked]))

describe('which choices can be taken', () => {
  it('offers the four in order, the one in force marked', () => {
    const options = ringOptions(phone({ mode: 'call' }))
    expect(options.map((o) => o.choice)).toEqual(['off', 'notification', 'call', 'both'])
    expect(options.filter((o) => o.selected).map((o) => o.choice)).toEqual(['call'])
  })

  it('an unknown canBeCalled stays choosable', () => {
    expect(blocked(phone())).toEqual({ off: null, notification: null, call: null, both: null })
  })

  it('a phone that cannot be called: Call and both are inert', () => {
    expect(blocked(phone({ canBeCalled: false }))).toEqual({
      off: null,
      notification: null,
      call: 'cannot-be-called',
      both: 'cannot-be-called',
    })
  })

  it('a calls-only phone: Notification is inert, both stays a call with no notification promised', () => {
    const options = ringOptions(phone({ callsOnly: true }))
    expect(blocked(phone({ callsOnly: true }))).toEqual({ off: null, notification: 'calls-only', call: null, both: null })
    expect(options.map((o) => o.callOnly)).toEqual([false, false, false, true])
  })

  it('Nothing is always choosable', () => {
    expect(blocked(phone({ canBeCalled: false, callsOnly: true })).off).toBeNull()
  })
})

describe('what the choice in force does not do', () => {
  it('says nothing when it does what it says', () => {
    expect(ringShortfall(phone({ mode: 'off', canBeCalled: false, callsOnly: true }))).toBeNull()
    expect(ringShortfall(phone({ mode: 'call', callsOnly: true }))).toBeNull()
  })

  it('names what is missing', () => {
    expect(ringShortfall(phone({ mode: 'notification', callsOnly: true }))).toBe('calls-only')
    expect(ringShortfall(phone({ mode: 'call', canBeCalled: false }))).toBe('cannot-be-called')
    expect(ringShortfall(phone({ mode: 'both', canBeCalled: false }))).toBe('cannot-be-called')
    expect(ringShortfall(phone({ mode: 'both', callsOnly: true }))).toBe('no-notification')
  })
})

describe('reading the hub answer', () => {
  const list = { supported: true, phones: [{ deviceId: 7, label: 'Phone A', mode: 'both', setByUser: 'person' }] }

  it('reads a list, leaving the unknown unknown', () => {
    expect(parseRingList(list)).toEqual(list)
    expect(parseRingList(list)?.phones[0]?.canBeCalled).toBeUndefined()
  })

  it('refuses what it cannot read', () => {
    expect(parseRingList(null)).toBeNull()
    expect(parseRingList({ phones: [] })).toBeNull()
    expect(parseRingList({ supported: true, phones: [{ ...list.phones[0], mode: 'siren' }] })).toBeNull()
  })

  it('a setMine answer is the new list or a refusal', () => {
    expect(parseRingSetAnswer(list)).toEqual({ refused: false, list })
    expect(parseRingSetAnswer({ status: 'refused', reason: 'list-full' })).toEqual({ refused: true, reason: 'list-full' })
    expect(parseRingSetAnswer({ status: 'ok' })).toBeNull()
  })

  it('every refusal has its sentence, an unknown one the general one', () => {
    const keys = ['not-yours', 'no-doorbell', 'cannot-be-called', 'list-full', 'new-reason'].map(ringRefusalKey)
    expect(new Set(keys).size).toBe(5)
    expect(keys[4]).toBe('v2.doorbellRing.refused.generic')
  })
})
