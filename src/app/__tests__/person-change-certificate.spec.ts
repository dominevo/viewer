/**
 * @vitest-environment jsdom
 *
 * A device certificate signs in again by itself when the session ends. It is
 * its owner's, who need not be whoever was signed in (planning#1558): answers
 * are kept only when both tokens name the same user. The shell layout's key,
 * which the harness can only mirror, is read from its source.
 */
import { readFileSync } from 'node:fs'
import { act, cleanup } from '@testing-library/react'
import { useQueryClient, type QueryClient } from '@tanstack/react-query'
import AsyncStorage from '@react-native-async-storage/async-storage'
import React, { useEffect } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { ServerStore, signInWrite } from '../../connection/server-store.js'
import { cameraListCacheKey } from '../../data/camera-list-cache.js'
import { mountScreen } from '../../testing/mount.js'
import { asyncKvStore } from '../kv-async-storage.js'
import { secureKvStore } from '../kv-secure-storage.js'
import { useServer, type ServerContextValue } from '../ServerProvider.js'

const certificate = vi.hoisted(() => ({ reopens: null as string | null }))
vi.mock('../../device-cert/device-sign-in.js', async (original) => ({
  ...(await original<Record<string, unknown>>()),
  signInWithDeviceCertificate: () => Promise.resolve(certificate.reopens),
}))
vi.mock('../../connection/ConnectionProvider.js', async () =>
  (await import('../../testing/connection-stub.js')).connectionStubModule(),
)

const HUB = { id: 'http://hub.test:8080', label: 'hub', serverUrl: 'http://hub.test:8080' }
const KEY = ['v2', 'media', 'position'] as const
const store = new ServerStore(asyncKvStore, { secrets: secureKvStore })

function tokenOf(userId: string, session: number, expiresInS = 7200): string {
  const claims = { userId, session, exp: Math.floor(Date.now() / 1000) + expiresInS }
  return `h.${Buffer.from(JSON.stringify(claims)).toString('base64')}.s`
}

const seen: { server: ServerContextValue | null; client: QueryClient | null } = { server: null, client: null }

function Probe(): null {
  const server = useServer()
  const client = useQueryClient()
  useEffect(() => {
    seen.server = server
    seen.client = client
  })
  return null
}

const cachedCameras = (): Promise<string | null> => AsyncStorage.getItem(cameraListCacheKey(HUB.serverUrl))

async function boot(token: string, refreshToken: string | null): Promise<void> {
  await store.upsertServer(HUB)
  await store.setSession(HUB.id, signInWrite({ token, refreshToken }))
  await store.setActive(HUB.id)
  await AsyncStorage.setItem(cameraListCacheKey(HUB.serverUrl), '{"cameras":[]}')
  mountScreen(React.createElement(Probe))
  await vi.waitFor(() => expect(seen.server?.loading).toBe(false))
}

async function endedAndReopenedAs(token: string): Promise<void> {
  await boot(tokenOf('user-a', 1), 'refresh-a')
  // Kept for ever: the harness collects an unobserved answer at once.
  seen.client?.setQueryDefaults(KEY, { gcTime: Infinity })
  seen.client?.setQueryData(KEY, 'position of A')
  certificate.reopens = token
  await act(async () => {
    await seen.server?.renewSession('scheduled')
  })
  await vi.waitFor(() => expect(seen.server?.token).toBe(token))
}

beforeEach(async () => {
  await AsyncStorage.clear()
  await store.removeServer(HUB.id)
  certificate.reopens = null
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: unknown) => {
      const url = String(input)
      // Only an address that identifies itself as the hub may end a session.
      if (url.endsWith('/api/release-identity')) {
        return new Response(JSON.stringify({ productVersion: null, serverVersion: null }), { status: 200 })
      }
      if (url.includes('auth.getServerName')) return new Response('{}', { status: 404 })
      const refused = { error: { json: { message: 'UNAUTHORIZED', data: { code: 'UNAUTHORIZED', httpStatus: 401 } } } }
      return new Response(JSON.stringify(refused), { status: 401, headers: { 'content-type': 'application/json' } })
    }),
  )
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  seen.server = null
  seen.client = null
})

describe('the certificate reopens an ended session', () => {
  it('for the same user: every answer stays', async () => {
    await endedAndReopenedAs(tokenOf('user-a', 2))
    expect(seen.client?.getQueryData(KEY)).toBe('position of A')
    expect(await cachedCameras()).not.toBeNull()
  })

  it('for another user: nothing of the previous one stays', async () => {
    await endedAndReopenedAs(tokenOf('user-b', 2))
    expect(seen.client?.getQueryData(KEY)).toBeUndefined()
    expect(await cachedCameras()).toBeNull()
  })
})

describe('a stored session that ended before the launch', () => {
  it('leaves nothing to another user signed in by the certificate', async () => {
    certificate.reopens = tokenOf('user-b', 1)
    await boot(tokenOf('user-a', 1, -60), null)
    expect(seen.server?.token).toBe(certificate.reopens)
    expect(await cachedCameras()).toBeNull()
  })

  it('leaves it to the same user signed in by the certificate', async () => {
    certificate.reopens = tokenOf('user-a', 2)
    await boot(tokenOf('user-a', 1, -60), null)
    expect(seen.server?.token).toBe(certificate.reopens)
    expect(await cachedCameras()).not.toBeNull()
  })
})

describe('the shell layout', () => {
  it('keys the connected subtree by person: a mounted query keeps the client it started with', () => {
    const layout = readFileSync('app/(app)/_layout.tsx', 'utf8')
    expect(layout).toMatch(/<ConnectionProvider\s+key=\{`\$\{server\.id\}:\$\{String\(personEpoch\)\}`\}/)
  })
})
