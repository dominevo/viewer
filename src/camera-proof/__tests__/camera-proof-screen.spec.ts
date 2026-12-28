// @vitest-environment jsdom
import React from 'react'
import { cleanup, render, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { PluginLoad, PluginRootProps } from '../../plugins/plugin-loader.js'
import { useDeviceSettingsStore } from '../../store/device-settings-store.js'
import { ThemeProvider } from '../../theme/theme-provider.js'
import { cameraPageLive, useCameraPageMeasures } from '../camera-page-measures.js'
import { CameraProofScreen } from '../CameraProofScreen.js'
import type { TrialStrikes, TrialVerdict } from '../trial-strikes.js'

vi.mock('../../screens/CameraDetailScreen.js', () => ({
  CameraDetailScreen: ({ deviceId }: { deviceId: number }) => React.createElement('p', null, `built-in ${deviceId}`),
}))
vi.mock('../../components/camera/StreamPoster.js', () => ({
  StreamPoster: ({ deviceId }: { deviceId: number }) => React.createElement('p', null, `last frame ${deviceId}`),
}))
beforeEach(() => {
  useCameraPageMeasures.setState({ pages: {} })
  useDeviceSettingsStore.setState((s) => ({ settings: { ...s.settings, cameraProof: true } }))
})
afterEach(cleanup)

const camera = { deviceId: 12, atMs: 5, carried: false }
const ok = (component: React.ComponentType<PluginRootProps>): PluginLoad => ({ status: 'ok', component, from: 'network', build: 'b', version: null, cost: { bytes: 10, readMs: 1, evalMs: 2 } })
const page = ({ initialPath }: PluginRootProps): React.JSX.Element => React.createElement('p', null, `bundle ${initialPath}`)

function trialOf(verdict: TrialVerdict = 'allowed'): { readonly trial: TrialStrikes; readonly said: string[] } {
  const said: string[] = []
  const say = (what: string) => async () => { said.push(what) }
  return { said, trial: { ready: async () => verdict, opened: say('opened'), closed: say('closed'), paused: say('paused'), crashed: say('crashed'), forgiven: say('forgiven') } }
}
const shown = (load: () => Promise<PluginLoad>, trial = trialOf().trial): ReturnType<typeof render> => 
  render(React.createElement(ThemeProvider, null, React.createElement(CameraProofScreen, { camera, load, trial })))

describe('the camera page run from its bundle', () => {
  it('draws the bundle on the camera it was given, and measures it to the live picture', async () => {
    const view = shown(async () => ok(page))
    await waitFor(() => expect(view.container.textContent).toBe('bundle /camera/12?at=5'))
    await new Promise((r) => requestAnimationFrame(r))
    cameraPageLive({ deviceId: 12, clock: 'tap', view: 'live', shownMs: 900, drawnMs: 800 })
    expect(useCameraPageMeasures.getState().pages.file?.first).toMatchObject({ bytes: 10, evalMs: 2, liveMs: 900 })
  })

  it('shows the last known frame while the file loads, never an empty page', () => {
    expect(shown(() => new Promise(() => undefined)).container.textContent).toBe('last frame 12')
  })

  it('gives way to the built-in page when the bundle does not load', async () => {
    const { trial, said } = trialOf()
    const view = shown(async () => ({ status: 'eval-error', message: 'no' }), trial)
    await waitFor(() => expect(view.container.textContent).toBe('built-in 12'))
    expect(said).toEqual(['opened', 'closed'])
  })

  it('gives way to the built-in page when the bundle crashes while drawing, and that counts', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const { trial, said } = trialOf()
    const view = shown(async () => ok(() => { throw new Error('crash') }), trial)
    await waitFor(() => expect(view.container.textContent).toBe('built-in 12'))
    view.unmount()
    expect(said).toEqual(['opened', 'crashed'])
  })

  it('writes down that it opens before anything of the file runs, and that it closed', async () => {
    const { trial, said } = trialOf()
    const view = shown(async () => { said.push('load'); return ok(page) }, trial)
    await waitFor(() => expect(view.container.textContent).toContain('bundle'))
    view.unmount()
    expect(said).toEqual(['opened', 'load', 'closed'])
  })

  it('does not touch the file once the trial was stopped', async () => {
    const load = vi.fn(async () => ok(page))
    const view = shown(load, trialOf('stopped').trial)
    await waitFor(() => expect(view.container.textContent).toBe('built-in 12'))
    expect(load).not.toHaveBeenCalled()
  })
})
