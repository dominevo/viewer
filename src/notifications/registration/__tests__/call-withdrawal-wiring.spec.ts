/**
 * The iPhone wiring of a sign-out (planning#1756): what the runtime stores, what it sends the relay, what a restart
 * pays.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({
  stored: new Map<string, string>(),
  tokens: new Map<string, string>(),
  patches: [] as Array<{ url: string; body: string | undefined }>,
  offline: false,
  ringing: [] as Array<[string | null, boolean]>,
  os: 'ios',
  revoked: [] as string[],
}))
vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: async (key: string) => h.stored.get(key) ?? null,
    setItem: async (key: string, value: string) => void h.stored.set(key, value),
    removeItem: async (key: string) => void h.stored.delete(key),
  },
}))
vi.mock('react-native', () => ({
  Platform: {
    get OS() {
      return h.os
    },
  },
}))
vi.mock('../../../../modules/push-kit/src/android-call-push.js', () => ({
  revokeAndroidCallPush: async (hubKey: string) => void h.revoked.push(hubKey),
}))
vi.mock('expo-constants', () => ({ default: { expoConfig: {} } }))
vi.mock('dominevo-push-kit', () => ({
  appAttestAssert: async () => 'assertion',
  supportsKeySlots: true,
  isPushKitAvailable: true,
  setRingAllowed: async (hubKey: string | null, allowed: boolean) => void h.ringing.push([hubKey, allowed]),
}))
vi.mock('../../push-token.js', () => ({ fetchAndStorePushToken: vi.fn(), getNotificationsEnabled: vi.fn(), getPushToken: vi.fn() }))
vi.mock('../../../lib/logger.js', () => ({ log: { warn: vi.fn(), info: vi.fn(), error: vi.fn(), debug: vi.fn() } }))
vi.mock('../../../connection/server-store.js', () => ({
  secretKeySafe: (key: string) => key,
  ServerStore: class {
    getToken = async (hubKey: string) => h.tokens.get(hubKey) ?? null
    getServers = async () => [{ id: 'a' }, { id: 'b' }]
    getActiveServerId = async () => null
  },
}))

const meta = (name: string): string =>
  JSON.stringify({
    deviceId: '1',
    apnsToken: 'a',
    keyFingerprint: 'f',
    relayDeviceId: `rd-${name}`,
    appAttestKeyId: 'k',
    relayBaseUrl: 'https://relay.example.test',
    voipToken: 'v',
  })

/** A freshly started app: only what is stored is left. */
async function app(): Promise<typeof import('../runtime.js')> {
  vi.resetModules()
  return import('../runtime.js')
}

const idle = () => new Promise<void>((resolve) => setTimeout(resolve, 20))

beforeEach(() => {
  h.stored.clear()
  h.tokens.clear()
  h.patches.length = 0
  h.ringing.length = 0
  h.offline = false
  h.os = 'ios'
  h.revoked.length = 0
  h.stored.set('dominevo.v2.push-registration@a', meta('a'))
  h.stored.set('dominevo.v2.push-registration@b', meta('b'))
  h.tokens.set('b', 'token')
  vi.stubGlobal('fetch', async (url: string, init: { method: string; body?: string }) => {
    if (h.offline) throw new TypeError('Network request failed')
    if (init.method === 'PATCH') h.patches.push({ url, body: init.body })
    return { status: 200, json: async () => ({ challenge: 'C'.repeat(43) }) }
  })
})

describe('a sign-out on an iPhone', () => {
  it('offline, then killed, then started again: the relay gets the null then', async () => {
    h.offline = true
    await (await app()).forgetDoorbellCalls('a')
    await idle()
    expect(h.patches).toEqual([])
    expect(h.ringing).toEqual([['a', false]])
    h.offline = false
    await (await app()).refreshDoorbellCalls()
    expect(h.patches).toEqual([{ url: 'https://relay.example.test/api/v1/relay/devices/rd-a', body: '{"voipToken":null}' }])
    await (await app()).refreshDoorbellCalls()
    expect(h.patches).toHaveLength(1)
  })

  it('takes back the token of the hub signed out, never of one still signed in', async () => {
    const runtime = await app()
    await runtime.forgetDoorbellCalls('a')
    await runtime.forgetDoorbellCalls('b')
    await idle()
    expect(h.patches.map((p) => p.url)).toEqual(['https://relay.example.test/api/v1/relay/devices/rd-a'])
  })

  it('a hub signed in to again may ring from the next start or return', async () => {
    h.offline = true
    await (await app()).forgetDoorbellCalls('a')
    h.tokens.set('a', 'token')
    await (await app()).refreshDoorbellCalls()
    expect(h.ringing.at(-1)).toEqual(['a', true])
  })
})

describe('what a start and a sign-in do on an iPhone', () => {
  it('a saved hub found signed out, whose calls were on, is silenced and owed', async () => {
    h.offline = true
    await (await app()).settleSignedOutHubCalls('a')
    await idle()
    expect(h.ringing).toEqual([['a', false]])
    expect(h.stored.get('dominevo.v2.call-token-debts')).toContain('rd-a')
  })

  it('one whose calls were off, or that never registered, is left alone', async () => {
    const { voipToken: _off, ...rest } = JSON.parse(meta('a'))
    h.stored.set('dominevo.v2.push-registration@a', JSON.stringify(rest))
    const runtime = await app()
    await runtime.settleSignedOutHubCalls('a')
    await runtime.settleSignedOutHubCalls('never')
    expect(h.ringing).toEqual([])
  })

  it('a sign-in lets the hub ring at once', async () => {
    h.offline = true
    await (await app()).forgetDoorbellCalls('a')
    h.tokens.set('a', 'token')
    await (await app()).allowDoorbellCalls('a')
    expect(h.ringing).toContainEqual(['a', true])
  })
})

describe('a sign-out not yet over, on an iPhone', () => {
  it('silences the hub and owes its token while the session is still stored, and asks the relay only after', async () => {
    h.tokens.set('a', 'token')
    h.stored.set('dominevo.v2.signing-out', '["a"]')
    const runtime = await app()
    await runtime.silenceDoorbellCalls('a')
    await idle()
    expect(h.ringing).toEqual([['a', false]])
    expect(h.stored.get('dominevo.v2.call-token-debts')).toContain('rd-a')
    expect(h.patches).toEqual([])
    h.tokens.delete('a')
    await runtime.forgetDoorbellCalls('a')
    await idle()
    expect(h.patches).toHaveLength(1)
  })
})

describe('a start on an Android phone', () => {
  it('drops the registration of a hub found signed out, and does nothing for one whose calls were off', async () => {
    h.os = 'android'
    const runtime = await app()
    await runtime.settleSignedOutHubCalls('never')
    expect(h.revoked).toEqual([])
    await runtime.settleSignedOutHubCalls('a')
    expect(h.revoked).toEqual(['a'])
    expect(h.stored.has('dominevo.v2.push-registration@a')).toBe(false)
  })
})
