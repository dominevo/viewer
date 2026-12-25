import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { BackgroundRenewal, BackgroundRenewer } from '../../auth/background-renewal.js'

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

const state = { token: 'tok-old' as string | null }
function storeFake() {
  return {
    getServers: async () => [{ id: 'hub-2', label: 'Cabin', serverUrl: 'https://cabin.example.com' }],
    getToken: async () => state.token,
  }
}
const unauthorized = { status: 'unauthorized', message: null }

beforeEach(() => {
  calls.length = 0
  renewWith.mockReset()
  script.answers = []
  state.token = 'tok-old'
})

const renewWith = vi.fn<BackgroundRenewer>()
const renewed = async (): Promise<BackgroundRenewal> => ({ status: 'renewed', token: 'tok-new' })

async function caller() {
  const lookup = await openSavedHub(storeFake(), 'hub-2', renewWith)
  if (lookup.kind !== 'found') throw new Error('expected found')
  return lookup.caller
}

describe('openSavedHub', () => {
  it('a 401 is renewed once by the app’s one renewer, and the call goes again with the new token', async () => {
    renewWith.mockImplementation(renewed)
    script.answers = [unauthorized, { status: 'ok', data: { status: 'sent' } }]
    expect(await (await caller()).mutate('personalDeviceApp.sendSelfTestPush', { a: 1 }, 1000)).toEqual({ status: 'sent' })
    expect(renewWith.mock.calls).toEqual([['hub-2', { serverUrl: 'https://cabin.example.com', currentToken: 'tok-old' }]])
    expect(calls.map((c) => [c.procedure, c.bearer])).toEqual([
      ['personalDeviceApp.sendSelfTestPush', 'tok-old'],
      ['personalDeviceApp.sendSelfTestPush', 'tok-new'],
    ])
  })

  it('not renewed: the error, and the call is not repeated', async () => {
    renewWith.mockImplementation(async () => ({ status: 'refused' }))
    script.answers = [unauthorized]
    await expect((await caller()).mutate('p', {}, 1000)).rejects.toBeInstanceOf(SavedHubCallError)
    expect(calls).toHaveLength(1)
  })

  it('a retry that is refused again does not renew twice', async () => {
    renewWith.mockImplementation(renewed)
    script.answers = [unauthorized, unauthorized]
    await expect((await caller()).mutate('p', {}, 1000)).rejects.toBeInstanceOf(SavedHubCallError)
    expect(renewWith).toHaveBeenCalledTimes(1)
  })

  it('an unknown server and a saved server without a session make no wire call', async () => {
    expect((await openSavedHub(storeFake(), 'hub-nope', renewWith)).kind).toBe('unknown-server')
    state.token = null
    expect((await openSavedHub(storeFake(), 'hub-2', renewWith)).kind).toBe('no-session')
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
