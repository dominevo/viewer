/**
 * @vitest-environment jsdom
 *
 * The credential the native widgets read with and the last answers they keep (planning#1667: the system summaries, an
 * administrator's among them) go when somebody else signs in to the hub, also over a live session, where nothing signs the
 * first person out. Run through the real `ServerProvider`; the same person, and one who only signs out, keep them.
 */
import { act, cleanup } from '@testing-library/react'
import AsyncStorage from '@react-native-async-storage/async-storage'
import React, { useEffect } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { mountScreen } from '../../testing/mount.js'
import { removedHubDeps } from '../../notifications/registration/runtime.js'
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

/** The app starts again on what is stored. */
async function restart(): Promise<void> {
  cleanup()
  purge.mockClear()
  seen.server = null
  mountScreen(React.createElement(Probe))
  await vi.waitFor(() => expect(seen.server?.loading).toBe(false))
}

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

  it('stay when the person only signs out', async () => {
    await act(async () => {
      await seen.server?.signOut()
    })
    expect(purge).not.toHaveBeenCalled()
  })

  it('the stored registration no longer holds the next request for a credential back', async () => {
    const { meta } = removedHubDeps()
    const held = { deviceId: '7', apnsToken: 'tok', keyFingerprint: 'fp' }
    await meta.save(HUB.id, { ...held, credentialAskedAt: 1234 })
    await meta.save('http://other.test', { ...held, credentialAskedAt: 1234 })
    await signIn(tokenOf('user-b', 1))
    expect((await meta.load(HUB.id))?.credentialAskedAt).toBeUndefined()
    expect(await meta.load(HUB.id)).toMatchObject(held)
    expect((await meta.load('http://other.test'))?.credentialAskedAt).toBe(1234)
  })

  it('hold nobody up when they cannot be deleted', async () => {
    purge.mockRejectedValue(new Error('no container'))
    await signIn(tokenOf('user-b', 1))
    expect(seen.server?.token).toBe(tokenOf('user-b', 1))
  })

  it('that could not be deleted are deleted at the next start, once, and nothing of the new person goes with them', async () => {
    purge.mockRejectedValue(new Error('keychain refused'))
    await signIn(tokenOf('user-b', 1))
    await restart()
    expect(purge).toHaveBeenCalledTimes(1)
    purge.mockReset().mockResolvedValue(undefined)
    await restart()
    expect(purge.mock.calls).toEqual([[HUB.id]])
    expect(seen.server?.accountUnsettled).toBe(false)
    purge.mockClear()
    await restart()
    expect(purge).not.toHaveBeenCalled()
  })

  it('that could not be deleted are deleted when the new person signs in again', async () => {
    purge.mockRejectedValue(new Error('keychain refused'))
    await signIn(tokenOf('user-b', 1))
    purge.mockReset().mockResolvedValue(undefined)
    await signIn(tokenOf('user-b', 2))
    expect(purge.mock.calls).toEqual([[HUB.id]])
  })
})
