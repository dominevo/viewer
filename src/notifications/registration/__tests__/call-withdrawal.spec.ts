/** A phone nobody is signed in on takes its call token back from the relay, and owes it until the relay says so (planning#1756). */
import { beforeEach, describe, expect, it } from 'vitest'

import { createCallWithdrawal, type CallDebt, type CallWithdrawalDeps } from '../call-withdrawal.js'

const stored = new Map<string, string>()
const signedIn = new Set<string>()
/** The saved hubs, and those of them whose pushes may open with the one slot of an earlier build. */
const saved = new Set<string>()
const oldSlotUsers = new Set<string>()
const patched: CallDebt[] = []
/** What native keeps: the slots that may not ring. */
const silent = new Set<string | null>()
let clock = 1_800_000_000_000
const MINUTE = 60_000
/** What the relay answers; null: it cannot be reached. */
let relay: number | null = 200
let beforePatch: () => Promise<void> = async () => undefined

/** A new one is what the app holds after it was killed: only the storage is left. */
function app(overrides: Partial<CallWithdrawalDeps> = {}) {
  return createCallWithdrawal({
    storage: {
      getItem: async (key) => stored.get(key) ?? null,
      setItem: async (key, value) => void stored.set(key, value),
      removeItem: async (key) => void stored.delete(key),
    },
    isSignedIn: async (hubKey) => signedIn.has(hubKey),
    isLeaving: async () => false,
    revoke: async (debt) => {
      await beforePatch()
      patched.push(debt)
      return relay
    },
    slotOf: async (hubKey) => (hubKey === 'old' ? null : hubKey),
    savedHubKeys: async () => [...saved],
    mayUseOldSlot: async (hubKey) => oldSlotUsers.has(hubKey),
    setRingAllowed: async (slot, allowed) => void (allowed ? silent.delete(slot) : silent.add(slot)),
    now: () => clock,
    onWarn: () => undefined,
    ...overrides,
  })
}

const ref = (name: string) => ({ relayBaseUrl: 'https://relay.example.test', relayDeviceId: `rd-${name}`, appAttestKeyId: `key-${name}` })
const settled = () => new Promise<void>((resolve) => setTimeout(resolve, 0))
const debtsStored = (): string[] => JSON.parse(stored.get('dominevo.v2.call-token-debts') ?? '[]').map((d: CallDebt) => d.hubKey)

beforeEach(() => {
  stored.clear()
  signedIn.clear()
  saved.clear()
  oldSlotUsers.clear()
  silent.clear()
  patched.length = 0
  relay = 200
  beforePatch = async () => undefined
})

describe('a hub nobody is signed in on', () => {
  it('is paid at once, and then nothing is owed', async () => {
    const withdrawal = app()
    await withdrawal.withdraw('a', ref('a'))
    await settled()
    expect(patched).toEqual([{ hubKey: 'a', ...ref('a') }])
    expect(debtsStored()).toEqual([])
    expect(await withdrawal.owesResend('a')).toBe(true)
  })

  it('offline: the debt outlives the app, and the next start pays it', async () => {
    relay = null
    await app().withdraw('a', ref('a'))
    await settled()
    expect(debtsStored()).toEqual(['a'])
    relay = 200
    patched.length = 0
    await app().settle()
    expect(patched.map((d) => d.hubKey)).toEqual(['a'])
    expect(debtsStored()).toEqual([])
  })

  it.each([401, 403, 429, 500])('keeps the debt on %i', async (status) => {
    relay = status
    const withdrawal = app()
    await withdrawal.withdraw('a', ref('a'))
    await withdrawal.settle()
    expect(debtsStored()).toEqual(['a'])
  })

  it.each([204, 404, 410])('ends the debt on %i', async (status) => {
    relay = status
    const withdrawal = app()
    await withdrawal.withdraw('a', ref('a'))
    await withdrawal.settle()
    expect(debtsStored()).toEqual([])
  })

  it('the sign-out does not wait for the relay', async () => {
    beforePatch = () => new Promise<void>(() => undefined)
    await app().withdraw('a', ref('a'))
    expect(debtsStored()).toEqual(['a'])
  })

  it('signed out twice, one debt', async () => {
    relay = null
    const withdrawal = app()
    await withdrawal.withdraw('a', ref('a'))
    await withdrawal.withdraw('a', ref('a'))
    await settled()
    expect(debtsStored()).toEqual(['a'])
  })

  it('two hubs, one signed out: only its own token is taken back', async () => {
    signedIn.add('b')
    const withdrawal = app()
    await withdrawal.withdraw('a', ref('a'))
    await withdrawal.withdraw('b', ref('b'))
    await settled()
    expect(patched.map((d) => d.hubKey)).toEqual(['a'])
    expect(await withdrawal.owesResend('b')).toBe(false)
  })

  it('a registration with no relay address owes nothing, and is still sent again', async () => {
    const withdrawal = app()
    await withdrawal.withdraw('a', null)
    await settled()
    expect(patched).toEqual([])
    expect(await withdrawal.owesResend('a')).toBe(true)
  })

  it('holds 16 debts at most, the oldest dropped', async () => {
    relay = null
    const withdrawal = app()
    for (let i = 0; i < 18; i += 1) await withdrawal.withdraw(`hub-${i}`, ref(String(i)))
    expect(debtsStored()).toHaveLength(16)
    expect(debtsStored()).not.toContain('hub-1')
  })
})

describe('signing in wins', () => {
  it('a debt still owed is dropped, and the relay is not asked', async () => {
    relay = null
    const withdrawal = app()
    await withdrawal.withdraw('a', ref('a'))
    await settled()
    patched.length = 0
    signedIn.add('a')
    relay = 200
    await withdrawal.settle()
    expect(patched).toEqual([])
    expect(debtsStored()).toEqual([])
  })

  it('a token is not sent while nobody is signed in', async () => {
    let sends = 0
    const answer = await app().send('a', 'voip', async () => ({ ok: true, n: (sends += 1) }))
    expect(answer).toBeNull()
    expect(sends).toBe(0)
  })

  it('the send that succeeds settles the hub: nothing left to resend or to revoke', async () => {
    relay = null
    const withdrawal = app()
    await withdrawal.withdraw('a', ref('a'))
    await settled()
    signedIn.add('a')
    await withdrawal.send('a', 'voip', async () => ({ ok: true }))
    expect(await withdrawal.owesResend('a')).toBe(false)
    expect(debtsStored()).toEqual([])
  })

  it('a send that fails keeps the resend owed', async () => {
    const withdrawal = app()
    await withdrawal.withdraw('a', ref('a'))
    await settled()
    signedIn.add('a')
    await withdrawal.send('a', 'voip', async () => ({ ok: false }))
    expect(await withdrawal.owesResend('a')).toBe(true)
  })

  it('a revoke waits for the send under way, so the send cannot land after it', async () => {
    signedIn.add('a')
    const order: string[] = []
    let finish: () => void = () => undefined
    const held = new Promise<void>((resolve) => {
      finish = resolve
    })
    const withdrawal = app({
      revoke: async () => {
        order.push('revoke')
        return 200
      },
    })
    const sending = withdrawal.send('a', 'voip', async () => {
      await held
      order.push('sent')
      return { ok: true }
    })
    await settled()
    signedIn.delete('a')
    await withdrawal.withdraw('a', ref('a'))
    await settled()
    expect(order).toEqual([])
    finish()
    await sending
    await settled()
    expect(order).toEqual(['sent', 'revoke'])
    expect(await withdrawal.owesResend('a')).toBe(true)
  })

  it('signed out and in again while a send is out: the token is still sent again', async () => {
    signedIn.add('a')
    let finish: () => void = () => undefined
    const held = new Promise<void>((resolve) => {
      finish = resolve
    })
    const withdrawal = app()
    const sending = withdrawal.send('a', 'voip', async () => {
      await held
      return { ok: true }
    })
    await settled()
    signedIn.delete('a')
    await withdrawal.withdraw('a', ref('a'))
    signedIn.add('a')
    finish()
    await sending
    expect(await withdrawal.owesResend('a')).toBe(true)
  })
})

describe('the phone\'s own refusal to ring', () => {
  it('is set at the sign-out, before the relay is reached, for the slot of that hub only', async () => {
    relay = null
    signedIn.add('b')
    const withdrawal = app()
    await withdrawal.withdraw('a', ref('a'))
    await withdrawal.withdraw('old', null)
    await withdrawal.withdraw('b', ref('b'))
    expect([...silent]).toEqual(['a', null])
  })

  it('stays after the relay was paid', async () => {
    const withdrawal = app()
    await withdrawal.withdraw('a', ref('a'))
    await withdrawal.settle()
    expect([...silent]).toEqual(['a'])
  })

  it('is lifted on the next pass of a signed-in hub, even when the relay cannot be told', async () => {
    const withdrawal = app()
    await withdrawal.withdraw('a', ref('a'))
    await settled()
    signedIn.add('a')
    await withdrawal.send('a', 'voip', async () => ({ ok: false }))
    expect([...silent]).toEqual([])
  })

  it('is lifted on the next start or return for a hub signed in to again', async () => {
    relay = null
    await app().withdraw('old', null)
    signedIn.add('old')
    await app().settle()
    expect([...silent]).toEqual([])
  })

  it('a lift that fails is tried again', async () => {
    let broken = true
    const withdrawal = app({
      setRingAllowed: async (slot, allowed) => {
        if (allowed && broken) throw new Error('native')
        if (allowed) silent.delete(slot)
        else silent.add(slot)
      },
    })
    await withdrawal.withdraw('a', ref('a'))
    await settled()
    signedIn.add('a')
    await withdrawal.send('a', 'voip', async () => ({ ok: true }))
    broken = false
    await withdrawal.settle()
    expect([...silent]).toEqual([])
  })
})

it('a relay that answers and does not take it is asked again only after a pause, which grows, more on 429', async () => {
  relay = 500
  const withdrawal = app()
  await withdrawal.withdraw('a', ref('a'))
  await settled()
  const asked = async (minutes: number): Promise<number> => {
    clock += minutes * MINUTE
    // Killed and started again in between: the pause is stored with the debt.
    await app().settle()
    return patched.length
  }
  expect(await asked(0.5)).toBe(1)
  expect(await asked(0.5)).toBe(2)
  expect(await asked(1)).toBe(2)
  expect(await asked(1)).toBe(3)
  relay = 429
  expect(await asked(4)).toBe(4)
  // Fifth failure's worth of pause after one 429: 32 minutes, not 8.
  expect(await asked(31)).toBe(4)
  expect(await asked(1)).toBe(5)
  // Never longer than an hour, and the debt is still there.
  expect(await asked(60)).toBe(6)
  expect(debtsStored()).toEqual(['a'])
})

it('a relay that was never reached costs no pause: the next return asks again', async () => {
  relay = null
  await app().withdraw('a', ref('a'))
  await settled()
  await app().settle()
  expect(patched).toHaveLength(2)
})

/** The same start over and over with nobody signed in: each one withdraws again. */
describe('a hub withdrawn again', () => {
  it('keeps the pause of what it owes', async () => {
    relay = 429
    await app().withdraw('a', ref('a'))
    await settled()
    expect(patched).toHaveLength(1)
    await app().withdraw('a', ref('a'))
    await settled()
    expect(patched).toHaveLength(1)
  })

  it('owes nothing once the relay took it back, however many starts follow', async () => {
    await app().withdraw('a', ref('a'))
    await settled()
    await app().withdraw('a', ref('a'))
    await settled()
    expect(patched).toHaveLength(1)
    expect(debtsStored()).toEqual([])
    expect(silent.has('a')).toBe(true)
  })

  it('owes again after somebody signed in in between', async () => {
    const withdrawal = app()
    await withdrawal.withdraw('a', ref('a'))
    await settled()
    signedIn.add('a')
    await withdrawal.signedIn('a')
    signedIn.delete('a')
    await withdrawal.withdraw('a', ref('a'))
    await settled()
    expect(patched).toHaveLength(2)
  })
})

describe('a sign-in', () => {
  it('lets the hub ring with no registration pass, and drops what was owed', async () => {
    relay = null
    const withdrawal = app()
    await withdrawal.withdraw('a', ref('a'))
    await settled()
    signedIn.add('a')
    await withdrawal.signedIn('a')
    expect(silent.has('a')).toBe(false)
    expect(debtsStored()).toEqual([])
    expect(await withdrawal.owesResend('a')).toBe(true)
  })

  it('the pass after it failing leaves it ringing', async () => {
    const withdrawal = app()
    await withdrawal.withdraw('a', ref('a'))
    await settled()
    signedIn.add('a')
    await withdrawal.signedIn('a')
    await withdrawal.send('a', 'voip', async () => ({ ok: false }))
    expect(silent.has('a')).toBe(false)
  })

  it('lifts nothing for a hub nobody is signed in on', async () => {
    const withdrawal = app()
    await withdrawal.withdraw('a', ref('a'))
    await withdrawal.signedIn('a')
    expect(silent.has('a')).toBe(true)
  })
})

describe('the one slot of an earlier build', () => {
  it('is left ringing while another signed-in hub may use it', async () => {
    saved.add('old').add('second')
    signedIn.add('second')
    oldSlotUsers.add('old').add('second')
    await app().withdraw('old', ref('old'))
    expect(silent.has(null)).toBe(false)
  })

  it.each([
    ['the other hub is signed out too', false, true],
    ['the other hub has a slot of its own', true, false],
  ])('is silenced when %s', async (_why, otherSignedIn, otherUses) => {
    saved.add('old').add('second')
    oldSlotUsers.add('old')
    if (otherSignedIn) signedIn.add('second')
    if (otherUses) oldSlotUsers.add('second')
    await app().withdraw('old', ref('old'))
    expect(silent.has(null)).toBe(true)
  })

  it('rings again when a hub that may use it signs in', async () => {
    saved.add('old').add('second')
    await app().withdraw('old', ref('old'))
    expect(silent.has(null)).toBe(true)
    oldSlotUsers.add('second')
    signedIn.add('second')
    await app().signedIn('second')
    expect(silent.has(null)).toBe(false)
  })
})

describe('the one slot of an earlier build, after an app killed mid sign-in', () => {
  it('is lifted by the next send of the hub signed in to', async () => {
    saved.add('old').add('a')
    oldSlotUsers.add('old').add('a')
    await app().withdraw('old', null)
    expect(silent.has(null)).toBe(true)
    // The session of `a` was written, and the app died before anything lifted.
    signedIn.add('a')
    await app().send('a', 'token-a', async () => ({ ok: true }))
    expect(silent.has(null)).toBe(false)
  })
})
