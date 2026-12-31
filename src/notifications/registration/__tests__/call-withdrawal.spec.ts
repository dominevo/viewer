/** A phone nobody is signed in on takes its call token back from the relay, and owes it until the relay says so (planning#1756). */
import { beforeEach, describe, expect, it } from 'vitest'

import { createCallWithdrawal, type CallDebt, type CallWithdrawalDeps } from '../call-withdrawal.js'

const stored = new Map<string, string>()
const signedIn = new Set<string>()
const patched: CallDebt[] = []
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
    revoke: async (debt) => {
      await beforePatch()
      patched.push(debt)
      return relay
    },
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
