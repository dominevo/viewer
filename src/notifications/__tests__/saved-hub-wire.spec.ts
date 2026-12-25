import { beforeEach, describe, expect, it, vi } from 'vitest'

interface Call {
  readonly procedure: string
  readonly bearer: string | undefined
  readonly input: unknown
}
const calls: Call[] = []
const script = vi.hoisted(() => ({ answers: [] as unknown[] }))
vi.mock('../../auth/hub-auth-wire.js', () => ({
  postTrpcMutation: async (opts: Call) => {
    calls.push({ procedure: opts.procedure, bearer: opts.bearer, input: opts.input })
    const next = script.answers.shift()
    if (next === undefined) throw new Error('unscripted wire call')
    return next
  },
}))
vi.mock('../registration/runtime.js', () => ({
  getBoundHubClient: () => ({}),
  getBoundHubServerId: () => 'active',
  personalDeviceIdAtHub: async () => 21,
  personalInstallationId: async () => 'inst',
  savedHubStore: () => storeFake(),
}))
vi.mock('../../personal-device/runtime.js', () => ({ registrationDeps: () => ({}) }))
vi.mock('../../personal-device/registration.js', () => ({ listOwnDevices: async () => ({ kind: 'failed', reason: 'x' }) }))

const { openSavedHub, SavedHubCallError } = await import('../saved-hub-wire.js')
const { sendSelfTestPush, liveSelfTestPushDeps } = await import('../send-test-push.js')

const written: Array<{ id: string; write: unknown }> = []
const state = { token: 'tok-old' as string | null, refresh: 'ref-old' as string | null }
function storeFake() {
  return {
    getServers: async () => [{ id: 'hub-2', label: 'Cabin', serverUrl: 'https://cabin.example.com' }],
    getToken: async () => state.token,
    getRefreshToken: async () => state.refresh,
    setSession: async (id: string, write: unknown) => {
      written.push({ id, write })
    },
  }
}
const unauthorized = { status: 'unauthorized', message: null }

beforeEach(() => {
  calls.length = 0
  written.length = 0
  script.answers = []
  state.token = 'tok-old'
  state.refresh = 'ref-old'
})

async function caller() {
  const lookup = await openSavedHub(storeFake(), 'hub-2')
  if (lookup.kind !== 'found') throw new Error('expected found')
  return lookup.caller
}

describe('openSavedHub', () => {
  it('(a) renews once on 401, retries with the new bearer, writes the session under the same server id (keep when no new refresh token)', async () => {
    script.answers = [unauthorized, { status: 'ok', data: { token: 'tok-new' } }, { status: 'ok', data: { status: 'sent' } }]
    const answer = await (await caller()).mutate('personalDeviceApp.sendSelfTestPush', { a: 1 }, 1000)
    expect(answer).toEqual({ status: 'sent' })
    expect(calls.map((c) => [c.procedure, c.bearer])).toEqual([
      ['personalDeviceApp.sendSelfTestPush', 'tok-old'],
      ['auth.refreshSession', undefined],
      ['personalDeviceApp.sendSelfTestPush', 'tok-new'],
    ])
    expect(calls[1]?.input).toEqual({ refreshToken: 'ref-old' })
    expect(written).toEqual([{ id: 'hub-2', write: { token: 'tok-new', refresh: { kind: 'keep' } } }])
  })

  it('(a) a rotated refresh token is replaced', async () => {
    script.answers = [unauthorized, { status: 'ok', data: { token: 'tok-new', refreshToken: 'ref-new' } }, { status: 'ok', data: {} }]
    await (await caller()).mutate('p', {}, 1000)
    expect(written).toEqual([{ id: 'hub-2', write: { token: 'tok-new', refresh: { kind: 'replace', token: 'ref-new' } } }])
  })

  it('(b) no refresh token: SavedHubCallError, no refresh call', async () => {
    state.refresh = null
    script.answers = [unauthorized]
    await expect((await caller()).mutate('p', {}, 1000)).rejects.toBeInstanceOf(SavedHubCallError)
    expect(calls.map((c) => c.procedure)).toEqual(['p'])
    expect(written).toEqual([])
  })

  it('(c) the refresh itself is refused: one renew, then the error, no loop', async () => {
    script.answers = [unauthorized, unauthorized]
    await expect((await caller()).mutate('p', {}, 1000)).rejects.toBeInstanceOf(SavedHubCallError)
    expect(calls.map((c) => c.procedure)).toEqual(['p', 'auth.refreshSession'])
    expect(written).toEqual([])
  })

  it('(c) a retry that is refused again does not renew twice', async () => {
    script.answers = [unauthorized, { status: 'ok', data: { token: 'tok-new' } }, unauthorized]
    await expect((await caller()).mutate('p', {}, 1000)).rejects.toBeInstanceOf(SavedHubCallError)
    expect(calls.filter((c) => c.procedure === 'auth.refreshSession')).toHaveLength(1)
  })

  it('(d) an invalid refresh answer: the error, nothing written', async () => {
    script.answers = [unauthorized, { status: 'ok', data: { nope: true } }]
    await expect((await caller()).mutate('p', {}, 1000)).rejects.toBeInstanceOf(SavedHubCallError)
    expect(written).toEqual([])
    expect(calls).toHaveLength(2)
  })

  it('(e) an unknown server and a saved server without a session make no wire call', async () => {
    expect((await openSavedHub(storeFake(), 'hub-nope')).kind).toBe('unknown-server')
    state.token = null
    expect((await openSavedHub(storeFake(), 'hub-2')).kind).toBe('no-session')
    expect(calls).toEqual([])
  })
})

describe('saved path group-not-found', () => {
  it('a hub refusal with the group-not-found domain code is the same typed reason as on the active path', async () => {
    script.answers = [{ status: 'forbidden', message: 'no', domainCode: 'personal-device.group-not-found' }]
    const outcome = await sendSelfTestPush({ kinds: [], cameraDeviceId: null, groupId: 'g' }, liveSelfTestPushDeps('hub-2'))
    expect(outcome).toEqual({ kind: 'error', key: 'v2.testPush.groupNotFound', reason: 'group-not-found' })
  })
})

describe('with the app’s one renewer', () => {
  it('a 401 is renewed by it, not by a refresh of its own that could rotate the token twice (planning#1317)', async () => {
    script.answers = [unauthorized, { status: 'ok', data: { ok: true } }]
    const renewWith = vi.fn(async () => ({ status: 'renewed' as const, token: 'tok-shared' }))
    const lookup = await openSavedHub(storeFake(), 'hub-2', undefined, renewWith)
    if (lookup.kind !== 'found') throw new Error('expected found')
    await lookup.caller.mutate('a.b', {}, 1_000)
    expect(renewWith).toHaveBeenCalledWith('hub-2', { serverUrl: 'https://cabin.example.com', currentToken: 'tok-old' })
    expect(calls.map((call) => [call.procedure, call.bearer])).toEqual([['a.b', 'tok-old'], ['a.b', 'tok-shared']])
    expect(written).toEqual([])
  })
})
