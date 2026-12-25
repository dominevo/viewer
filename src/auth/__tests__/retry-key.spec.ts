/**
 * The retry key of a renewal (planning#1317): a refresh whose answer was lost is asked again with the same key, so the
 * hub can tell the phone that lost its new token from somebody who stole the old one. The real store over a fake
 * keychain; a new renewer over the same keychain is the app killed and started again.
 */
import { randomBytes } from 'node:crypto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ServerStore, signInWrite, type KvStore } from '../../connection/server-store.js'
import type { FetchLike } from '../hub-auth-wire.js'
import { createSessionRenewer } from '../session-renewer.js'

const lines = vi.hoisted(() => [] as unknown[])
vi.mock('../../lib/logger.js', () => {
  const line = (...a: unknown[]): void => void lines.push(a)
  return { log: { debug: line, info: line, warn: line, error: line } }
})

const generator = vi.hoisted(() => ({ asked: [] as number[], missing: false }))
vi.mock('../../device-cert/pkce-expo.js', () => ({
  expoPkcePrimitives: {
    randomBytes: (length: number) => {
      if (generator.missing) throw new Error('not part of this app build')
      generator.asked.push(length)
      return new Uint8Array(randomBytes(length))
    },
  },
}))

const HUB = 'https://hub.test'
const SLOT = 'v2.retrykey.https_003a_002f_002fhub.test'
const KEY = /^[A-Za-z0-9_-]{43}$/
type Answer = 'lost' | number

function memory(map: Map<string, string>, refuse: (key: string) => boolean = () => false): KvStore {
  return {
    getItem: async (key) => map.get(key) ?? null,
    setItem: async (key, value) => {
      if (refuse(key)) throw new Error('locked')
      map.set(key, value)
    },
    removeItem: async (key) => {
      if (refuse(`-${key}`)) throw new Error('locked')
      map.delete(key)
    },
  }
}

function phone() {
  const keychain = new Map<string, string>()
  const world = { refuse: (_key: string): boolean => false, answers: [] as Answer[], sent: [] as { refreshToken: string; retryKey?: string }[], slotAtSend: [] as (string | undefined)[] }
  const store = new ServerStore(memory(new Map()), { secrets: memory(keychain, (key) => world.refuse(key)) })
  const fetchFn: FetchLike = async (_url, init) => {
    world.sent.push(JSON.parse(String(init?.body)).json)
    world.slotAtSend.push(keychain.get(SLOT))
    const answer = world.answers.shift() ?? 'lost'
    if (answer === 'lost') throw new Error('connection lost')
    return new Response(JSON.stringify({ result: { data: { json: { token: `access-${answer}`, refreshToken: `csr_${answer}` } } } }))
  }
  const start = () => {
    const renewer = createSessionRenewer({ vault: store })
    return { renewer, renew: (id = HUB) => renewer.renew(id, { serverUrl: HUB, currentToken: 'access', client: null, fetchFn }) }
  }
  return { keychain, world, store, start }
}
const signedIn = async () => {
  const p = phone()
  await p.store.setSession(HUB, signInWrite({ token: 'access-1', refreshToken: 'csr_1' }))
  return p
}

beforeEach(() => {
  lines.length = 0
  generator.asked = []
  generator.missing = false
})
afterEach(() => void vi.restoreAllMocks())

describe('a renewal and its retry key', () => {
  it('sends 32 random bytes, stored before the request leaves, and deletes them once the new token is stored', async () => {
    const { keychain, world, start } = await signedIn()
    world.answers = [2]
    expect((await start().renew()).status).toBe('renewed')
    expect(world.sent).toEqual([{ refreshToken: 'csr_1', retryKey: expect.stringMatching(KEY) }])
    expect(world.slotAtSend[0]).toContain(world.sent[0]?.retryKey)
    expect(generator.asked).toEqual([32])
    expect(keychain.has(SLOT)).toBe(false)
  })

  it('the answer was lost: the next try sends the same key', async () => {
    const { world, start } = await signedIn()
    world.answers = ['lost', 2]
    const { renew } = start()
    expect((await renew()).status).toBe('failed')
    expect((await renew()).status).toBe('renewed')
    expect(world.sent[0]?.retryKey).toMatch(KEY)
    expect(world.sent[1]).toEqual(world.sent[0])
  })

  it('killed between sending and storing: the app started again sends the same key', async () => {
    const { world, start } = await signedIn()
    await start().renew()
    world.answers = [2]
    expect((await start().renew()).status).toBe('renewed')
    expect(world.sent[0]?.retryKey).toMatch(KEY)
    expect(world.sent[1]).toEqual(world.sent[0])
  })

  it('killed between storing and deleting: the old key is not sent with the new token', async () => {
    const { world, start } = await signedIn()
    world.answers = [2, 3]
    world.refuse = (key) => key === `-${SLOT}`
    expect((await start().renew()).status).toBe('renewed')
    world.refuse = () => false
    await start().renew()
    expect(world.sent.map((input) => input.refreshToken)).toEqual(['csr_1', 'csr_2'])
    expect(world.sent[1]?.retryKey).toMatch(KEY)
    expect(world.sent[1]?.retryKey).not.toBe(world.sent[0]?.retryKey)
  })

  it('a key made for another token is replaced', async () => {
    const { keychain, world, start, store } = await signedIn()
    const { renew } = start()
    await renew()
    await store.setSession(HUB, signInWrite({ token: 'access-9', refreshToken: 'csr_9' }))
    await renew()
    expect(world.sent[1]).toMatchObject({ refreshToken: 'csr_9', retryKey: expect.stringMatching(KEY) })
    expect(world.sent[1]?.retryKey).not.toBe(world.sent[0]?.retryKey)
    expect(keychain.get(SLOT)).not.toContain(world.sent[0]?.retryKey)
  })

  it('a slot that cannot be understood is replaced', async () => {
    const { keychain, world, start } = await signedIn()
    keychain.set(SLOT, '{"for":"csr_1","key":"short"}')
    await start().renew()
    expect(world.sent[0]?.retryKey).toMatch(KEY)
  })

  it('the keychain takes no key: renewed without one', async () => {
    const { world, start } = await signedIn()
    world.answers = [2]
    world.refuse = (key) => key === SLOT
    expect((await start().renew()).status).toBe('renewed')
    expect(world.sent).toEqual([{ refreshToken: 'csr_1' }])
  })

  it('no secure generator in this build: renewed without one', async () => {
    const { world, start } = await signedIn()
    world.answers = [2]
    generator.missing = true
    expect((await start().renew()).status).toBe('renewed')
    expect(world.sent).toEqual([{ refreshToken: 'csr_1' }])
  })

  it('the new token could not be stored: the key for the old one stays', async () => {
    const { keychain, world, start } = await signedIn()
    world.answers = [2]
    world.refuse = (key) => key.startsWith('v2.refresh')
    await start().renew()
    expect(keychain.get(SLOT)).toContain(world.sent[0]?.retryKey)
  })

  it('each hub has its own', async () => {
    const { world, start, store } = await signedIn()
    await store.setSession('hub-b', signInWrite({ token: 'b', refreshToken: 'csr_b' }))
    const { renew } = start()
    await renew()
    await renew('hub-b')
    await renew()
    expect(world.sent[1]?.retryKey).not.toBe(world.sent[0]?.retryKey)
    expect(world.sent[2]).toEqual(world.sent[0])
  })

  it.each(['sign-out', 'removal'])('a %s deletes it', async (how) => {
    const { keychain, start, store } = await signedIn()
    await start().renew()
    expect(keychain.has(SLOT)).toBe(true)
    if (how === 'removal') await store.removeServer(HUB)
    else await store.clearToken(HUB, 'sign-out')
    expect([...keychain.keys()]).toEqual([])
  })

  it('a sign-out while it is being stored leaves none behind, and nothing is sent', async () => {
    const { keychain, world, start, store } = await signedIn()
    let write: () => void = () => undefined
    const slow = new Promise<void>((resolve) => (write = resolve))
    const put = store.setRetryKey.bind(store)
    const putting = vi.spyOn(store, 'setRetryKey').mockImplementation(async (id, key) => {
      await slow
      await put(id, key)
    })
    const { renewer, renew } = start()
    const outcome = renew()
    await vi.waitFor(() => expect(putting).toHaveBeenCalled())
    const left = renewer.forget(HUB).then(() => store.clearToken(HUB, 'sign-out'))
    // The keychain is slower than everything the sign-out does by itself.
    setTimeout(write, 30)
    await left
    await outcome
    expect((await outcome).status).toBe('superseded')
    expect(world.sent).toEqual([])
    expect([...keychain.keys()]).toEqual([])
  })

  it('no log line has it', async () => {
    const { world, start } = await signedIn()
    const { renew } = start()
    await renew()
    world.refuse = (key) => key.includes('retrykey')
    world.answers = [2]
    await renew()
    expect(world.sent[0]?.retryKey).toMatch(KEY)
    expect(JSON.stringify(lines)).not.toContain(world.sent[0]?.retryKey)
  })
})
