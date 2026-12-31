/**
 * @vitest-environment node
 *
 * Native says that a call failed only for the hub on screen with somebody signed in (planning#1756): it keeps a copy.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { tellRingHubOnScreen } from '../ring-hub-mirror.js'

const { kit, slotOf } = vi.hoisted(() => ({
  kit: { isRingAvailable: true, setRingHubOnScreen: vi.fn<(isSignedIn: boolean, hubKey: string | null) => Promise<void>>() },
  slotOf: vi.fn<(serverId: string) => Promise<string | null>>(),
}))
vi.mock('dominevo-push-kit', () => kit)
vi.mock('../../notifications/registration/runtime.js', () => ({ registeredSlotHubKey: slotOf }))

beforeEach(() => {
  kit.setRingHubOnScreen.mockReset().mockResolvedValue(undefined)
  slotOf.mockReset().mockImplementation((serverId) => Promise.resolve(serverId === 'old' ? null : serverId))
})

describe('the native copy of the hub on screen', () => {
  it('names the slot of the hub, and nobody when signed out, in order', async () => {
    tellRingHubOnScreen(true, 'home')
    tellRingHubOnScreen(true, 'old')
    tellRingHubOnScreen(false, 'home')
    await tellRingHubOnScreen(true, null)
    expect(kit.setRingHubOnScreen.mock.calls).toEqual([[true, 'home'], [true, null], [false, null], [false, null]])
  })
})
