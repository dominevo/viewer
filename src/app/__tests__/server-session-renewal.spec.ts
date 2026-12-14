/**
 * @vitest-environment jsdom
 *
 * The saved session of a server that is NOT the active one (planning#1118), through the real `ServerProvider` and the
 * real freshen/renewal path: an expired token with a refresh token is renewed; a refused renewal reads as signed out;
 * a 401 mid-call renews once and retries that call once.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup } from '@testing-library/react'
import React, { useEffect } from 'react'

import { mountScreen } from '../../testing/mount.js'
import { useServer, type ServerContextValue } from '../ServerProvider.js'
import { signInWrite, ServerStore } from '../../connection/server-store.js'
import { createWireClient } from '../../connection/wire-client.js'
import { asyncKvStore } from '../kv-async-storage.js'
import { secureKvStore } from '../kv-secure-storage.js'

vi.mock('../../connection/ConnectionProvider.js', async () =>
  (await import('../../testing/connection-stub.js')).connectionStubModule(),
)

const A = { id: 'http://hub-a.test:8080', label: 'hub-a', serverUrl: 'http://hub-a.test:8080' }
const B = { id: 'http://hub-b.test:8080', label: 'hub-b', serverUrl: 'http://hub-b.test:8080' }
const jwt = (expSec: number): string => `h.${Buffer.from(JSON.stringify({ exp: expSec })).toString('base64')}.s`
const NOW = Math.floor(Date.now() / 1000)
const LIVE_A = jwt(NOW + 7200)
const EXPIRED_B = jwt(NOW - 3600)
const RENEWED_B = jwt(NOW + 9000)

const store = new ServerStore(asyncKvStore, { secrets: secureKvStore })
const seen: { server: ServerContextValue | null } = { server: null }
function Probe(): null {
  const server = useServer()
  useEffect(() => {
    seen.server = server
  })
  return null
}

interface Call {
  readonly procedure: string
  readonly authorization: string | undefined
}
let calls: Call[] = []
let refreshAnswer: { status: number; json?: unknown } = { status: 200 }
/** Tokens the hub of B accepts. */
let accepted: string[] = []

function stubWire(): void {
  calls = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      if (url.endsWith('/api/release-identity')) return new Response(JSON.stringify({ productVersion: null, serverVersion: null }), { status: 200 })
      if (url.endsWith('/auth.getServerName')) return new Response('{}', { status: 404 })
      const headers = (init?.headers ?? {}) as Record<string, string>
      const procedure = url.slice(url.lastIndexOf('/') + 1).split('?')[0] ?? ''
      calls.push({ procedure, authorization: headers.authorization })
      if (procedure.includes('refreshSession')) {
        const { status, json } = refreshAnswer
        return status < 300
          ? new Response(JSON.stringify({ result: { data: { json } } }), { status })
          : new Response(JSON.stringify({ error: { json: { message: 'refused' } } }), { status })
      }
      const token = (headers.authorization ?? '').replace('Bearer ', '')
      return accepted.includes(token)
        ? new Response(JSON.stringify({ result: { data: { json: { id: 'ub' } } } }), { status: 200 })
        : new Response('{}', { status: 401 })
    }),
  )
}

async function mountLoaded(): Promise<ServerContextValue> {
  mountScreen(React.createElement(Probe))
  await vi.waitFor(() => expect(seen.server?.loading).toBe(false))
  return seen.server as ServerContextValue
}

async function seed(bToken: string, bRefresh: string | null): Promise<void> {
  await store.upsertServer(A)
  await store.setSession(A.id, signInWrite({ token: LIVE_A, refreshToken: null }))
  await store.upsertServer(B)
  await store.setSession(B.id, signInWrite({ token: bToken, refreshToken: bRefresh }))
  await store.setActive(A.id)
}

beforeEach(async () => {
  await store.removeServer(A.id)
  await store.removeServer(B.id)
  refreshAnswer = { status: 200, json: { token: RENEWED_B, refreshToken: 'csr_2' } }
  accepted = [RENEWED_B]
  stubWire()
})
afterEach(() => {
  cleanup()
  seen.server = null
  vi.unstubAllGlobals()
})

describe('serverSession of a saved, non-active server', () => {
  it('an expired token with a refresh token is renewed, and the rotated token is stored', async () => {
    await seed(EXPIRED_B, 'csr_1')
    const server = await mountLoaded()
    const session = await server.serverSession(B.id)
    expect(session?.token).toBe(RENEWED_B)
    expect(await store.getToken(B.id)).toBe(RENEWED_B)
  })

  it('a refused renewal is no session (signed out)', async () => {
    await seed(EXPIRED_B, 'csr_1')
    refreshAnswer = { status: 401 }
    const server = await mountLoaded()
    expect(await server.serverSession(B.id)).toBeNull()
  })

  it('an expired token with no refresh token is no session', async () => {
    await seed(EXPIRED_B, null)
    const server = await mountLoaded()
    expect(await server.serverSession(B.id)).toBeNull()
    expect(calls.some((c) => c.procedure.includes('refreshSession'))).toBe(false)
  })
})

describe('a 401 mid-call through the wire client', () => {
  const LIVE_B = jwt(NOW + 7300)

  async function client(): Promise<ReturnType<typeof createWireClient<{ auth: { me: { query: () => Promise<unknown> } } }>>> {
    const server = await mountLoaded()
    return createWireClient({ session: (opts) => server.serverSession(B.id, opts) })
  }

  it('renews once and retries that call once with the new token', async () => {
    await seed(LIVE_B, 'csr_1') // looks usable, but the hub refuses it
    const wire = await client()
    expect(await wire.auth.me.query()).toEqual({ id: 'ub' })
    const me = calls.filter((c) => c.procedure === 'auth.me')
    expect(me.map((c) => c.authorization)).toEqual([`Bearer ${LIVE_B}`, `Bearer ${RENEWED_B}`])
    expect(calls.filter((c) => c.procedure.includes('refreshSession'))).toHaveLength(1)
  })

  it('surfaces UNAUTHORIZED when the renewal is refused, without a retry loop', async () => {
    await seed(LIVE_B, 'csr_1')
    refreshAnswer = { status: 401 }
    const wire = await client()
    await expect(wire.auth.me.query()).rejects.toMatchObject({ data: { code: 'UNAUTHORIZED' } })
    expect(calls.filter((c) => c.procedure === 'auth.me')).toHaveLength(1)
  })
})
