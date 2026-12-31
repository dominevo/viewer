/**
 * planning#1771: each page that can play sound says so: the player page, the
 * grid's tile, the recording page and the track page, mounted.
 */
import { act, cleanup, render } from '@testing-library/react'
import { createElement } from 'react'
import { System } from '@dominevo/sdk'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { resetPageSoundForTest } from '../../embed/page-sound'
import { GridTilePlayer } from '../../components/GridTilePlayer'
import { TrackDetail } from '../EmbedTrackPage'
import { EmbedRecordingPage } from '../EmbedRecordingPage'
import { parseEventsConfig } from '../../embed/events-config'
import { DARK_PALETTE } from '../../embed/events-theme'
import { toEventsTrackRow } from '../../../../shared/events/events-track-row'
import { config, installBrowser, openPage, playing, removeBrowser } from './player-page-harness'

vi.mock('@dominevo/sdk', async (original) => {
  const { fakeSystem } = await import('./fake-hub')
  return { ...(await original<object>()), createSystem: fakeSystem }
})
// The grid tile is mounted without a hub: its player and signaling are held. The pages use the real ones.
const held = vi.hoisted(() => ({ isTile: false }))
vi.mock('@dominevo/ui-library', async (original) => {
  const real = await original<typeof import('@dominevo/ui-library')>()
  const { createElement: h } = await import('react')
  return {
    ...real,
    useLiveEvent: () => undefined,
    CameraStreamPlayer: (props: Parameters<typeof real.CameraStreamPlayer>[0]) =>
      held.isTile ? null : h(real.CameraStreamPlayer, props),
    useDeviceWebrtc: (...args: Parameters<typeof real.useDeviceWebrtc>) => {
      const signaling = real.useDeviceWebrtc
      return held.isTile
        ? { handleOffer: vi.fn(), getIceServers: vi.fn(), addIceCandidate: vi.fn(), getIceCandidates: vi.fn(), closeSession: vi.fn() }
        : signaling(...args)
    },
  }
})
vi.mock('../../embed/use-tile-highlight', () => ({ useTileHighlight: () => null }))

let session: { type: string }

beforeEach(() => {
  session = { type: 'auto' }
  Object.defineProperty(navigator, 'audioSession', { configurable: true, value: session })
  resetPageSoundForTest(null)
})

afterEach(() => {
  cleanup()
  removeBrowser()
  held.isTile = false
  resetPageSoundForTest(null)
  Reflect.deleteProperty(navigator, 'audioSession')
  Reflect.deleteProperty(window, '__DOMINEVO_RECORDING__')
})

const inApp = (): void => {
  vi.stubGlobal('ReactNativeWebView', { postMessage: () => undefined })
}

/** A clip element as it starts and stops playing with sound. */
function playAndPause(element: HTMLVideoElement): void {
  let isPaused = false
  Object.defineProperty(element, 'paused', { configurable: true, get: () => isPaused })
  expect(session.type).toBe('ambient')
  act(() => void element.dispatchEvent(new Event('playing')))
  expect(session.type).toBe('auto')
  isPaused = true
  act(() => void element.dispatchEvent(new Event('pause')))
  expect(session.type).toBe('ambient')
}

describe('the player page', () => {
  it.each([
    [true, 'ambient'],
    [false, 'auto'],
  ])('muted %s states %s', async (muted, type) => {
    installBrowser()
    await openPage(config(7, { muted }))
    await playing()
    expect(session.type).toBe(type)
  })
})

describe('the grid tile', () => {
  const trpc = new Proxy(() => undefined, { get: (): unknown => trpc, apply: () => Promise.resolve([]) })
  const system: System = Object.create(System.prototype, {
    trpcClient: { value: trpc },
    serverUrl: { value: 'https://hub.test' },
  })
  const tile = (audioActive: boolean) => (
    <GridTilePlayer
      system={system}
      deviceId={7}
      name="Porch"
      quality="auto"
      muted
      paused={false}
      showName={false}
      audioActive={audioActive}
      micActive={false}
      onTogglePause={vi.fn()}
      onToggleAudio={vi.fn()}
      onToggleMic={vi.fn()}
      onOpen={vi.fn()}
      ptzSupported={false}
      onPtz={vi.fn()}
      onCellPanel={vi.fn()}
      cellW={640}
      cellH={360}
    />
  )

  it('is heard while its sound is on', () => {
    held.isTile = true
    installBrowser()
    inApp()
    const page = render(tile(false))
    expect(session.type).toBe('ambient')
    page.rerender(tile(true))
    expect(session.type).toBe('auto')
    page.rerender(tile(false))
    expect(session.type).toBe('ambient')
  })
})

describe('the track page', () => {
  it('its clip is heard while it plays', () => {
    inApp()
    const parsed = parseEventsConfig({ serverUrl: '/relay', refreshMs: 0 })
    if (!parsed.ok) throw new Error(parsed.error)
    const row = toEventsTrackRow(
      { trackId: 't', deviceId: 7, className: 'person', firstSeen: 1, lastSeen: 2, zoneNames: [] },
      new Map(),
    )
    if (row === null) throw new Error('row')
    const page = render(
      createElement(TrackDetail, {
        row,
        media: { stills: [], clip: { key: 'c', kind: 'clip', url: 'https://hub.test/m/2' } },
        config: parsed.config,
        palette: DARK_PALETTE,
      }),
    )
    const clip = page.getByTestId('track-clip')
    if (!(clip instanceof HTMLVideoElement)) throw new Error('not a video')
    playAndPause(clip)
  })
})

describe('the recording page', () => {
  it('its footage is heard while it plays', async () => {
    installBrowser()
    inApp()
    Reflect.set(window, '__DOMINEVO_RECORDING__', {
      serverUrl: 'https://hub.test',
      token: 't',
      deviceId: 7,
      startMs: 1_000,
    })
    render(createElement(EmbedRecordingPage))
    await act(() => vi.advanceTimersByTimeAsync(0))
    const element = document.querySelector('video')
    if (element === null) throw new Error('no video')
    Object.defineProperty(element, 'muted', { configurable: true, value: false })
    playAndPause(element)
  })
})
