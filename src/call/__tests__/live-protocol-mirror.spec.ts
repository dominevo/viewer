/**
 * @vitest-environment node
 *
 * Native reads the live protocol at a ring, in an app that may be closed (planning#1756): it keeps a copy.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { useDeviceSettingsStore } from '../../store/device-settings-store.js'
import { followLiveProtocol } from '../live-protocol-mirror.js'

const { setRingLiveProtocol } = vi.hoisted(() => ({ setRingLiveProtocol: vi.fn<(word: string) => Promise<boolean>>() }))
vi.mock('dominevo-push-kit', () => ({ setRingLiveProtocol }))

const set = (hydrated: boolean, liveProtocol: 'hub' | 'webrtc'): void =>
  useDeviceSettingsStore.setState((s) => ({ hydrated, settings: { ...s.settings, liveProtocol } }))
const settled = (): Promise<unknown> => new Promise((resolve) => setTimeout(resolve, 0))
const sent = (): unknown[] => setRingLiveProtocol.mock.calls.map(([word]) => word)

let stop: () => void = () => undefined
beforeEach(() => setRingLiveProtocol.mockReset().mockResolvedValue(true))
afterEach(() => stop())

describe('the native copy of the live protocol', () => {
  it('is the setting, at start and on each change, and only on a change', async () => {
    set(true, 'hub')
    stop = followLiveProtocol()
    await settled()
    set(true, 'webrtc')
    await settled()
    set(true, 'webrtc')
    await settled()
    expect(sent()).toEqual(['hub', 'webrtc'])
  })

  it('is not replaced by the default before the settings are read', async () => {
    useDeviceSettingsStore.setState({ hydrate: async () => undefined })
    set(false, 'webrtc')
    stop = followLiveProtocol()
    await settled()
    expect(sent()).toEqual([])
    set(true, 'hub')
    await settled()
    expect(sent()).toEqual(['hub'])
  })
})
