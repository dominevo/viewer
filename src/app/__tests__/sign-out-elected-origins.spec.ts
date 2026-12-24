/**
 * @vitest-environment jsdom
 *
 * Signing out forgets the addresses elected for the sign-in AT THE POINT THE
 * TOKEN IS GONE (planning#1534), through the real `ServerProvider`. The hub is
 * told first and that call is awaited: a screen still mounted in between can
 * run a new election, so a clear made before the wait is undone by it.
 */
import { act, cleanup } from '@testing-library/react'
import React from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { mountScreen } from '../../testing/mount.js'
import { useServer } from '../ServerProvider.js'
import { signInWrite, ServerStore } from '../../connection/server-store.js'
import { clearElectedOrigins, mayCarryHubCredential, recordElectedOrigin } from '../../connection/trusted-origins.js'
import { asyncKvStore } from '../kv-async-storage.js'
import { secureKvStore } from '../kv-secure-storage.js'

vi.mock('../../connection/ConnectionProvider.js', async () =>
  (await import('../../testing/connection-stub.js')).connectionStubModule(),
)

const HUB = { id: 'http://hub.test:8080', label: 'hub', serverUrl: 'http://hub.test:8080' }
const ELECTED = 'http://media.test:9090'
const LIVE = `h.${Buffer.from(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 7200 })).toString('base64')}.s`
const store = new ServerStore(asyncKvStore, { secrets: secureKvStore })

let signOut: () => Promise<unknown> = async () => undefined
let hasToken = false
/** Runs while the hub is being told the session ended: what a mounted screen may do in that wait. */
let duringLogout: () => void = () => undefined

function Probe(): null {
  const { token, loading, signOut: out } = useServer()
  signOut = out
  hasToken = !loading && token !== null
  return null
}

beforeEach(async () => {
  clearElectedOrigins()
  duringLogout = () => undefined
  await store.removeServer(HUB.id)
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      if (url.endsWith('/api/release-identity')) return new Response(JSON.stringify({ productVersion: null, serverVersion: null }), { status: 200 })
      if (url.endsWith('/auth.getServerName')) return new Response('{}', { status: 404 })
      duringLogout()
      return new Response(JSON.stringify({ result: { data: { json: { success: true, revoked: 1 } } } }), { status: 200 })
    }),
  )
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  clearElectedOrigins()
})

async function mountConnected(): Promise<void> {
  await store.upsertServer(HUB)
  await store.setSession(HUB.id, signInWrite({ token: LIVE, refreshToken: 'csr_1' }))
  await store.setActive(HUB.id)
  mountScreen(React.createElement(Probe))
  await vi.waitFor(() => expect(hasToken).toBe(true))
}

describe('sign-out and the elected addresses', () => {
  it('an address elected before the sign-out no longer carries the sign-in', async () => {
    await mountConnected()
    recordElectedOrigin(HUB.serverUrl, ELECTED)
    await act(async () => {
      await signOut()
    })
    expect(hasToken).toBe(false)
    expect(mayCarryHubCredential(HUB.serverUrl, `${ELECTED}/a.mp4`)).toBe(false)
  })

  it('nor does one elected while the hub was being told', async () => {
    await mountConnected()
    let elected = false
    duringLogout = () => {
      elected = recordElectedOrigin(HUB.serverUrl, ELECTED)
    }
    await act(async () => {
      await signOut()
    })
    expect(elected).toBe(true)
    expect(mayCarryHubCredential(HUB.serverUrl, `${ELECTED}/a.mp4`)).toBe(false)
  })
})
