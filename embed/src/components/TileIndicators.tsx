/**
 * TileIndicators — the per-camera indicators a hosted grid tile draws.
 *
 * The wall's per-cell menu (the app's own view-options surface, hosted natively
 * over this WebView) offers each camera its motion regions, motion pill, audio
 * meter, occupancy chips and stream read-out. A menu may only offer what
 * something DRAWS, and on iOS/web the thing that draws a tile is this bundle —
 * so here they are. The pure half (parsing, placement, the level ladder) is
 * `embed/tile-overlays`; this file is the thin React shell over it.
 *
 * ## Cost
 *
 * Each component is mounted by the tile ONLY when that camera placed it, and
 * each opens exactly one subscription while mounted. A wall where nobody placed
 * an indicator opens nothing at all; a wall where one camera has the audio
 * meter opens one audio subscription, not N. Occupancy seeds once from
 * `getCurrentSnapshot` and then follows `occupancy-changed`.
 */
import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type ReactNode,
} from 'react'
import { useLiveEvent } from '@dominevo/ui-library'
import type { System } from '@dominevo/sdk'
import { EventCategory } from '@dominevo/types/enums'
import type { PipelineAudioInferenceResultPayload } from '@dominevo/types'
import {
  audioLevelColor,
  anchorStyle,
  dbfsToLevel,
  framesPerSecond,
  meterOrientation,
  meterRenderOrder,
  meterSegmentSize,
  parseMotionRegions,
  parseMotionZonesRaw,
  composeMotionBoxes,
  parseOccupancyCounts,
  parseStationaryCount,
  regionAlpha,
  statsLine,
  type OverlayAnchor,
  type TileMotionRegion,
  type TileOccupancyCount,
  type TilePlaybackStats,
} from '../embed/tile-overlays'
import { ov } from '../embed/overlay-size'
import { STATS_DEFAULT_ANCHOR } from '../embed/tile-stack'
import { THEME, withAlpha } from '../../../src/theme/tokens'
import { CircleParking } from 'lucide-react'
import { resolveEventKindIcon } from '@dominevo/ui-library'
import {
  occupancyChips,
  OCCUPANCY_CHIP_METRICS as CHIP,
  OCCUPANCY_CHIP_ROLES as ROLE,
  OCCUPANCY_CHIP_ALPHA,
} from '../../../shared/occupancy-chips'
import { usePaletteView, paintKind } from '../../../shared/palette'
import {
  LiveViewersPoller,
  queryLiveViewerCounts,
  viewersFor,
} from '../embed/live-viewers'

/** Milliseconds a region set survives without a fresh analysis frame — the
 *  overlay empties instead of freezing on the last shape. */
const REGIONS_FADE_MS = 1200
/** Motion pill linger after the falling edge (the wall's tiles are scanned, not
 *  stared at; a pill that blinks off instantly is a pill nobody sees). */
const MOTION_BADGE_HOLD_MS = 3000
/** Stats sample cadence — one playback-quality read per second. */
const STATS_POLL_MS = 1000

// ── Motion regions ───────────────────────────────────────────────────────────

export function TileMotionRegionsOverlay({ deviceId }: { readonly deviceId: number }) {
  const [raw, setRaw] = useState<readonly TileMotionRegion[]>([])
  const [filtered, setFiltered] = useState<readonly TileMotionRegion[]>([])
  const rawFade = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const filteredFade = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  // The regions that passed the area bar — orange.
  useLiveEvent<Record<string, unknown>>(EventCategory.MotionAnalysis, (evt) => {
    const p = evt.data
    if (!p || p.deviceId !== deviceId) return
    setFiltered(parseMotionRegions(p))
    if (filteredFade.current) clearTimeout(filteredFade.current)
    filteredFade.current = setTimeout(() => setFiltered([]), REGIONS_FADE_MS)
  })

  // Every changed area, whatever the bar decided — neutral.
  useLiveEvent<Record<string, unknown>>(EventCategory.MotionZonesRaw, (evt) => {
    const p = evt.data
    if (!p || p.deviceId !== deviceId) return
    setRaw(parseMotionZonesRaw(p))
    if (rawFade.current) clearTimeout(rawFade.current)
    rawFade.current = setTimeout(() => setRaw([]), REGIONS_FADE_MS)
  })

  useEffect(
    () => () => {
      if (rawFade.current) clearTimeout(rawFade.current)
      if (filteredFade.current) clearTimeout(filteredFade.current)
    },
    [deviceId],
  )

  const boxes = composeMotionBoxes(raw, filtered)
  if (boxes.length === 0) return null
  return (
    <div style={{ position: 'absolute', inset: 0, overflow: 'hidden', pointerEvents: 'none' }}>
      {boxes.map((r, i) => (
        <div
          // A region has no identity to track across frames; its geometry is
          // the only stable key within one.
          key={`${r.filtered ? 'f' : 'r'}:${r.x}:${r.y}:${r.w}:${r.h}:${i}`}
          style={{
            position: 'absolute',
            left: `${r.x * 100}%`,
            top: `${r.y * 100}%`,
            width: `${r.w * 100}%`,
            height: `${r.h * 100}%`,
            borderRadius: 2,
            ...(r.filtered
              ? {
                  border: '2px dashed var(--color-warning)',
                  background: `color-mix(in srgb, var(--color-warning) ${Math.round(regionAlpha(r.pixelCount) * 100)}%, transparent)`,
                }
              : {
                  border: '1px dashed var(--color-foreground)',
                  // A themed halo, so the stroke reads on any picture.
                  boxShadow: '0 0 0 1px var(--color-background)',
                  opacity: 0.7,
                }),
          }}
        />
      ))}
    </div>
  )
}

// ── Placement ────────────────────────────────────────────────────────────────

/** True inside a tile's stack: the indicator is a ROW of its anchor's stack
 *  (the stack box places it), so it must not pin itself to the corner too. */
export const TileStackContext = createContext(false)

/** An indicator's frame: pinned to its own anchor when alone (the legacy
 *  placement), or a plain flex row inside a stack. */
function Placed({
  anchor,
  style,
  children,
  ...rest
}: {
  readonly anchor: OverlayAnchor
  readonly style?: CSSProperties
  readonly children: ReactNode
  readonly 'data-testid'?: string
  readonly onClick?: () => void
}) {
  const inStack = useContext(TileStackContext)
  return (
    <div style={inStack ? { display: 'flex', ...style } : { ...anchorStyle(anchor), ...style }} {...rest}>
      {children}
    </div>
  )
}

// ── Motion pill ──────────────────────────────────────────────────────────────

export function TileMotionBadge({
  deviceId,
  anchor,
  playbackMotion,
}: {
  readonly deviceId: number
  readonly anchor: OverlayAnchor
  /** Recorded playback: whether motion is stored at the playhead; present =
   *  draw this, not the live feed. */
  readonly playbackMotion?: boolean
}) {
  // Both the deadline and the clock are STATE, not a ref read during render:
  // the pill has to disappear on its own when no further event arrives, and a
  // render that reads `Date.now()` cannot schedule that.
  const [until, setUntil] = useState(0)
  const [now, setNow] = useState(() => Date.now())

  useLiveEvent<{ deviceId?: number; detected?: boolean }>(
    EventCategory.MotionOnMotionChanged,
    (evt) => {
      const p = evt.data
      if (!p || p.deviceId !== deviceId) return
      // Both edges arm the linger: a rising edge must stay visible, and a
      // falling edge re-arms from NOW so the pill does not blink out mid-glance.
      setUntil(Date.now() + MOTION_BADGE_HOLD_MS)
    },
  )

  // The tick only EXPIRES the pill (the deadline above shows it immediately),
  // so half a second of granularity costs nothing.
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 500)
    return () => clearInterval(t)
  }, [])

  if (playbackMotion !== undefined ? !playbackMotion : now >= until) return null
  return (
    <Placed anchor={anchor} style={{ pointerEvents: 'none' }}>
      <span
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: ov(4),
          padding: `${ov(2)} ${ov(8)}`,
          borderRadius: ov(6),
          background: 'color-mix(in srgb, var(--color-warning) 15%, transparent)',
          color: 'var(--color-warning)',
          fontSize: ov(11),
          fontWeight: 700,
          fontFamily: 'system-ui, sans-serif',
          whiteSpace: 'nowrap',
        }}
      >
        <span style={{ width: ov(7), height: ov(7), borderRadius: ov(4), background: 'var(--color-warning)' }} />
        Motion
      </span>
    </Placed>
  )
}

// ── Audio meter ──────────────────────────────────────────────────────────────

export function TileAudioMeter({
  deviceId,
  anchor,
  playbackDbfs,
  onPress,
}: {
  readonly deviceId: number
  readonly anchor: OverlayAnchor
  /** Recorded playback: the level at the embed's playhead. Present (even
   *  `null`) = draw this, not the live feed. */
  readonly playbackDbfs?: number | null
  /** A tap on the meter. The client owns the placement picker, so the page
   *  only reports the tap; absent = the meter is read-only. */
  readonly onPress?: () => void
}) {
  const [liveDbfs, setDbfs] = useState<number | null>(null)
  const dbfs = playbackDbfs !== undefined ? playbackDbfs : liveDbfs

  useLiveEvent<PipelineAudioInferenceResultPayload>(
    EventCategory.PipelineAudioInferenceResult,
    (evt) => {
      const p = evt.data
      if (!p || p.deviceId !== deviceId) return
      setDbfs(p.frame.level?.dbfs ?? null)
    },
  )

  const level = dbfsToLevel(dbfs)
  const orientation = meterOrientation(anchor)
  if (orientation === null) return null
  const horizontal = orientation === 'horizontal'
  const vertical = orientation === 'vertical'
  return (
    <Placed
      anchor={anchor}
      style={{ pointerEvents: onPress ? 'auto' : 'none', cursor: onPress ? 'pointer' : undefined }}
      onClick={onPress}
      data-testid="tile-audio-meter"
    >
      <span
        className="cs-chip"
        style={{
          display: 'flex',
          flexDirection: vertical ? 'column' : 'row',
          alignItems: vertical ? 'center' : horizontal ? 'center' : 'flex-end',
          gap: ov(vertical || horizontal ? 4 : 3),
          padding: horizontal || vertical ? `${ov(4)} ${ov(8)}` : `${ov(3)} ${ov(6)}`,
          borderRadius: ov(8),
        }}
      >
        {/* The frame is always drawn, even in silence: a meter that disappears
            when quiet is indistinguishable from one that stopped working.
            Geometry is the viewer's `audio-level` ladder — same bars, same
            order, same size at every anchor. */}
        {meterRenderOrder(orientation).map((logicalIndex) => {
          const lit = logicalIndex < level
          const size = meterSegmentSize(orientation, logicalIndex)
          return (
            <span
              key={logicalIndex}
              style={{
                width: ov(size.width),
                height: ov(size.height),
                borderRadius: ov(2),
                background: lit ? audioLevelColor(logicalIndex) : 'var(--color-foreground-disabled)',
                opacity: lit ? 1 : 0.35,
              }}
            />
          )
        })}
      </span>
    </Placed>
  )
}

// ── Occupancy ────────────────────────────────────────────────────────────────

function queryCurrentSnapshot(client: unknown, deviceId: number): Promise<unknown> | null {
  if (typeof client !== 'object' || client === null) return null
  const router = Reflect.get(client, 'zoneAnalytics')
  if (typeof router !== 'object' || router === null) return null
  const method = Reflect.get(router, 'getCurrentSnapshot')
  if (typeof method !== 'object' || method === null) return null
  const query = Reflect.get(method, 'query')
  if (typeof query !== 'function') return null
  const result: unknown = query.call(method, { deviceId })
  return result instanceof Promise ? result : Promise.resolve(result)
}

export function TileOccupancy({
  system,
  deviceId,
  anchor,
  playbackCounts,
}: {
  readonly system: System
  readonly deviceId: number
  readonly anchor: OverlayAnchor
  /** Recorded playback: the counts at the embed's playhead; present = draw
   *  these (no stationary set is stored, so none is drawn), not the live feed. */
  readonly playbackCounts?: readonly TileOccupancyCount[]
}) {
  const [liveCounts, setCounts] = useState<readonly TileOccupancyCount[]>([])
  const [liveParked, setParked] = useState(0)
  const counts = playbackCounts !== undefined ? playbackCounts : liveCounts
  const parked = playbackCounts !== undefined ? 0 : liveParked
  const palette = usePaletteView()

  useEffect(() => {
    let cancelled = false
    const pending = queryCurrentSnapshot(system.trpcClient, deviceId)
    // A hub without the cap is not an error here — it is a camera with no
    // occupancy, which draws nothing.
    if (pending === null) return
    void pending
      .then((raw) => {
        if (cancelled) return
        setCounts(parseOccupancyCounts(raw))
        setParked(parseStationaryCount(raw))
      })
      .catch(() => {
        if (cancelled) return
        setCounts([])
        setParked(0)
      })
    return () => {
      cancelled = true
    }
  }, [system, deviceId])

  useLiveEvent<Record<string, unknown>>(EventCategory.ZoneAnalyticsOccupancyChanged, (evt) => {
    const data = evt.data
    if (data.deviceId !== deviceId) return
    setCounts(parseOccupancyCounts(data))
    setParked(parseStationaryCount(data))
  })

  const WALL = THEME.dark
  const chips = occupancyChips(counts, parked)
  if (chips.length === 0) return null
  // The SAME strip as the viewer's `OccupancyBadge`: glyph + count chips, the
  // overflow, then the parked set — structure and metrics from `shared/`.
  const chipStyle = {
    display: 'inline-flex',
    alignItems: 'center',
    gap: ov(CHIP.gap),
    padding: `${ov(CHIP.paddingY)} ${ov(CHIP.paddingX)}`,
    borderRadius: ov(CHIP.radius),
    fontSize: ov(CHIP.fontSize),
    fontWeight: 700,
    fontVariantNumeric: 'tabular-nums',
    fontFamily: 'system-ui, sans-serif',
    whiteSpace: 'nowrap',
    // The strip's colours are token ROLES shared with the viewer's chip.
    background: withAlpha(WALL[ROLE.background], OCCUPANCY_CHIP_ALPHA),
    color: WALL[ROLE.count],
    border: 'none',
  } as const
  return (
    <Placed anchor={anchor} style={{ gap: ov(CHIP.gap), pointerEvents: 'none' }}>
      {chips.map((chip) => {
        if (chip.kind === 'class') {
          const Glyph = resolveEventKindIcon(chip.className)
          return (
            <span key={chip.className} className="cs-chip" style={chipStyle}>
              <Glyph size={ov(CHIP.glyph)} color={paintKind(palette, chip.className)} />
              {chip.count}
            </span>
          )
        }
        if (chip.kind === 'extra') {
          return (
            <span key="extra" className="cs-chip" style={{ ...chipStyle, color: WALL[ROLE.extra] }}>
              {`+${chip.count}`}
            </span>
          )
        }
        return (
          <span key="parked" className="cs-chip" style={{ ...chipStyle, color: WALL[ROLE.parked] }}>
            <CircleParking size={ov(CHIP.glyph)} color={WALL[ROLE.parked]} />
            {chip.count}
          </span>
        )
      })}
    </Placed>
  )
}

// ── Stream read-out ──────────────────────────────────────────────────────────

/**
 * The tile's stream read-out.
 *
 * Reads the `<video>` element inside the player rather than the peer: the
 * `RTCPeerConnection` lives in `CameraStreamPlayer` and is not exposed, exactly
 * as it is not on the app's WebView player — so this is the same
 * `source: 'playback'` set the single-camera view falls back to. One line, not
 * a panel: on a wall a tile is 200-600pt wide and a stats card would cover the
 * picture it describes.
 */
/** Where a tile drew the read-out before it could be placed — and still does
 *  for a host that does not say (`statsAt` absent). */
export const TILE_STATS_DEFAULT_ANCHOR: OverlayAnchor = STATS_DEFAULT_ANCHOR

interface TileStatsProps {
  readonly containerRef: { current: HTMLElement | null }
  readonly anchor: OverlayAnchor
}

export function TileStats({ containerRef, anchor }: TileStatsProps) {
  const [stats, setStats] = useState<TilePlaybackStats | null>(null)
  const previous = useRef<{ frames: number; at: number } | null>(null)

  useEffect(() => {
    const sample = (): void => {
      const video = containerRef.current?.querySelector('video')
      if (!video) {
        setStats(null)
        return
      }
      const quality =
        typeof video.getVideoPlaybackQuality === 'function' ? video.getVideoPlaybackQuality() : null
      const frames = quality?.totalVideoFrames ?? 0
      const now = Date.now()
      const prev = previous.current
      previous.current = { frames, at: now }
      setStats({
        resolution: video.videoWidth > 0 ? `${video.videoWidth}x${video.videoHeight}` : '—',
        fps: prev === null ? 0 : framesPerSecond(prev.frames, frames, now - prev.at),
        dropped: quality?.droppedVideoFrames ?? 0,
      })
    }
    sample()
    const iv = setInterval(sample, STATS_POLL_MS)
    return () => {
      clearInterval(iv)
      previous.current = null
    }
  }, [containerRef])

  return (
    <Placed anchor={anchor} style={{ pointerEvents: 'none' }}>
      <div
        className="cs-chip"
        style={{
          maxWidth: '100%',
          padding: `${ov(2)} ${ov(6)}`,
          borderRadius: ov(6),
          fontSize: ov(10),
          fontWeight: 600,
          fontFamily: 'system-ui, sans-serif',
          whiteSpace: 'nowrap',
          overflow: 'hidden',
          textOverflow: 'ellipsis',
          pointerEvents: 'none',
        }}
      >
        {statsLine(stats)}
      </div>
    </Placed>
  )
}

// ── Live viewers ─────────────────────────────────────────────────────────────

/** One shared poller per hub connection: every tile that placed the indicator
 *  reads the same answer, so a twelve-tile wall is one request per poll. */
const pollers = new WeakMap<System, LiveViewersPoller>()

function pollerFor(system: System): LiveViewersPoller {
  const existing = pollers.get(system)
  if (existing) return existing
  const created = new LiveViewersPoller({
    fetchCounts: () => queryLiveViewerCounts(system.trpcClient),
    setInterval: (fn, ms) => setInterval(fn, ms),
    clearInterval: (handle) => {
      if (handle !== null && handle !== undefined) clearInterval(handle as ReturnType<typeof setInterval>)
    },
  })
  pollers.set(system, created)
  return created
}

/** This camera's live viewer count, or `null` while it is unknown. */
export function useTileViewers(system: System, deviceId: number): number | null {
  const poller = pollerFor(system)
  const counts = useSyncExternalStore(poller.subscribe, poller.getSnapshot)
  return viewersFor(counts, deviceId)
}

/**
 * The tile's live-viewers pill: an eye and the number, absent while nobody
 * watches and while the count is unknown (an unanswered question is not "0").
 */
export function TileViewers({
  system,
  deviceId,
  anchor,
}: {
  readonly system: System
  readonly deviceId: number
  readonly anchor: OverlayAnchor
}) {
  const viewers = useTileViewers(system, deviceId)
  if (viewers === null || viewers < 1) return null
  return (
    <Placed anchor={anchor} style={{ pointerEvents: 'none' }} data-testid="tile-viewers">
      <span
        role="img"
        aria-label={`${viewers} watching live`}
        className="cs-chip"
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: ov(4),
          padding: `${ov(2)} ${ov(6)}`,
          borderRadius: ov(6),
          fontSize: ov(11),
          fontWeight: 700,
          fontFamily: 'system-ui, sans-serif',
          fontVariantNumeric: 'tabular-nums',
          whiteSpace: 'nowrap',
        }}
      >
        <svg
          style={{ width: ov(13), height: ov(13) }}
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M2.06 12.35a1 1 0 0 1 0-.7C3.4 8.4 7.3 5 12 5s8.6 3.4 9.94 6.65a1 1 0 0 1 0 .7C20.6 15.6 16.7 19 12 19s-8.6-3.4-9.94-6.65" />
          <circle cx="12" cy="12" r="3" />
        </svg>
        {viewers}
      </span>
    </Placed>
  )
}
