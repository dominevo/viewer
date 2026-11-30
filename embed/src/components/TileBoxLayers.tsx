/**
 * TileBoxLayers — the picture overlays of one camera: the motion regions, the
 * detection boxes, the parked objects and the pipeline's discarded boxes. THE
 * component of the embed for them, mounted by BOTH `EmbedPlayerPage` (the
 * single view) and `GridTilePlayer` (a wall tile), so one config draws the same
 * boxes in both. The native app only says WHICH layers are on (the overlay
 * config's `layers`, or the wall bar's two switches) and the words; the page
 * reads the hub itself.
 *
 * ## Where the data comes from
 *
 * `embed/box-layers` decides per picture: the live feeds (`box-feeds`) on the
 * live edge, the shared playback source's frame at the embed's own clock in
 * recorded playback (`frameAt` — the app's pure `src/playback-overlay`), and
 * nothing when the range is unknown or the live edge is held.
 *
 * ## Where the boxes go
 *
 * Boxes are normalised to the FRAME, so they are placed on the PICTURE inside
 * this layer's box (`pictureRectIn` / `placeNormalizedBox`, the app's own
 * maths) — never on the bands a letterboxed stream leaves. The layer sits
 * INSIDE the zoomable surface of a tile, so it follows the video's own zoom and
 * pan; `aspect` is the decoded stream's shape (`use-video-aspect`).
 *
 * Non-interactive: it never steals a tap from the picture beneath.
 */
import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactElement } from 'react'
import type { System } from '@dominevo/sdk'
import type { TileOverlayConfig } from '../embed/embed-grid-config'
import {
  boxSource,
  discardReasonText,
  drawnLayers,
  effectiveLayers,
  playbackBoxes,
  playbackRegions,
  type WallBoxSwitches,
} from '../embed/box-layers'
import { fillLabel, type TileLabels } from '../embed/tile-labels'
import { regionAlpha, type TileMotionBox } from '../embed/tile-overlays'
import { pictureRectIn, placeNormalizedBox } from '../../../src/components/camera/overlay/picture-box'
import type { Rect } from '../../../src/components/camera/overlay/overlay-size'
import type { OverlayLayer } from '../../../src/components/camera/overlay/overlay-config'
import type { PlaybackOverlayFrame } from '../../../src/playback-overlay/playback-overlay-source'
import type { DetectionBox } from '../../../src/data/detection-feed'
import { filterRelevantDiscards } from '../../../src/data/discarded-feed'
import { kindLabelFor } from '../../../shared/events/events-taxonomy'
import { paintKind, usePaletteView } from '../../../shared/palette'
import { THEME, RADIUS, withAlpha } from '../../../src/theme/tokens'
import { useLiveDetections, useLiveDiscarded, useLiveMotionRegions, useLiveStationary } from './box-feeds'

/** A picture sits on black in both themes, so its overlays use the dark roles. */
const ON_PICTURE = THEME.dark
const STATIONARY_WASH_ALPHA = 0.08
const LABEL_STYLE: CSSProperties = {
  position: 'absolute',
  padding: '1px 5px',
  borderRadius: RADIUS.sm,
  fontFamily: 'system-ui, sans-serif',
  fontWeight: 700,
  lineHeight: '14px',
  whiteSpace: 'nowrap',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
}

export interface TileBoxLayersProps {
  readonly system: System
  readonly deviceId: number
  /** This camera's overlay config: its `layers` and `kindLabels`. */
  readonly overlay?: TileOverlayConfig
  /** The wall bar's switches, for a camera whose overlay names no layers. */
  readonly wall?: WallBoxSwitches
  /** Recorded playback: the shared source's frame at the playhead. Absent = live. */
  readonly playback?: PlaybackOverlayFrame
  /** The LIVE edge is held: no boxes over a still. */
  readonly livePaused?: boolean
  /** The decoded stream's aspect (`use-video-aspect`). */
  readonly aspect: number
  readonly labels: TileLabels
  /** The grid's kind dictionary, for a tile whose overlay carries none. */
  readonly kindLabels?: Readonly<Record<string, string>>
}

interface Size {
  readonly width: number
  readonly height: number
}

function useElementSize(ref: { readonly current: HTMLElement | null }, active: boolean): Size {
  const [size, setSize] = useState<Size>({ width: 0, height: 0 })
  useEffect(() => {
    const el = ref.current
    if (!active || el === null) return
    const read = (): void => {
      const next = { width: el.offsetWidth, height: el.offsetHeight }
      setSize((prev) => (prev.width === next.width && prev.height === next.height ? prev : next))
    }
    read()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(read)
    observer.observe(el)
    return () => observer.disconnect()
  }, [ref, active])
  return size
}

function pct(score: number): string {
  return `${Math.round(score * 100)}%`
}

// ── Presentational layers ────────────────────────────────────────────────────

/** A normalised rect placed on the picture, in pixels of the layer. */
function place(box: { readonly x1: number; readonly y1: number; readonly x2: number; readonly y2: number }, picture: Rect): Rect | null {
  const at = placeNormalizedBox(box, picture)
  return at.width > 0 && at.height > 0 ? at : null
}

function Tag({ at, picture, color, text, top = 18, fontSize = 10, ink }: {
  readonly at: Rect
  readonly picture: Rect
  readonly color: string
  readonly text: string
  readonly top?: number
  readonly fontSize?: number
  readonly ink: string
}): ReactElement {
  // The tag is a sibling of the box, not its child: a child's width is clamped
  // to the box, so a narrow detection would ellipsize its own name. At the
  // layer level the only bound is the picture's right edge.
  return (
    <div
      data-testid="box-tag"
      style={{
        ...LABEL_STYLE,
        left: at.x,
        top: Math.max(0, at.y - top),
        maxWidth: Math.max(24, picture.x + picture.width - at.x),
        background: color,
        color: ink,
        fontSize,
      }}
    >
      {text}
    </div>
  )
}

function MotionRegions({ regions, picture }: { readonly regions: readonly TileMotionBox[]; readonly picture: Rect }): ReactElement {
  return (
    <>
      {regions.map((r, i) => {
        const at = place({ x1: r.x, y1: r.y, x2: r.x + r.w, y2: r.y + r.h }, picture)
        if (at === null) return null
        return (
          <div
            data-testid="motion-region"
            // A region has no identity across frames; its geometry is the key.
            key={`${r.filtered ? 'f' : 'r'}:${r.x}:${r.y}:${r.w}:${r.h}:${i}`}
            style={{
              position: 'absolute',
              left: at.x,
              top: at.y,
              width: at.width,
              height: at.height,
              borderRadius: 2,
              boxSizing: 'border-box',
              ...(r.filtered
                ? {
                    border: `2px dashed ${ON_PICTURE.warning}`,
                    background: withAlpha(ON_PICTURE.warning, regionAlpha(r.pixelCount)),
                  }
                : { border: `1px dashed ${ON_PICTURE.onPicture}`, opacity: 0.7 }),
            }}
          />
        )
      })}
    </>
  )
}

function ObjectBoxes({ boxes, picture, resolve }: {
  readonly boxes: readonly DetectionBox[]
  readonly picture: Rect
  readonly resolve: (kind: string) => string
}): ReactElement {
  const palette = usePaletteView()
  return (
    <>
      {boxes.map((box, i) => {
        const at = place(box, picture)
        if (at === null) return null
        const color = paintKind(palette, box.label)
        // A stored position without a score names the class only; a live 0 stays "0%".
        const score = box.noScore === true ? '' : ` ${pct(box.score)}`
        // `name` is an enrichment value (identity / plate) and is shown verbatim.
        const text = `${box.name ?? resolve(box.label)}${score}`
        return (
          // No tracking id on a frame; the index keeps keys stable within one.
          <div key={`${box.label}-${i}`}>
            <div
              data-testid="detection-box"
              style={{
                position: 'absolute',
                left: at.x,
                top: at.y,
                width: at.width,
                height: at.height,
                boxSizing: 'border-box',
                borderRadius: RADIUS.sm,
                border: box.detail ? `1px dashed ${color}` : `2px solid ${color}`,
              }}
            />
            <Tag at={at} picture={picture} color={color} text={text} ink={ON_PICTURE.onPicture} />
          </div>
        )
      })}
    </>
  )
}

function StationaryBoxes({ system, deviceId, picture, resolve, labels }: {
  readonly system: System
  readonly deviceId: number
  readonly picture: Rect
  readonly resolve: (kind: string) => string
  readonly labels: TileLabels
}): ReactElement {
  const { objects, at: arrivedAt } = useLiveStationary(system, deviceId)
  return (
    <>
      {objects.map((obj) => {
        const at = place(obj, picture)
        if (at === null) return null
        // Measured against the snapshot's arrival, not the clock at render.
        const minutes = Math.max(0, Math.round((arrivedAt - obj.becameStationaryAt) / 60_000))
        // `label` is the server's already-collapsed enrichment value (verbatim);
        // only the class fallback is taxonomy.
        const text = `${obj.label ?? resolve(obj.className)} · ${fillLabel(labels.stationaryFor, { min: minutes })}`
        return (
          <div key={`stationary-${obj.id}`}>
            <div
              data-testid="stationary-box"
              style={{
                position: 'absolute',
                left: at.x,
                top: at.y,
                width: at.width,
                height: at.height,
                boxSizing: 'border-box',
                borderRadius: RADIUS.sm,
                border: `2px dashed ${ON_PICTURE.stationary}`,
                background: withAlpha(ON_PICTURE.stationary, STATIONARY_WASH_ALPHA),
              }}
            />
            <Tag at={at} picture={picture} color={ON_PICTURE.stationary} text={text} ink={ON_PICTURE.onPicture} />
          </div>
        )
      })}
    </>
  )
}

function DiscardedBoxes({ deviceId, picture, resolve, labels }: {
  readonly deviceId: number
  readonly picture: Rect
  readonly resolve: (kind: string) => string
  readonly labels: TileLabels
}): ReactElement {
  const { boxes, trace } = useLiveDiscarded(deviceId)
  // The pill counts the whole feed; the picture draws only the near misses.
  const drawn = useMemo(() => filterRelevantDiscards(boxes), [boxes])
  const offTopic = boxes.length - drawn.length
  const hidden = trace ? Math.max(0, trace.modelSaw - trace.kept) : 0
  return (
    <>
      {drawn.map((box, i) => {
        const at = place(box, picture)
        if (at === null) return null
        const label = `${resolve(box.label)} ${pct(box.score)}`
        const text = box.reason !== undefined ? `${label} · ${discardReasonText(box.reason, labels)}` : label
        return (
          <div key={`${box.label}-${i}`}>
            <div
              data-testid="discarded-box"
              style={{
                position: 'absolute',
                left: at.x,
                top: at.y,
                width: at.width,
                height: at.height,
                boxSizing: 'border-box',
                borderRadius: RADIUS.sm,
                border: `1px dashed ${ON_PICTURE.danger}`,
              }}
            />
            <Tag
              at={at}
              picture={picture}
              color={withAlpha(ON_PICTURE.dangerFill, 0.55)}
              text={text}
              top={16}
              fontSize={9}
              ink={ON_PICTURE.dangerOn}
            />
          </div>
        )
      })}
      {trace !== null ? (
        <div style={{ position: 'absolute', bottom: 8, left: 0, right: 0, display: 'flex', justifyContent: 'center' }}>
          <div
            data-testid="discarded-pill"
            style={{
              display: 'flex',
              alignItems: 'center',
              padding: '3px 8px',
              borderRadius: 999,
              border: `1px solid ${ON_PICTURE.danger}`,
              background: withAlpha(ON_PICTURE.background, 0.55),
              color: ON_PICTURE.foreground,
              fontSize: 10,
              fontWeight: 600,
              fontFamily: 'system-ui, sans-serif',
            }}
          >
            {trace.shedReason !== undefined
              ? fillLabel(labels.diagShed, { reason: trace.shedReason })
              : fillLabel(labels.diagCounts, { saw: trace.modelSaw, kept: trace.kept })}
            {hidden > 0 && trace.shedReason === undefined ? (
              <span style={{ color: ON_PICTURE.danger }}>{` · ${fillLabel(labels.diagHidden, { hidden })}`}</span>
            ) : null}
            {offTopic > 0 && trace.shedReason === undefined ? ` · ${fillLabel(labels.diagOffTopic, { offTopic })}` : null}
          </div>
        </div>
      ) : null}
    </>
  )
}

// ── Sources: one tiny component per live feed, mounted only while drawn ──────

function LiveMotion({ deviceId, picture }: { readonly deviceId: number; readonly picture: Rect }): ReactElement {
  return <MotionRegions regions={useLiveMotionRegions(deviceId)} picture={picture} />
}

function LiveObjects({ deviceId, picture, resolve }: { readonly deviceId: number; readonly picture: Rect; readonly resolve: (kind: string) => string }): ReactElement {
  return <ObjectBoxes boxes={useLiveDetections(deviceId)} picture={picture} resolve={resolve} />
}

// ── The component ────────────────────────────────────────────────────────────

export function TileBoxLayers({ system, deviceId, overlay, wall, playback, livePaused = false, aspect, labels, kindLabels }: TileBoxLayersProps): ReactElement | null {
  const source = boxSource(playback, livePaused)
  const layers = drawnLayers(effectiveLayers(overlay?.layers, wall), source)
  const rootRef = useRef<HTMLDivElement | null>(null)
  const size = useElementSize(rootRef, layers.length > 0)
  const picture = pictureRectIn(size, aspect)
  const kindMap = useMemo(() => new Map(Object.entries(overlay?.kindLabels ?? kindLabels ?? {})), [overlay?.kindLabels, kindLabels])
  const resolve = useMemo(() => (kind: string): string => kindLabelFor(kind, kindMap), [kindMap])
  if (layers.length === 0) return null

  const has = (layer: OverlayLayer): boolean => layers.includes(layer)
  const measured = size.width > 0 && size.height > 0
  return (
    <div
      ref={rootRef}
      data-testid="tile-box-layers"
      style={{ position: 'absolute', inset: 0, overflow: 'hidden', pointerEvents: 'none' }}
    >
      {measured ? (
        <>
          {/* Bottom to top: where it moved, what it is, what is parked, what was dropped. */}
          {has('motion') ? (
            source === 'playback' && playback !== undefined ? (
              <MotionRegions regions={playbackRegions(playback)} picture={picture} />
            ) : (
              <LiveMotion deviceId={deviceId} picture={picture} />
            )
          ) : null}
          {has('objects') ? (
            source === 'playback' && playback !== undefined ? (
              <ObjectBoxes boxes={playbackBoxes(playback)} picture={picture} resolve={resolve} />
            ) : (
              <LiveObjects deviceId={deviceId} picture={picture} resolve={resolve} />
            )
          ) : null}
          {has('stationary') ? (
            <StationaryBoxes system={system} deviceId={deviceId} picture={picture} resolve={resolve} labels={labels} />
          ) : null}
          {has('discarded') ? (
            <DiscardedBoxes deviceId={deviceId} picture={picture} resolve={resolve} labels={labels} />
          ) : null}
        </>
      ) : null}
    </div>
  )
}
