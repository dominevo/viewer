/**
 * @vitest-environment jsdom
 *
 * The files of the apps follow the person (planning#1665), through the real `ServerProvider`, the real adapter and the
 * in-memory file system.
 */
import { act, cleanup } from '@testing-library/react'
import AsyncStorage from '@react-native-async-storage/async-storage'
import * as FileSystem from 'expo-file-system/legacy'
import React, { useEffect } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { ServerStore, signInWrite } from '../../connection/server-store.js'
import { expoKitFilesFs, kitFilesDisk } from '../../plugins/kit-files-disk.js'
import { createKitFiles } from '../../plugins/kit-files-model.js'
import { mountScreen } from '../../testing/mount.js'
import { resetTestFileSystem } from '../../testing/native-stubs/file-system.js'
import { asyncKvStore } from '../kv-async-storage.js'
import { secureKvStore } from '../kv-secure-storage.js'
import { KIT_FILES_WAIT_MS, forgetHubFiles, keepFilesOfPerson, retryHubFiles } from '../person-files.js'
import { useServer, type ServerContextValue } from '../ServerProvider.js'

vi.mock('../../lib/reload-page.js', () => ({ reloadPage: vi.fn() }))
vi.mock('../../connection/ConnectionProvider.js', async () =>
  (await import('../../testing/connection-stub.js')).connectionStubModule(),
)

const HUB = { id: 'http://hub.test:8080', label: 'hub', serverUrl: 'http://hub.test:8080' }
const store = new ServerStore(asyncKvStore, { secrets: secureKvStore })

function tokenOf(userId: string | null, session: number): string {
  const claims = { ...(userId === null ? {} : { userId }), session, exp: Math.floor(Date.now() / 1000) + 7200 }
  return `h.${Buffer.from(JSON.stringify(claims)).toString('base64')}.s`
}

const seen: { server: ServerContextValue | null } = { server: null }
function live(): ServerContextValue {
  if (seen.server === null) throw new Error('not mounted')
  return seen.server
}
function Probe(): null {
  const server = useServer()
  useEffect(() => {
    seen.server = server
  })
  return null
}

const filesOf = (userId: string, serverId = HUB.id): ReturnType<typeof createKitFiles> => createKitFiles(kitFilesDisk(), { serverId, userId }, 'chat')
/** On the disk itself: the store refuses to say it for somebody who is not signed in. */
async function onDisk(userId: string): Promise<boolean> {
  return (await FileSystem.getInfoAsync(`file:///test/kit-files/http$3a$2f$2fhub$2etest$3a8080/${userId}`)).exists
}

async function launch(): Promise<void> {
  cleanup()
  seen.server = null
  mountScreen(React.createElement(Probe))
  await vi.waitFor(() => expect(seen.server?.loading).toBe(false))
}
const signIn = (token: string): Promise<void> => act(() => live().save(HUB, { token, refreshToken: 'r' }))

async function signedInAsAnn(): Promise<void> {
  await store.upsertServer(HUB)
  await store.setSession(HUB.id, signInWrite({ token: tokenOf('ann', 1), refreshToken: 'r' }))
  await store.setActive(HUB.id)
  await launch()
  expect(await filesOf('ann').write('a', 'x')).toMatchObject({ ok: true })
  expect(await onDisk('ann')).toBe(true)
}

beforeEach(async () => {
  await AsyncStorage.clear()
  resetTestFileSystem()
  vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 404 })))
})
afterEach(async () => {
  cleanup()
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  await store.removeServer(HUB.id)
})

describe('the files of the apps', () => {
  it('stay through a sign-out and the same person signing in again', async () => {
    await signedInAsAnn()
    await act(async () => void (await live().signOut()))
    expect(await onDisk('ann')).toBe(true)
    await signIn(tokenOf('ann', 2))
    expect(await filesOf('ann').read('a')).toMatchObject({ ok: true, text: 'x' })
  })

  it.each([true, false])('go when another person signs in (after a sign-out: %s)', async (signedOut) => {
    await signedInAsAnn()
    if (signedOut) await act(async () => void (await live().signOut()))
    await signIn(tokenOf('bob', 1))
    expect(await onDisk('ann')).toBe(false)
    expect(await filesOf('ann').write('late', 'x')).toMatchObject({ ok: false, why: 'no-scope' })
    expect(await filesOf('bob').write('b', 'x')).toMatchObject({ ok: true })
  })

  it('go with a removed hub', async () => {
    await signedInAsAnn()
    await act(() => live().removeServer(HUB.id))
    expect(await FileSystem.readDirectoryAsync('file:///test/kit-files/')).toEqual([])
    expect((await AsyncStorage.getAllKeys()).filter((key) => key.includes('kit-files-left'))).toEqual([])
  })

  it('that could not go do not hold the sign-in, and go at the next start', async () => {
    await signedInAsAnn()
    const refuse = vi.spyOn(expoKitFilesFs, 'remove').mockRejectedValue(new Error('disk'))
    const bob = tokenOf('bob', 1)
    await signIn(bob)
    expect(live().token).toBe(bob)
    expect(await onDisk('ann')).toBe(true)
    expect(await filesOf('bob').write('b', 'x')).toMatchObject({ ok: true })
    refuse.mockRestore()
    await launch()
    expect(await onDisk('ann')).toBe(false)
    expect(await filesOf('bob').read('b')).toMatchObject({ ok: true })
  })

  it('of a removed hub that could not go are tried again at the next start', async () => {
    await signedInAsAnn()
    const refuse = vi.spyOn(expoKitFilesFs, 'remove').mockRejectedValue(new Error('disk'))
    await act(() => live().removeServer(HUB.id))
    expect(await onDisk('ann')).toBe(true)
    refuse.mockRestore()
    await launch()
    await vi.waitFor(async () => expect(await onDisk('ann')).toBe(false))
  })

  it('of a removed hub are left to whoever signed in there since', async () => {
    await signedInAsAnn()
    const refuse = vi.spyOn(expoKitFilesFs, 'remove').mockRejectedValue(new Error('disk'))
    await forgetHubFiles(HUB.id)
    refuse.mockRestore()
    await retryHubFiles([HUB.id])
    expect(await onDisk('ann')).toBe(true)
    await keepFilesOfPerson(HUB.id, tokenOf('ann', 3))
    await retryHubFiles([])
    expect(await onDisk('ann')).toBe(true)
  })

  it('stay when the session names nobody', async () => {
    await signedInAsAnn()
    await keepFilesOfPerson(HUB.id, tokenOf(null, 1))
    expect(await onDisk('ann')).toBe(true)
  })

  it('a disk that never answers holds a sign-in no longer than the wait', async () => {
    await signedInAsAnn()
    vi.spyOn(expoKitFilesFs, 'list').mockReturnValue(new Promise(() => undefined))
    vi.useFakeTimers()
    const done = vi.fn()
    // A hub of its own: the turn this one never gives back is not handed to another spec.
    void keepFilesOfPerson('hub-stuck', tokenOf('bob', 1)).then(done)
    await vi.advanceTimersByTimeAsync(KIT_FILES_WAIT_MS - 1)
    expect(done).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(done).toHaveBeenCalled()
  })
})
