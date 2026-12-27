/**
 * @vitest-environment jsdom
 *
 * The last answers the native widgets keep (planning#1667: the system summaries, an administrator's among them) go when
 * somebody else signs in to the hub, also over a live session, where nothing signs the first person out. Run through the
 * real `ServerProvider`; the same person keeps them.
 */
import { act, cleanup } from '@testing-library/react'
import AsyncStorage from '@react-native-async-storage/async-storage'
import React, { useEffect } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { mountScreen } from '../../testing/mount.js'
import { useServer, type ServerContextValue } from '../ServerProvider.js'

const purge = vi.hoisted(() => vi.fn<(hubKey: string | null) => Promise<void>>())
vi.mock('dominevo-push-kit', () => ({ isPushKitAvailable: true, supportsKeySlots: true, purgeWidgetAnswers: purge }))
vi.mock('../../connection/ConnectionProvider.js', async () => (await import('../../testing/connection-stub.js')).connectionStubModule())

const HUB = { id: 'http://hub.test:8080', label: 'hub', serverUrl: 'http://hub.test:8080' }
const seen: { server: ServerContextValue | null } = { server: null }

function Probe(): null {
  const server = useServer()
  useEffect(() => {
    seen.server = server
  })
  return null
}

function tokenOf(userId: string, session: number): string {
  const claims = { userId, session, exp: Math.floor(Date.now() / 1000) + 7200 }
  return `h.${Buffer.from(JSON.stringify(claims)).toString('base64')}.s`
}

const signIn = (token: string): Promise<void> =>
  act(async () => {
    await seen.server?.save(HUB, { token, refreshToken: `refresh-${token}` })
  })

beforeEach(async () => {
  await AsyncStorage.clear()
  vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 404 })))
  purge.mockReset().mockResolvedValue(undefined)
  mountScreen(React.createElement(Probe))
  await vi.waitFor(() => expect(seen.server?.loading).toBe(false))
  await signIn(tokenOf('user-a', 1))
  purge.mockClear()
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  seen.server = null
})

describe('the native answers of the widgets', () => {
  it('go when another person signs in over a live session', async () => {
    await signIn(tokenOf('user-b', 1))
    expect(purge.mock.calls).toEqual([[HUB.id]])
  })

  it('stay when the same person signs in again', async () => {
    await signIn(tokenOf('user-a', 2))
    expect(purge).not.toHaveBeenCalled()
  })

  it('hold nobody up when they cannot be deleted', async () => {
    purge.mockRejectedValue(new Error('no container'))
    await signIn(tokenOf('user-b', 1))
    expect(seen.server?.token).toBe(tokenOf('user-b', 1))
  })
})
