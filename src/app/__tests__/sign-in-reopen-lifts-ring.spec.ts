/** A certificate sign-in lets its hub ring at once; one that something overtook stores and lifts nothing (planning#1756). */
import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { AcceptSession } from '../../device-cert/device-sign-in.js'
import { ServerStore } from '../../connection/server-store.js'
import { asyncKvStore } from '../kv-async-storage.js'
import { secureKvStore } from '../kv-secure-storage.js'

const h = vi.hoisted(() => ({ allowed: [] as string[], ended: [] as string[] }))
vi.mock('../../notifications/registration/runtime.js', async (original) => ({
  ...(await original<typeof import('../../notifications/registration/runtime.js')>()),
  allowDoorbellCalls: async (hubKey: string) => void h.allowed.push(hubKey),
}))
vi.mock('../../auth/hub-logout.js', () => ({ logoutFromHub: async () => void h.ended.push('ended') }))
vi.mock('../../device-cert/device-sign-in.js', () => ({
  signInWithDeviceCertificate: async (_store: unknown, _server: unknown, accept: AcceptSession) =>
    (await accept({ token: 'h.e30.s', refreshToken: null, username: 'u', certNotAfter: 0 })) ? 'h.e30.s' : null,
}))

const { reopenWithCertificate } = await import('../certificate-reopen.js')
const store = new ServerStore(asyncKvStore, { secrets: secureKvStore })
const server = { id: 'a', label: 'a', serverUrl: 'https://hub.test' }

beforeEach(() => {
  h.allowed.length = 0
  h.ended.length = 0
})

describe('reopenWithCertificate', () => {
  it('lets the hub ring once the session is opened', async () => {
    expect(await reopenWithCertificate(store, server)).not.toBeNull()
    expect(h.allowed).toEqual(['a'])
  })

  it('an overtaken try ends the session it got, and lifts nothing', async () => {
    expect(await reopenWithCertificate(store, server, () => true)).toBeNull()
    expect(h.ended).toEqual(['ended'])
    expect(h.allowed).toEqual([])
  })
})
