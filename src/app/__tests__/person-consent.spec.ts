/**
 * @vitest-environment jsdom
 *
 * The assistant's consent follows the person (planning#1665), through the real `ServerProvider` and the real store.
 */
import { act, cleanup } from '@testing-library/react'
import AsyncStorage from '@react-native-async-storage/async-storage'
import React, { useEffect } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { ServerStore, signInWrite } from '../../connection/server-store.js'
import { ASSISTANT_CONSENT_KEY_PREFIX } from '../../store/assistant-consent-store.js'
import { assistantPerson } from '../../store/assistant-settings.js'
import { mountScreen } from '../../testing/mount.js'
import { asyncKvStore } from '../kv-async-storage.js'
import { secureKvStore } from '../kv-secure-storage.js'
import { assistantConsentStore, keepConsentOfPerson, retryHubConsent } from '../person-consent.js'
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


const OTHER_HUB = 'http://hub.test:80801'
const personOf = (userId: string, serverId = HUB.id): string => assistantPerson({ serverId, userId })
const agreed = (userId: string, serverId = HUB.id): Promise<void> => assistantConsentStore.write(personOf(userId, serverId), { version: 2, granted: ['hub-cloud'] })
async function kept(): Promise<readonly string[]> {
  const keys = await AsyncStorage.getAllKeys()
  return keys.filter((key) => key.startsWith(ASSISTANT_CONSENT_KEY_PREFIX)).map((key) => key.slice(ASSISTANT_CONSENT_KEY_PREFIX.length)).sort()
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
  await agreed('ann')
  await launch()
}

beforeEach(async () => {
  await AsyncStorage.clear()
  vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 404 })))
})
afterEach(async () => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  await store.removeServer(HUB.id)
})

describe('the consent of the assistant', () => {
  it('stays through a sign-out and the same person signing in again', async () => {
    await signedInAsAnn()
    await act(async () => void (await live().signOut()))
    expect(await kept()).toEqual([personOf('ann')])
    await signIn(tokenOf('ann', 2))
    expect(await kept()).toEqual([personOf('ann')])
  })

  it('goes when another person signs in on that hub; his own and those on other hubs stay', async () => {
    await signedInAsAnn()
    await agreed('bob')
    await agreed('ann', OTHER_HUB)
    await act(async () => void (await live().signOut()))
    await signIn(tokenOf('bob', 1))
    expect(await kept()).toEqual([personOf('bob'), personOf('ann', OTHER_HUB)].sort())
  })

  it('goes for everybody when the hub is removed', async () => {
    await signedInAsAnn()
    await agreed('bob')
    await agreed('ann', OTHER_HUB)
    await act(() => live().removeServer(HUB.id))
    expect(await kept()).toEqual([personOf('ann', OTHER_HUB)])
  })

  it('left behind on a hub that is not saved any more goes at the next start, and never that of a saved one', async () => {
    await agreed('ann', 'http://gone.test')
    await signedInAsAnn()
    await vi.waitFor(async () => expect(await kept()).toEqual([personOf('ann')]))
  })

  it('is left alone by a session that names nobody, and by a list of hubs that may not have been read', async () => {
    await agreed('ann')
    await keepConsentOfPerson(HUB.id, tokenOf(null, 1))
    await retryHubConsent([])
    expect(await kept()).toEqual([personOf('ann')])
  })

  it('a storage that fails holds nobody', async () => {
    await agreed('ann')
    vi.spyOn(AsyncStorage, 'removeItem').mockRejectedValue(new Error('disk'))
    await expect(keepConsentOfPerson(HUB.id, tokenOf('bob', 1))).resolves.toBeUndefined()
  })
})
