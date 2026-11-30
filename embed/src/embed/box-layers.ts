/**
 * box-layers — which picture overlays the embed draws, and from what.
 *
 * The four picture layers (`motion`, `objects`, `stationary`, `discarded`) are
 * the app's own vocabulary (`overlay-config`). The client names WHICH layers are
 * on (the overlay config's `layers`, or — for a wall that has only the bar's two
 * switches — `showBoxes` / `showMotion`); this module decides which of them the
 * current picture can actually draw, and where their data comes from:
 *
 *  - LIVE edge, playing: every layer, each from its own hub feed;
 *  - LIVE edge, held (paused): nothing — the frame under the boxes is a still;
 *  - RECORDED playback with a known range: `motion` and `objects`, from the
 *    shared source's frame at the embed's clock (`frameAt`). Parked objects and
 *    the discarded ghosts are live facts and have no stored form;
 *  - RECORDED playback whose range is unknown: nothing. Unknown coverage is
 *    never "no detections" (D315) — an empty box set would assert a quiet scene
 *    the hub never said.
 *
 * Pure — no React, no hub.
 */
import { OVERLAY_LAYERS, type OverlayLayer } from '../../../src/components/camera/overlay/overlay-config'
import type { DetectionBox } from '../../../src/data/detection-feed'
import type { MotionRegionBox, PlaybackOverlayFrame } from '../../../src/playback-overlay/playback-overlay-source'
import { discardReasonKey } from '../../../src/data/discarded-feed'
import type { TileLabels } from './tile-labels'
import type { TileMotionBox } from './tile-overlays'

/** Where a picture's boxes come from right now. */
export type BoxSource = 'live' | 'playback' | 'none'

/** The wall bar's two switches, for a tile whose camera carries no layer set. */
export interface WallBoxSwitches {
  readonly showBoxes?: boolean
  readonly showMotion?: boolean
}

/**
 * The layers the client switched on. A configured set wins (a name this build
 * does not know is dropped, and the result is in display order whatever order
 * it arrived in); with none, the wall's switches map to `objects` / `motion`.
 */
export function effectiveLayers(
  configured: readonly string[] | undefined,
  wall: WallBoxSwitches = {},
): readonly OverlayLayer[] {
  if (configured !== undefined) return OVERLAY_LAYERS.filter((layer) => configured.includes(layer))
  return OVERLAY_LAYERS.filter(
    (layer) => (layer === 'objects' && wall.showBoxes === true) || (layer === 'motion' && wall.showMotion === true),
  )
}

/** Live while playing, the stored frame in recorded playback, nothing otherwise. */
export function boxSource(playback: PlaybackOverlayFrame | undefined, livePaused: boolean): BoxSource {
  if (playback !== undefined) return playback.availability === 'known' ? 'playback' : 'none'
  return livePaused ? 'none' : 'live'
}

/** The stored frame carries no parked set and no model diagnostics. */
const PLAYBACK_LAYERS: readonly OverlayLayer[] = ['motion', 'objects']

/** The switched-on layers this source can draw. */
export function drawnLayers(layers: readonly OverlayLayer[], source: BoxSource): readonly OverlayLayer[] {
  if (source === 'none') return []
  if (source === 'live') return layers
  return layers.filter((layer) => PLAYBACK_LAYERS.includes(layer))
}

const NO_BOXES: readonly DetectionBox[] = []
const NO_REGIONS: readonly TileMotionBox[] = []

/** The detection boxes of a recorded frame — none for an unknown range. */
export function playbackBoxes(frame: PlaybackOverlayFrame): readonly DetectionBox[] {
  return frame.availability === 'known' ? frame.boxes : NO_BOXES
}

/** The stored motion regions of a recorded frame, as the passed-the-bar kind
 *  (a stored region is one the detector kept) — none for an unknown range. */
export function playbackRegions(frame: PlaybackOverlayFrame): readonly TileMotionBox[] {
  if (frame.availability !== 'known' || frame.motionRegions.length === 0) return NO_REGIONS
  return frame.motionRegions.map((r: MotionRegionBox): TileMotionBox => ({ ...r, filtered: true }))
}

/** The page label behind each of the app's drop-reason keys. */
const DISCARD_REASON_LABELS: Readonly<Record<string, keyof TileLabels>> = {
  'v2.overlay.reasonThreshold': 'reasonThreshold',
  'v2.overlay.reasonFullFrame': 'reasonFullFrame',
  'v2.overlay.reasonNms': 'reasonNms',
  'v2.overlay.reasonClassFilter': 'reasonClassFilter',
  'v2.overlay.reasonZoneGate': 'reasonZoneGate',
}

/**
 * The words for why a box was dropped: the injected label of a code the app
 * knows (the app's own `discardReasonKey` decides which), else the raw code
 * verbatim — an unknown code is shown, never mislabelled.
 */
export function discardReasonText(reason: string, labels: TileLabels): string {
  const key = discardReasonKey(reason)
  const labelKey = key === null ? undefined : DISCARD_REASON_LABELS[key]
  return labelKey === undefined ? reason : labels[labelKey]
}
