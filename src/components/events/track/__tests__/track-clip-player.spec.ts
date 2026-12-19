/**
 * @vitest-environment jsdom
 *
 * The track Clip tile's player, mounted: how many sessions it dials, that a
 * moving `lastSeen` cannot drop or re-dial it, and that a seek past the end
 * lands on the end. The picture and the two bars are stand-ins that record
 * what they were given; the machine, the clamp and the held gate are real.
 */
import React from 'react'
import { act, cleanup, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const probe = vi.hoisted(() => ({
  mounts: 0,
  seek: vi.fn<(epochMs: number) => void>(),
  live: null as null | {
    onPlaybackState?: (mode: string) => void
    onPosition?: (epochMs: number) => void
  },
  bar: null as null | { onJogForward: () => void; onGoLive: () => void },
}))

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (_key: string, fallback?: string) => fallback ?? _key }),
}))
vi.mock('../../../../connection/use-route-channel.js', () => ({ useRouteChannel: () => 'lan' }))
vi.mock('../../../../live/LiveView.js', async () => {
  const react = await import('react')
  const LiveView = react.forwardRef(function LiveView(
    props: { onPlaybackState?: (m: string) => void; onPosition?: (e: number) => void },
    ref: React.Ref<unknown>,
  ) {
    react.useEffect(() => { probe.mounts += 1 }, [])
    react.useImperativeHandle(ref, () => ({
      seek: probe.seek, setRate: vi.fn(), scrubStart: vi.fn(), scrubTo: vi.fn(), scrubCommit: vi.fn(), goLive: vi.fn(),
    }))
    probe.live = props
    return null
  })
  return { LiveView }
})
vi.mock('../../../camera/theater/HeatmapBar.js', () => ({ HeatmapBar: () => null }))
vi.mock('../../../camera/theater/TimelineScaleProvider.js', () => ({
  TimelineScaleProvider: (p: { children: React.ReactNode }) => p.children,
}))
vi.mock('../../../camera/theater/TimelinePlaybackBar.js', () => ({
  TimelinePlaybackBar: (props: { onJogForward: () => void; onGoLive: () => void }) => {
    probe.bar = props
    return null
  },
}))

import { TrackClipPlayer } from '../TrackClipPlayer.js'
import { useHeldClipWindow } from '../use-held-clip-window.js'
import { resolveClipPlayback, trackClipWindow, type ClipWindow } from '../track-clip-window.js'

const WIN: ClipWindow = { startMs: 1_000_000, endMs: 1_040_000 }

beforeEach(() => {
  probe.mounts = 0
  probe.seek.mockClear()
  probe.live = null
  probe.bar = null
})
afterEach(cleanup)

function player(window: ClipWindow): React.ReactElement {
  return React.createElement(TrackClipPlayer, { deviceId: 7, window, width: 320, height: 180 })
}

describe('TrackClipPlayer', () => {
  it('dials one session when selected', () => {
    render(player(WIN))
    expect(probe.mounts).toBe(1)
  })

  it('dials exactly one more for a different window, none for a re-render', () => {
    const { rerender } = render(player(WIN))
    rerender(player({ ...WIN }))
    expect(probe.mounts).toBe(1)
    rerender(player({ startMs: WIN.startMs + 60_000, endMs: WIN.endMs + 60_000 }))
    expect(probe.mounts).toBe(2)
  })

  it('lands a jog past the end on the end', () => {
    const short: ClipWindow = { startMs: WIN.startMs, endMs: WIN.startMs + 8_000 }
    render(player(short))
    // first jog: +5 s from the start lands inside the window, and the player
    // confirms it, so the playhead is at 5 s with 3 s left
    act(() => probe.bar?.onJogForward())
    act(() => probe.live?.onPlaybackState?.('playing'))
    act(() => probe.live?.onPosition?.(short.startMs + 5_000))
    expect(probe.seek).toHaveBeenLastCalledWith(short.startMs + 5_000)
    // second jog would be 10 s: it must land on the end instead
    act(() => probe.bar?.onJogForward())
    expect(probe.seek).toHaveBeenLastCalledWith(short.endMs)
  })
})

// The gate as TrackDetailView wires it: the read re-keys with `lastSeen`, so
// `ranges` is undefined while the new read is in flight.
interface GateProps {
  readonly lastSeen: number
  readonly ranges: readonly { startMs: number; endMs: number }[] | undefined
  readonly selected: boolean
}
function Gate(props: GateProps): React.ReactElement | null {
  const requested = trackClipWindow(1_000_000, props.lastSeen)
  const window = useHeldClipWindow('7:t1', requested, props.ranges, props.selected)
  return props.selected && window !== null ? player(window) : null
}

describe('the held clip gate', () => {
  const COVER = [{ startMs: 0, endMs: 9_000_000 }]

  it('keeps the selected clip mounted, undisturbed, while lastSeen moves', () => {
    const gate = (lastSeen: number, ranges: GateProps['ranges'], selected: boolean): React.ReactElement =>
      React.createElement(Gate, { lastSeen, ranges, selected })
    const { rerender } = render(gate(1_030_000, COVER, false))
    rerender(gate(1_030_000, COVER, true))
    expect(probe.mounts).toBe(1)
    // a live track: lastSeen moves, the re-keyed read has no data yet, then answers
    rerender(gate(1_031_000, undefined, true))
    rerender(gate(1_031_000, COVER, true))
    expect(probe.mounts).toBe(1)
    expect(probe.live).not.toBeNull()
  })

  it('keeps the last answer while a new read is in flight, unselected', () => {
    const { result } = renderGate(COVER)
    expect(result()).toEqual(resolveClipPlayback(trackClipWindow(1_000_000, 1_030_000), COVER))
  })
})

function renderGate(ranges: readonly { startMs: number; endMs: number }[]): { result: () => ClipWindow | null } {
  let out: ClipWindow | null = null
  function Probe(p: { r: typeof ranges | undefined }): null {
    out = useHeldClipWindow('7:t1', trackClipWindow(1_000_000, 1_030_000), p.r, false)
    return null
  }
  const { rerender } = render(React.createElement(Probe, { r: ranges }))
  rerender(React.createElement(Probe, { r: undefined }))
  return { result: () => out }
}
