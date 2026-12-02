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
  formatAudioMeterLabel,
  AUDIO_METER_LABEL,
  framesPerSecond,
  meterOrientation,
  meterRenderOrder,
  meterSegmentSize,
  parseOccupancyCounts,
  parseStationaryCount,
  statsLine,
  type OverlayAnchor,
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
import { queryCurrentSnapshot } from '../embed/trpc-query'

/** Motion pill linger after the falling edge (the wall's tiles are scanned, not
 *  stared at; a pill that blinks off instantly is a pill nobody sees). */
const MOTION_BADGE_HOLD_MS = 3000
/** Stats sample cadence — one playback-quality read per second. */
const STATS_POLL_MS = 1000
/** Polls without a <video> before the last good read-out is dimmed. */
const STATS_STALE_POLLS = 3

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
        {/* The bars sit in their own box; the number is laid over it (absolute,
            centred), so the text never changes the chip's size. The frame is
            always drawn, even in silence: a meter that disappears when quiet is
            indistinguishable from one that stopped working. Geometry is the
            viewer's `audio-level` ladder — same bars, same order, same size at
            every anchor. */}
        <span
          style={{
            position: 'relative',
            display: 'flex',
            flexDirection: vertical ? 'column' : 'row',
            alignItems: vertical || horizontal ? 'center' : 'flex-end',
            gap: ov(vertical || horizontal ? 4 : 3),
          }}
        >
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
          <span
            data-testid="tile-audio-meter-value"
            style={{
              position: 'absolute',
              inset: 0,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              overflow: 'hidden',
              pointerEvents: 'none',
              whiteSpace: 'nowrap',
            }}
          >
            {/* The capsule gives the number its own dark ground, so it reads over
                lit bars of any colour (planning#862). */}
            <span
              style={{
                padding: `0 ${ov(AUDIO_METER_LABEL.padX)}`,
                borderRadius: ov(999),
                background: 'color-mix(in srgb, var(--color-background) 85%, transparent)',
                fontSize: ov(AUDIO_METER_LABEL.fontSize),
                lineHeight: 1.2,
                fontWeight: 700,
                fontVariantNumeric: 'tabular-nums',
                fontFamily: 'system-ui, sans-serif',
                color: 'var(--color-foreground)',
              }}
            >
              {formatAudioMeterLabel(dbfs)}
            </span>
          </span>
        </span>
      </span>
    </Placed>
  )
}

// ── Occupancy ────────────────────────────────────────────────────────────────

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
  // True once the hub has answered for this camera (read or live event): only
  // an answered empty scene states "P 0"; an unanswered one draws nothing.
  const [liveAnswered, setAnswered] = useState(false)
  const counts = playbackCounts !== undefined ? playbackCounts : liveCounts
  const parked = playbackCounts !== undefined ? 0 : liveParked
  // Live only: recorded playback never states "P 0" (known range or not).
  const answered = playbackCounts === undefined && liveAnswered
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
        // A resolved null/undefined is the hub saying nothing, not an empty scene.
        if (raw === null || raw === undefined) return
        setCounts(parseOccupancyCounts(raw))
        setParked(parseStationaryCount(raw))
        setAnswered(true)
      })
      .catch((err: unknown) => {
        // A failed read says nothing about the scene: keep what is drawn (the
        // live event keeps it fresh) and leave a trace — never an empty answer.
        console.warn(`[overlay] zoneAnalytics.getCurrentSnapshot failed for device ${deviceId}`, err)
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
    setAnswered(true)
  })

  const WALL = THEME.dark
  const chips = occupancyChips(counts, parked, answered)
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
  // Consecutive polls with no <video>: a short gap keeps the last good line, a
  // longer one dims it (same 0.35 the audio meter gives an unlit segment).
  const [stale, setStale] = useState(false)
  const misses = useRef(0)

  useEffect(() => {
    const sample = (): void => {
      const video = containerRef.current?.querySelector('video')
      if (!video) {
        // A video that is momentarily absent (a player swap, a reconnect) says
        // nothing about the stream: keep the last good line and restart the fps
        // window, never blank a read-out that was working.
        previous.current = null
        misses.current += 1
        if (misses.current >= STATS_STALE_POLLS) setStale(true)
        return
      }
      misses.current = 0
      setStale(false)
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
          opacity: stale ? 0.35 : 1,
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
