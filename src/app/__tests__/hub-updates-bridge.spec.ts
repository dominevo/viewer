/**
 * @vitest-environment jsdom
 *
 * The bridge applies the hub override and checks once per target, and only
 * after the device settings (which hold the track) have been read.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, render } from '@testing-library/react'
import React from 'react'

import { useDeviceSettingsStore, DEVICE_SETTINGS_DEFAULTS } from '../../store/device-settings-store.js'
import { resolveUpdateTrack } from '../update-track.js'
import type { HubUpdatesPlan } from '../hub-updates.js'
import { HubUpdatesBridge } from '../HubUpdatesBridge.js'

const applied: HubUpdatesPlan[] = []
const check = vi.fn()

vi.mock('../ServerProvider.js', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useServer: () => ({ server: { serverUrl: 'https://hub.test' }, loading: false }),
}))
vi.mock('../hub-updates-native.js', () => ({
  applyHubUpdatesPlan: (plan: HubUpdatesPlan) => {
    applied.push(plan)
    return 'applied'
  },
}))
vi.mock('../../activity/app-update-activity.js', () => ({ runUpdateCheck: (...a: unknown[]) => check(...a) }))
vi.mock('../update-track-native.js', async () => {
  const { useDeviceSettingsStore: store } = await import('../../store/device-settings-store.js')
  return {
    useUpdateTrack: () => {
      const override = store((s) => s.settings.updatesTrackOverride)
      return { track: resolveUpdateTrack({ platform: 'ios', buildTrack: undefined, override }), automatic: 'stable' }
    },
  }
})

const header = (plan: HubUpdatesPlan | undefined): string | undefined =>
  plan?.kind === 'hub' ? plan.override.requestHeaders['expo-channel-name'] : undefined

describe('HubUpdatesBridge', () => {
  beforeEach(() => {
    applied.length = 0
    check.mockReset()
    useDeviceSettingsStore.setState({ settings: DEVICE_SETTINGS_DEFAULTS, hydrated: false })
  })
  afterEach(cleanup)

  it('waits for the device settings, then applies once with the stored track', async () => {
    render(React.createElement(HubUpdatesBridge))
    expect(applied).toHaveLength(0)
    expect(check).not.toHaveBeenCalled()

    await act(async () => {
      useDeviceSettingsStore.setState({
        settings: { ...DEVICE_SETTINGS_DEFAULTS, updatesTrackOverride: 'beta' },
        hydrated: true,
      })
    })
    expect(applied).toHaveLength(1)
    expect(header(applied[0])).toBe('beta')
    expect(check).toHaveBeenCalledTimes(1)
  })

  it('re-applies and checks again when the track changes', async () => {
    render(React.createElement(HubUpdatesBridge))
    await act(async () => {
      useDeviceSettingsStore.setState({ hydrated: true })
    })
    expect(header(applied[0])).toBe('stable')

    await act(async () => {
      useDeviceSettingsStore.getState().setUpdatesTrackOverride('beta')
    })
    expect(applied).toHaveLength(2)
    expect(header(applied[1])).toBe('beta')
    expect(check).toHaveBeenCalledTimes(2)
  })
})
