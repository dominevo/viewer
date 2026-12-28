import { beforeEach, describe, expect, it, vi } from 'vitest'

import { useDeviceSettingsStore } from '../../store/device-settings-store.js'
import { log } from '../../lib/logger.js'
import { cameraPageClosed, cameraPageDrawn, cameraPageLive, cameraPageOpened, useCameraPageMeasures } from '../camera-page-measures.js'

const live = { deviceId: 7, clock: 'tap', view: 'live', shownMs: 900, drawnMs: 800 } as const
const last = (): ReturnType<typeof useCameraPageMeasures.getState>['pages'] => useCameraPageMeasures.getState().pages

describe('what opening the camera page cost, in both versions', () => {
  beforeEach(() => {
    cameraPageClosed()
    useCameraPageMeasures.setState({ pages: {} })
    useDeviceSettingsStore.setState((s) => ({ settings: { ...s.settings, cameraProof: true } }))
    vi.restoreAllMocks()
  })

  it('keeps the first opening of this run beside the latest', () => {
    for (const [evalMs, shownMs] of [[200, 1500], [0, 700]] as const) {
      cameraPageOpened('file', 7)
      cameraPageDrawn({ bytes: 10, readMs: 3, evalMs, firstRenderMs: 50.4 })
      cameraPageLive({ ...live, shownMs })
      cameraPageClosed()
    }
    expect(last().file?.first).toEqual({ bytes: 10, readMs: 3, evalMs: 200, firstRenderMs: 50, liveMs: 1500 })
    expect(last().file?.latest).toMatchObject({ evalMs: 0, liveMs: 700 })
  })

  it('writes one line for an opening, the same for the built-in page', () => {
    const info = vi.spyOn(log, 'info')
    cameraPageOpened('builtIn', 7)
    cameraPageDrawn({ bytes: null, readMs: null, evalMs: null, firstRenderMs: 40 })
    cameraPageLive(live)
    cameraPageClosed()
    expect(info).toHaveBeenCalledTimes(1)
    expect(info).toHaveBeenCalledWith('apps:load', 'camera page opened', { app: 'camera-proof', page: 'builtIn', deviceId: 7, bytes: null, readMs: null, evalMs: null, firstRenderMs: 40, liveMs: 900 })
  })

  it('says that no live picture came, never a zero', () => {
    cameraPageOpened('file', 7)
    cameraPageDrawn({ bytes: 1, readMs: 1, evalMs: 1, firstRenderMs: 1 })
    cameraPageClosed()
    expect(last().file?.latest.liveMs).toBeNull()
  })

  it.each([
    ['another camera', { ...live, deviceId: 8 }],
    ['an opening whose press is not known', { ...live, clock: 'mount' as const }],
    ['a recorded moment', { ...live, view: 'recorded' as const }],
  ])('does not count %s', (_, line) => {
    cameraPageOpened('builtIn', 7)
    cameraPageDrawn({ bytes: null, readMs: null, evalMs: null, firstRenderMs: 1 })
    cameraPageLive(line)
    cameraPageClosed()
    expect(last().builtIn?.latest.liveMs).toBeNull()
  })

  it('writes and keeps nothing on a phone where the trial was never on', () => {
    useDeviceSettingsStore.setState((s) => ({ settings: { ...s.settings, cameraProof: false } }))
    const info = vi.spyOn(log, 'info')
    cameraPageOpened('builtIn', 7)
    cameraPageDrawn({ bytes: null, readMs: null, evalMs: null, firstRenderMs: 1 })
    cameraPageLive(live)
    cameraPageClosed()
    expect(info).not.toHaveBeenCalled()
    expect(last()).toEqual({})
  })

  it('still measures the built-in page after the trial is turned off, to compare', () => {
    cameraPageOpened('file', 7)
    cameraPageDrawn({ bytes: 1, readMs: 1, evalMs: 1, firstRenderMs: 1 })
    cameraPageClosed()
    useDeviceSettingsStore.setState((s) => ({ settings: { ...s.settings, cameraProof: false } }))
    cameraPageOpened('builtIn', 7)
    cameraPageDrawn({ bytes: null, readMs: null, evalMs: null, firstRenderMs: 1 })
    cameraPageLive(live)
    expect(last().builtIn?.latest.liveMs).toBe(900)
  })
})
