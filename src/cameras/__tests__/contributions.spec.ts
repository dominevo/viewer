/**
 * @vitest-environment jsdom
 *
 * What Cameras hands the Shell (planning#909): one call registers it, nothing it draws loads until it is drawn, and
 * a place nobody registered for says so.
 */
import { act, cleanup, render, screen } from '@testing-library/react'
import React from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

let loaded = 0

vi.mock('expo-router', () => ({ useLocalSearchParams: () => ({}), useRouter: () => ({ back: () => undefined }) }))
const NOT_AVAILABLE = 'Not available: the app that draws these blocks has not loaded.'
/** What is waited for is a module being loaded for the first time: on a busy machine that is more than a second. */
const LOADING = { timeout: 15_000 } as const

/** Every module of ours is asked for after the reset: a context from before it would be another context. */
async function openGallery() {
  await import('../../app/i18n.js')
  const { ConfirmProvider } = await import('../../components/ui/confirm.js')
  const { ThemeProvider } = await import('../../theme/theme-provider.js')
  const { DesignGalleryScreen } = await import('../../gallery/DesignGalleryScreen.js')
  const { log } = await import('../../lib/logger.js')
  const warn = vi.spyOn(log, 'warn').mockImplementation(() => undefined)
  const children = React.createElement(ConfirmProvider, null, React.createElement(DesignGalleryScreen))
  const view = render(React.createElement(ThemeProvider, { initialPreference: 'dark', children }))
  return { warn, view }
}

const register = async (): Promise<void> => (await import('../contributions.js')).registerCameraContributions()

function samplesFile(broken: boolean): void {
  vi.doMock('../player-samples.js', () => {
    loaded += 1
    if (broken) throw new Error('the file is gone')
    return { PlaybackBarSample: () => React.createElement('div', { 'data-sample': 'bar' }), StreamOverlaySample: () => null }
  })
}

beforeEach(() => {
  vi.resetModules()
  loaded = 0
  samplesFile(false)
})
afterEach(cleanup)

describe('Cameras, contributing to the Shell', () => {
  it('registers its samples without loading what draws them', async () => {
    await register()
    const { contributed } = await import('../../shell/contributions.js')
    expect(contributed('playerSamples')?.map((e) => e.component)).toContain('PlaybackBar')
    expect(contributed('playerSamples')?.map((e) => e.component)).toContain('StreamOverlayControls')
    expect(loaded).toBe(0)
  })

  it('registers the call screen and loads it when a call is drawn, not before', async () => {
    let screens = 0
    vi.doMock('../../screens/CallScreen.js', () => {
      screens += 1
      return { CallScreen: () => React.createElement('div', { 'data-sample': 'call' }) }
    })
    await register()
    const { contributed } = await import('../../shell/contributions.js')
    const CallScreen = contributed('callScreen')
    expect(screens).toBe(0)
    if (CallScreen === null) throw new Error('nobody filled the call screen')
    const view = render(React.createElement(React.Suspense, { fallback: null }, React.createElement(CallScreen, { deviceId: 7, close: () => undefined, openCamera: () => undefined })))
    await vi.waitFor(() => expect(view.container.querySelector('[data-sample="call"]')).not.toBeNull(), LOADING)
    expect(screens).toBe(1)
  })

  it('registers the on-demand player and loads it when it is drawn, not before', async () => {
    let players = 0
    vi.doMock('../../components/camera/OnDemandPlayerHost.js', () => {
      players += 1
      return { OnDemandPlayerHost: () => React.createElement('div', { 'data-sample': 'player' }) }
    })
    await register()
    const { contributed } = await import('../../shell/contributions.js')
    const Player = contributed('onDemandPlayer')
    expect(players).toBe(0)
    if (Player === null) throw new Error('nobody filled the on-demand player')
    const view = render(React.createElement(React.Suspense, { fallback: null }, React.createElement(Player)))
    await vi.waitFor(() => expect(view.container.querySelector('[data-sample="player"]')).not.toBeNull(), LOADING)
    expect(players).toBe(1)
  })

  it('every block it registers can be loaded again after a failure', async () => {
    await register()
    const { contributed } = await import('../../shell/contributions.js')
    expect(contributed('callScreen')?.renew).toBeTypeOf('function')
    expect(contributed('onDemandPlayer')?.renew).toBeTypeOf('function')
    expect(contributed('onDemandPlayer')?.preload).toBeTypeOf('function')
    for (const entry of contributed('playerSamples') ?? []) expect(entry.renew, entry.component).toBeTypeOf('function')
  })

  it('the gallery loads and draws them', async () => {
    await register()
    const { view, warn } = await openGallery()
    // The real samples, all of them, are drawn in `gallery-mount.spec.ts`.
    await vi.waitFor(() => expect(view.container.querySelectorAll('[data-sample="bar"]')).toHaveLength(12), LOADING)
    expect(loaded).toBe(1)
    expect(screen.queryByText(NOT_AVAILABLE)).toBeNull()
    expect(warn).not.toHaveBeenCalled()
  })

  it('says so, and logs it, when nobody registered; and draws them once somebody does', async () => {
    const { view, warn } = await openGallery()
    expect(screen.getAllByText(NOT_AVAILABLE)).toHaveLength(1)
    expect(warn).toHaveBeenCalledWith('shell', expect.stringContaining('nobody'), { place: 'playerSamples' })
    await act(register)
    await vi.waitFor(() => expect(view.container.querySelector('[data-sample="bar"]')).not.toBeNull(), LOADING)
    expect(screen.queryByText(NOT_AVAILABLE)).toBeNull()
  })

  it('says so in the block, and logs it, when what draws a sample does not load', async () => {
    samplesFile(true)
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    await register()
    const { warn } = await openGallery()
    await vi.waitFor(() => expect(screen.getAllByText(NOT_AVAILABLE).length).toBeGreaterThan(1), LOADING)
    expect(warn).toHaveBeenCalledWith('gallery', expect.any(String), expect.objectContaining({ error: expect.any(String) }))
  })
})
