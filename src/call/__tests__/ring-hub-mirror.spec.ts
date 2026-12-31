/**
 * @vitest-environment node
 *
 * Native says that a call failed only for the hub on screen with somebody signed in (planning#1756): it keeps a copy,
 * named as the ring of that platform names its hub, and only when that name tells the hub from the others.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { asyncKvStore } from '../../app/kv-async-storage.js'
import { ServerStore } from '../../connection/server-store.js'
import { removedHubDeps } from '../../notifications/registration/runtime.js'
import { setTestPlatform } from '../../testing/platform-control.js'
import { tellRingHubOnScreen } from '../ring-hub-mirror.js'

const { kit } = vi.hoisted(() => ({
  kit: {
    isRingAvailable: true,
    supportsKeySlots: true,
    setRingHubOnScreen: vi.fn<(isSignedIn: boolean, hubKey: string | null) => Promise<void>>(),
    currentKeyFingerprint: vi.fn<() => Promise<string | null>>(),
  },
}))
vi.mock('dominevo-push-kit', () => kit)
vi.mock('expo-constants', () => ({ default: { expoConfig: { ios: { bundleIdentifier: 'app.test' } } } }))
vi.mock('../../lib/logger.js', () => ({ log: { warn: vi.fn(), info: vi.fn(), error: vi.fn(), debug: vi.fn() } }))

const meta = { deviceId: '7', apnsToken: 'tok', keyFingerprint: 'fp' }
const save = async (id: string, over: { readonly keySlot?: 'legacy' } = {}): Promise<void> => {
  await new ServerStore(asyncKvStore).upsertServer({ id, label: id, serverUrl: `https://${id}.example` })
  await removedHubDeps().meta.save(id, { ...meta, ...over })
}
const told = (): readonly unknown[] => kit.setRingHubOnScreen.mock.calls

beforeEach(async () => {
  const store = new ServerStore(asyncKvStore)
  for (const server of await store.getServers()) {
    await removedHubDeps().meta.remove(server.id)
    await store.removeServer(server.id)
  }
  setTestPlatform('ios')
  kit.supportsKeySlots = true
  kit.setRingHubOnScreen.mockReset().mockResolvedValue(undefined)
  kit.currentKeyFingerprint.mockReset().mockResolvedValue(null)
})

describe('the native copy of the hub on screen', () => {
  it('on Android names the saved server, which is what its rings carry', async () => {
    setTestPlatform('android')
    // Android has no module of key slots: its registrations are kept by server id.
    kit.supportsKeySlots = false
    await save('home')
    await save('other')
    await tellRingHubOnScreen(true, 'home')
    expect(told()).toEqual([[true, 'home']])
  })

  it('on iPhone names the key slot of the hub, and nobody when signed out, in order', async () => {
    await save('home')
    void tellRingHubOnScreen(true, 'home')
    void tellRingHubOnScreen(false, 'home')
    await tellRingHubOnScreen(true, null)
    expect(told()).toEqual([[true, 'home'], [false, null], [false, null]])
  })

  it('names the one slot of an earlier build while only this hub can use it', async () => {
    await save('old', { keySlot: 'legacy' })
    await save('new')
    await tellRingHubOnScreen(true, 'old')
    expect(told()).toEqual([[true, null]])
  })

  it('names nobody when another hub may ring through that same slot: no notice for a hub that cannot be told', async () => {
    await save('old', { keySlot: 'legacy' })
    await save('older', { keySlot: 'legacy' })
    await tellRingHubOnScreen(true, 'old')
    expect(told()).toEqual([[false, null]])
  })
})
