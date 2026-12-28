// @vitest-environment jsdom
import React from 'react'
import { cleanup, render, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { useAppLoadMeasures } from '../../plugins/app-load-measures.js'
import type { PluginLoad, PluginRootProps } from '../../plugins/plugin-loader.js'
import { CameraProofScreen } from '../CameraProofScreen.js'

vi.mock('../../screens/CameraDetailScreen.js', () => ({
  CameraDetailScreen: ({ deviceId }: { deviceId: number }) => React.createElement('p', null, `built-in ${deviceId}`),
}))
afterEach(cleanup)

const camera = { deviceId: 12, atMs: 5, carried: false }
const ok = (component: React.ComponentType<PluginRootProps>): PluginLoad => ({ status: 'ok', component, from: 'network', build: 'b', version: null, cost: { bytes: 10, readMs: 1, evalMs: 2 } })
const shown = (load: () => Promise<PluginLoad>): ReturnType<typeof render> => render(React.createElement(CameraProofScreen, { camera, load }))

describe('the camera page run from its bundle', () => {
  it('draws the bundle on the camera it was given, and measures it', async () => {
    const page = shown(async () => ok(({ initialPath }) => React.createElement('p', null, `bundle ${initialPath}`)))
    await waitFor(() => expect(page.container.textContent).toBe('bundle /camera/12?at=5'))
    await waitFor(() => expect(useAppLoadMeasures.getState().last['camera-proof']).toMatchObject({ bytes: 10, evalMs: 2 }))
  })

  it('gives way to the built-in page when the bundle does not load', async () => {
    const page = shown(async () => ({ status: 'eval-error', message: 'no' }))
    await waitFor(() => expect(page.container.textContent).toBe('built-in 12'))
  })

  it('gives way to the built-in page when the bundle crashes while drawing', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const page = shown(async () => ok(() => {
      throw new Error('crash')
    }))
    await waitFor(() => expect(page.container.textContent).toBe('built-in 12'))
  })
})
