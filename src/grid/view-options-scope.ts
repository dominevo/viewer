/**
 * view-options-scope — the GROUPS of the overlay menu, and which rows each
 * context offers.
 *
 * ## One document model, two hosts
 *
 * A grid draws the single stream's whole overlay set on every tile, so the
 * grid's "Overlay" menu is the single view's sections in the `'grid'` context,
 * editing the grid's COPY of the overlay document (`GridOptions.overlay`).
 *
 * 1. WHAT is this row about? -> its {@link ViewOptionGroup}. The groups are the
 *    same in both contexts: the same header, in the same order.
 * 2. WHERE is it offered? -> {@link isRowVisible}. The one list of rows that
 *    only make sense in one context (for example the grid-only motion pill row,
 *    or the single view's recording rows).
 *
 * There is no per-cell menu any more: one setting applies to every camera, and
 * the elements unique to a camera (audio level, occupancy, viewers, stream
 * stats) show each tile's own data at the shared position.
 *
 * Pure — no React, no store (this repo has no renderer; see `docs/roadmap.md`).
 */
import {
  OVERLAY_LAYERS,
  type OverlayLayer,
} from '../components/camera/overlay/overlay-config.js'


/** Every row the per-camera view-options surface can draw. */
export const VIEW_OPTION_ROWS = [
  /** The DETECTOR's layers of the box overlay: objects, discarded, stationary.
   *  One row because they answer one question ("how much of what the detector
   *  produced do I want on the picture?") and one owner because a wall where
   *  every tile drew a different amount is a wall nobody can read. */
  'detectionLayers',
  /** The MOTION layer of the same control — changed-pixel regions. Its own row
   *  only because its OWNER differs on the wall (see `GRID_ROW_OWNER`); it is
   *  rendered as chips in the same control, never as a second selector. */
  'motionLayer',
  /** The highlight border switch AND its trigger rows — one section. */
  'highlightBorder',
  /** Audio meter placement. */
  'audioMeter',
  /** Occupancy chips placement. */
  'occupancy',
  /** WebRTC/playback health read-out. */
  'stats',
  /** How many people watch this camera live right now. */
  'liveViewers',
  /** Phone / tablet battery pill (global — one device, not per camera). */
  'deviceInfo',
  /** How timeline cluster cards label their kinds (icon vs text). */
  'clusterLabel',
  /** WHICH of this camera's clip sources the clips list reads — its own
   *  recordings, or the camera's onboard storage. One at a time, per camera. */
  'clipSource',
  /** WHICH of this camera's RECORDING sources the timeline bar is painted
   *  from — ours, or the camera's own. Separate axis from `clipSource`: a
   *  camera whose clips come from the card may still be recorded by us. */
  'recordingSource',
  /** The pinned sensor readouts — this camera's live fields, or a linked
   *  device's. The open-ended, genuinely per-camera set. */
  'readouts',
  /** The per-camera function switches (D62). */
  'switches',
  /** The storage / event-store entries. */
  'management',
] as const

export type ViewOptionRow = (typeof VIEW_OPTION_ROWS)[number]

/**
 * The logical groups, in display order. Identical in every context — that is
 * the point: the context changes WHERE a row is edited, never what it is or
 * which heading it sits under.
 */
export const VIEW_OPTION_GROUPS = [
  /** Everything the analysis pipeline puts on the picture: boxes, motion, the
   *  highlight border. */
  'detection',
  /** Live read-outs of the stream itself: audio level, occupancy, stats. */
  'liveIndicators',
  /** Device values pinned to a corner — this camera's or a linked device's. */
  'sensors',
  /** Timeline chrome (cluster card labels). */
  'timeline',
  /** The per-camera function switches (D62). */
  'functions',
  /** Storage and event-store entries. */
  'management',
] as const

export type ViewOptionGroup = (typeof VIEW_OPTION_GROUPS)[number]

/** Which group each row belongs to. Total by construction. */
export const ROW_GROUP = {
  detectionLayers: 'detection',
  motionLayer: 'detection',
  highlightBorder: 'detection',
  audioMeter: 'liveIndicators',
  occupancy: 'liveIndicators',
  stats: 'liveIndicators',
  liveViewers: 'liveIndicators',
  deviceInfo: 'liveIndicators',
  clusterLabel: 'timeline',
  clipSource: 'timeline',
  recordingSource: 'timeline',
  readouts: 'sensors',
  switches: 'functions',
  management: 'management',
} as const satisfies Readonly<Record<ViewOptionRow, ViewOptionGroup>>

/**
 * The i18n key of each group's header, or `null` when the group's own component
 * already draws one (the switch group titles itself — a second header above it
 * would be the same words twice).
 */
export const GROUP_HEADER_KEY = {
  detection: 'v2.viewOptions.groupDetection',
  liveIndicators: 'v2.overlay.liveSection',
  sensors: 'v2.overlay.readoutsSection',
  timeline: 'v2.cameraMenu.timelineSection',
  functions: null,
  management: 'v2.cameraMenu.managementTitle',
} as const satisfies Readonly<Record<ViewOptionGroup, string | null>>

/** The rows of one group, in `VIEW_OPTION_ROWS` order. */
export function rowsInGroup(group: ViewOptionGroup): readonly ViewOptionRow[] {
  return VIEW_OPTION_ROWS.filter((row) => ROW_GROUP[row] === group)
}

/** Where the surface is mounted. `'single'` is the camera player's timeline
 *  panel (every row is per-camera there); `'grid'` is the grid's ONE Overlay
 *  menu, which edits the grid's own copy of the single view's overlay document
 *  for every camera on the wall. */
export type ViewOptionsContext = 'single' | 'grid'

/**
 * Does the grid's Overlay menu offer this row?
 *
 * The grid takes the single view's overlay set and draws it on every tile, so
 * the menu is that set — not a second list. A row is `false` only where a wall
 * has no counterpart: the per-camera sources (clips, recording), the pinned
 * sensor readouts (they are scoped to one camera), the function switches and the
 * storage entries are about ONE camera, and the camera detail keeps them.
 */
export const GRID_ROW_OFFERED = {
  detectionLayers: true,
  motionLayer: true,
  highlightBorder: true,
  audioMeter: true,
  occupancy: true,
  stats: true,
  liveViewers: true,
  // Phone battery is ONE value for the whole wall (and the single player).
  deviceInfo: true,
  // The grid timeline is ONE band for every camera on the wall.
  clusterLabel: true,
  clipSource: false,
  recordingSource: false,
  readouts: false,
  switches: false,
  management: false,
} as const satisfies Readonly<Record<ViewOptionRow, boolean>>

/** Should the surface draw this row in this context? The single-camera menu is
 *  complete; the grid's menu offers what a wall can draw on every tile. */
export function isRowVisible(row: ViewOptionRow, context: ViewOptionsContext): boolean {
  return context === 'single' || GRID_ROW_OFFERED[row]
}

/** The rows this context hides — the inverse of {@link isRowVisible}. */
export function hiddenRows(context: ViewOptionsContext): readonly ViewOptionRow[] {
  return VIEW_OPTION_ROWS.filter((row) => !isRowVisible(row, context))
}

/** Does this group still have a row to draw in this context? A header with no
 *  rows under it reads as a menu that failed to load. */
export function isGroupVisible(group: ViewOptionGroup, context: ViewOptionsContext): boolean {
  return rowsInGroup(group).some((row) => isRowVisible(row, context))
}

// ── The box overlay's layers, mapped onto the rows above ─────────────────────

/** Which ROW owns each {@link OverlayLayer}. */
export const LAYER_ROW = {
  motion: 'motionLayer',
  objects: 'detectionLayers',
  discarded: 'detectionLayers',
  stationary: 'detectionLayers',
} as const satisfies Readonly<Record<OverlayLayer, ViewOptionRow>>

/**
 * The layers a hosted grid tile PAINTS: the changed-pixel regions and the
 * detection boxes. The discarded and the parked-object boxes need per-frame
 * feeds the embed tile does not subscribe to, so the grid menu does not offer
 * them — a chip nothing paints is a dead control.
 */
export const GRID_PAINTED_LAYERS: readonly OverlayLayer[] = ['motion', 'objects']

/** The layers the surface offers in this context, in display order: all four in
 *  the single view, the ones a tile paints in the grid. */
export function visibleLayers(context: ViewOptionsContext): readonly OverlayLayer[] {
  return OVERLAY_LAYERS.filter(
    (layer) =>
      isRowVisible(LAYER_ROW[layer], context) &&
      (context === 'single' || GRID_PAINTED_LAYERS.includes(layer)),
  )
}
