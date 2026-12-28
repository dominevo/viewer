// @vitest-environment jsdom
import React from 'react'
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { useCameraPageMeasures } from '../../../camera-proof/camera-page-measures.js'
import { useCameraTrial } from '../../../camera-proof/trial.js'
import { useDeviceSettingsStore } from '../../../store/device-settings-store.js'
import { ThemeProvider } from '../../../theme/theme-provider.js'
import { AppLoadingSection } from '../AppLoadingSection.js'
import { CameraTrialRow } from '../CameraTrialRow.js'

vi.mock('react-i18next', async (original) => ({ ...(await original<object>()), useTranslation: () => ({ t: (key: string, values?: object) => `${key}${values === undefined ? '' : JSON.stringify(values)}` }) }))
vi.mock('../../../data/use-apps.js', () => ({ useAppCatalog: () => ({ catalog: [] }) }))

const themed = (child: React.ReactElement): string => render(React.createElement(ThemeProvider, null, child)).container.textContent ?? ''
beforeEach(() => {
  useCameraTrial.setState({ stopped: false })
  useCameraPageMeasures.setState({ pages: {} })
  useDeviceSettingsStore.setState((s) => ({ settings: { ...s.settings, cameraProof: true } }))
})
afterEach(cleanup)

describe('the camera page trial in Diagnostics', () => {
  it('says that a version without the file does not have it, and is off there', () => {
    expect(themed(React.createElement(CameraTrialRow, { built: false }))).toContain('cameraProofMissing')
    expect(screen.getByRole<HTMLInputElement>('switch').checked).toBe(false)
  })

  it('says why it turned itself off', () => {
    useCameraTrial.setState({ stopped: true })
    expect(themed(React.createElement(CameraTrialRow, { built: true }))).toContain('cameraProofStopped')
  })

  it('lists both versions of the page with the same figures', () => {
    const draw = { bytes: null, readMs: null, evalMs: null, firstRenderMs: 40, liveMs: 900 }
    const file = { bytes: 2048, readMs: 3, evalMs: 250, firstRenderMs: 300, liveMs: 1200 }
    useCameraPageMeasures.setState({ pages: { builtIn: { first: draw, latest: draw }, file: { first: file, latest: { ...file, evalMs: 0, liveMs: null } } } })
    const text = themed(React.createElement(AppLoadingSection))
    expect(text).toMatch(/cameraPageLive.{0,4}ms\\":900/)
    expect(text).toContain('"evaluation":250')
    expect(text.match(/cameraPageFirst/g)).toHaveLength(2)
    expect(text.match(/cameraPageLatest/g)).toHaveLength(1)
    expect(text).toContain('cameraPageNoLive')
  })
})
