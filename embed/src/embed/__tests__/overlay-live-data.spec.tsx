/**
 * planning#881 — the single-camera view's overlay indicators drew no data.
 * A real tRPC client is a Proxy over a FUNCTION, so lookups that required
 * `typeof === 'object'` found no cap and read "absent".
 */
import { describe, it, expect, vi, afterEach } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { act } from 'react'
import { System } from '@dominevo/sdk'
import { queryLiveViewerCounts } from '../live-viewers'
import { TileOccupancy, TileStats } from '../../components/TileIndicators'
import { queryCurrentSnapshot } from '../trpc-query'
import { useLiveStationary } from '../../components/box-feeds'
import type { TileOverlayConfig } from '../embed-grid-config'
import { TileOverlayStacks } from '../../components/TileOverlayStacks'

// The live-event bus needs a hub connection; these specs drive the snapshot read.
vi.mock('@dominevo/ui-library', async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  useLiveEvent: () => undefined,
}))

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

/** A System that carries only the tRPC client the overlay reads: no transport. */
function fakeSystem(trpcClient: unknown): System {
  return Object.create(System.prototype, { trpcClient: { value: trpcClient } })
}

/** A client shaped like tRPC's: every node is a function-typed Proxy. */
function trpcLike(answers: Record<string, unknown>): unknown {
  const node = (path: string[]): unknown =>
    new Proxy(() => undefined, {
      get: (_t, prop) => {
        if (prop === 'query') return () => answers[path.join('.')]
        if (typeof prop !== 'string') return undefined
        return node([...path, prop])
      },
    })
  return node([])
}

const SNAPSHOT = { ts: 1, frame: { totalObjects: 3, byClass: { vehicle: 3 } }, zones: [] }

const flush = async (): Promise<void> => {
  await act(async () => {
    await Promise.resolve()
  })
}

function mount(node: ReturnType<typeof createElement>): { host: HTMLElement; unmount: () => void } {
  const host = document.createElement('div')
  document.body.appendChild(host)
  const root = createRoot(host)
  act(() => root.render(node))
  return {
    host,
    unmount: () => {
      act(() => root.unmount())
      host.remove()
    },
  }
}

afterEach(() => vi.restoreAllMocks())

describe('a function-typed tRPC client is a real client', () => {
  it('the live viewer count is read through it', async () => {
    const client = trpcLike({ 'streamBroker.getLiveViewerCounts': [{ deviceId: 4, viewers: 2 }] })
    expect(await queryLiveViewerCounts(client)).toEqual({ 4: 2 })
  })

  it('the current snapshot is read through it', async () => {
    const client = trpcLike({ 'zoneAnalytics.getCurrentSnapshot': SNAPSHOT })
    expect(await queryCurrentSnapshot(client, 4)).toEqual(SNAPSHOT)
  })
})

describe('TileOccupancy — live uses the snapshot, recorded uses the playhead counts', () => {
  const system = (answer: unknown): System =>
    fakeSystem(trpcLike({ 'zoneAnalytics.getCurrentSnapshot': answer }))

  it('LIVE (no playbackCounts): draws the hub snapshot', async () => {
    const m = mount(createElement(TileOccupancy, { system: system(SNAPSHOT), deviceId: 4, anchor: 'top-right' }))
    await flush()
    expect(m.host.textContent).toContain('3')
    m.unmount()
  })

  it('RECORDED (playbackCounts given): draws those, never the live snapshot', async () => {
    const m = mount(
      createElement(TileOccupancy, {
        system: system(SNAPSHOT),
        deviceId: 4,
        anchor: 'top-right',
        playbackCounts: [{ className: 'person', count: 1 }],
      }),
    )
    await flush()
    expect(m.host.textContent).toContain('1')
    expect(m.host.textContent).not.toContain('3')
    m.unmount()
  })

  it('RECORDED with no one at the playhead draws nothing, not the live snapshot', async () => {
    const m = mount(
      createElement(TileOccupancy, { system: system(SNAPSHOT), deviceId: 4, anchor: 'top-right', playbackCounts: [] }),
    )
    await flush()
    expect(m.host.textContent).toBe('')
    m.unmount()
  })

  it('RECORDED with an unknown availability (empty counts handed down) draws nothing', async () => {
    const stack = mount(
      createElement(TileOverlayStacks, {
        system: fakeSystem(trpcLike({ 'zoneAnalytics.getCurrentSnapshot': SNAPSHOT })),
        deviceId: 4,
        overlay: { occupancy: 'top-right' },
        reserved: {},
        playback: { availability: 'unknown', audioDbfs: null },
        containerRef: { current: null },
      }),
    )
    await flush()
    expect(stack.host.textContent).toBe('')
    stack.unmount()
  })

  it('RECORDED meter shows the held level over an unknown range, and a dash without one (planning#1767)', async () => {
    const meter = (audioDbfs: number | null) =>
      createElement(TileOverlayStacks, {
        system: fakeSystem(trpcLike({})),
        deviceId: 4,
        overlay: { audioMeter: 'top-right' },
        reserved: {},
        playback: { availability: 'unknown', audioDbfs },
        containerRef: { current: null },
      })
    const level = mount(meter(-33))
    await flush()
    expect(level.host.textContent).toBe('-33')
    level.unmount()
    const none = mount(meter(null))
    await flush()
    expect(none.host.textContent).toBe('\u2014')
    none.unmount()
  })

  it('LIVE, answered with an empty scene, states P 0 (planning#887)', async () => {
    const empty = { ts: 1, frame: { totalObjects: 0, byClass: {} }, zones: [] }
    const m = mount(createElement(TileOccupancy, { system: system(empty), deviceId: 4, anchor: 'top-right' }))
    await flush()
    expect(m.host.textContent).toBe('0')
    m.unmount()
  })

  it('LIVE, not yet answered, draws nothing', async () => {
    const never = fakeSystem(
      new Proxy(() => undefined, {
        get: () => new Proxy(() => undefined, { get: () => ({ query: () => new Promise(() => undefined) }) }),
      }),
    )
    const m = mount(createElement(TileOccupancy, { system: never, deviceId: 4, anchor: 'top-right' }))
    await flush()
    expect(m.host.textContent).toBe('')
    m.unmount()
  })

  it('LIVE, a hub without the cap, draws nothing', async () => {
    const none = fakeSystem({})
    const m = mount(createElement(TileOccupancy, { system: none, deviceId: 4, anchor: 'top-right' }))
    await flush()
    expect(m.host.textContent).toBe('')
    m.unmount()
  })

  it('a failed snapshot read is logged and keeps the counts, not an empty answer', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const failing = fakeSystem(
      new Proxy(() => undefined, {
        get: () => new Proxy(() => undefined, { get: () => ({ query: () => Promise.reject(new Error('boom')) }) }),
      }),
    )
    const m = mount(createElement(TileOccupancy, { system: failing, deviceId: 4, anchor: 'top-right' }))
    await flush()
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('getCurrentSnapshot failed'), expect.any(Error))
    m.unmount()
  })
})

describe('useLiveStationary — the parked boxes load in the live view', () => {
  it('reads the parked set through a function-typed client', async () => {
    const parked = { ...SNAPSHOT, stationaryObjects: [{ id: 'p1', className: 'car', frameWidth: 100, frameHeight: 100, bbox: { x: 10, y: 10, w: 20, h: 20 }, becameStationaryAt: 1 }] }
    const system = fakeSystem(trpcLike({ 'zoneAnalytics.getCurrentSnapshot': parked }))
    let seen = 0
    function Probe(): null {
      seen = useLiveStationary(system, 4).objects.length
      return null
    }
    const m = mount(createElement(Probe))
    await flush()
    expect(seen).toBe(1)
    m.unmount()
  })
})

describe('TileStats reads the player <video>', () => {
  it('the single view hands it the player surface, which holds the <video>, not the overlay div', () => {
    const page = readFileSync(join(__dirname, '..', '..', 'pages/EmbedPlayerPage.tsx'), 'utf8')
    expect(page).toContain('containerRef={surfaceRef}')
    expect(page).not.toContain('containerRef={overlayFrameRef}')
  })

  it('finds a <video> inside the container it is given (wall tiles pass the tile)', async () => {
    const tile = document.createElement('div')
    const video = document.createElement('video')
    Object.defineProperty(video, 'videoWidth', { value: 1920 })
    Object.defineProperty(video, 'videoHeight', { value: 1080 })
    tile.appendChild(video)
    const m = mount(createElement(TileStats, { containerRef: { current: tile }, anchor: 'bottom-left' }))
    await flush()
    expect(m.host.textContent).toContain('1920x1080')
    m.unmount()
  })
})

describe('TileStats survives a transient missing <video> (planning#888)', () => {
  it('keeps the last good line when the video is briefly absent', async () => {
    vi.useFakeTimers()
    const tile = document.createElement('div')
    const video = document.createElement('video')
    Object.defineProperty(video, 'videoWidth', { value: 1920 })
    Object.defineProperty(video, 'videoHeight', { value: 1080 })
    tile.appendChild(video)
    const m = mount(createElement(TileStats, { containerRef: { current: tile }, anchor: 'bottom-left' }))
    expect(m.host.textContent).toContain('1920x1080')
    tile.removeChild(video)
    const chip = (): HTMLElement | null => m.host.querySelector('.cs-chip')
    await act(async () => {
      vi.advanceTimersByTime(1000)
    })
    expect(m.host.textContent).toContain('1920x1080')
    expect(chip()?.style.opacity).toBe('1')
    await act(async () => {
      vi.advanceTimersByTime(2000)
    })
    expect(chip()?.style.opacity).toBe('0.35')
    expect(m.host.textContent).toContain('1920x1080')
    tile.appendChild(video)
    await act(async () => {
      vi.advanceTimersByTime(1000)
    })
    expect(chip()?.style.opacity).toBe('1')
    expect(m.host.textContent).toContain('1920x1080')
    m.unmount()
    vi.useRealTimers()
  })

  it('a faded row leaving the stack does not remount the stats row', async () => {
    const tile = document.createElement('div')
    const video = document.createElement('video')
    Object.defineProperty(video, 'videoWidth', { value: 1280 })
    Object.defineProperty(video, 'videoHeight', { value: 720 })
    tile.appendChild(video)
    const system = fakeSystem(trpcLike({}))
    const overlay: TileOverlayConfig = { cameraName: 'top-left', cameraNameText: 'Door', stats: true, statsAt: 'top-left', fade: ['cameraName'] }
    const host = document.createElement('div')
    document.body.appendChild(host)
    const root = createRoot(host)
    const statsChip = (): Element | undefined =>
      Array.from(host.querySelectorAll('.cs-chip')).find((c) => c.textContent?.includes('1280x720'))
    const draw = (controlsVisible: boolean) =>
      act(() =>
        root.render(
          createElement(TileOverlayStacks, { system, deviceId: 4, overlay, reserved: {}, controlsVisible, containerRef: { current: tile } }),
        ),
      )
    draw(true)
    await flush()
    const first = statsChip()
    expect(first).toBeDefined()
    draw(false)
    await flush()
    expect(statsChip()).toBe(first)
    act(() => root.unmount())
    host.remove()
  })
})
