/**
 * Builder for the grid-embed page config injected as `window.__DOMINEVO_GRID__`.
 *
 * The shape MUST match the server's `embed-grid-config` zod schema (hosted by the
 * stream-broker addon): `{ serverUrl, token, devices, layout, quality, showName,
 * showBadges, muted, paused }`. Pure — unit-tested in isolation.
 */
import type { GridQuality, GridLayout, ResolvedGridOptions, GridHighlightSettings } from '../store/grid-store.js'
import type { HighlightAppearance } from '../store/settings-store.js'
import { DEFAULT_OVERLAY_SIZE, type OverlaySize } from '../components/camera/overlay/overlay-size.js'
import {
  SIZED_OVERLAYS,
  readoutsForCamera,
  sizeStepOf,
  type FadeableOverlay,
  type OverlayConfig,
  type OverlayLayer,
  type OverlayReadout,
} from '../components/camera/overlay/overlay-config.js'
import type { OverlayAnchor, OverlayPosition } from '../components/camera/overlay/overlay-position.js'
import { highlightBorderEnabled } from '../components/camera/overlay/highlight-border.js'
import type { GridCellSpan } from './embed-messages.js'
import type { TileLabelsEmbedConfig } from './tile-labels.js'

/** Highlight config as injected into the embed: the per-grid settings plus the
 *  bar's master `enabled` toggle and the global appearance (color/thickness).
 *  Mirrors the server `gridHighlightSchema`. */
export interface GridHighlightEmbedConfig extends GridHighlightSettings {
  readonly enabled: boolean
  readonly appearance?: HighlightAppearance
  /** Motion-highlight linger, seconds (global `grid.motionHoldSec`). Forwarded
   *  so the server embed can keep the motion border lit this long after motion
   *  stops. NOTE: the server's `use-tile-highlight` does not yet honor a motion
   *  hold (motion clears immediately there) — consuming this is a server
   *  follow-up; the native grid tile already lingers via `useMotionHighlight`. */
  readonly motionHoldSec?: number
}

/** The border's lingers — seconds each trigger stays lit after it stops. */
export interface HighlightHolds {
  readonly audioHoldSec: number
  readonly detectionHoldSec: number
  readonly motionHoldSec: number
}

/**
 * The highlight config the embed is told — ONE decision for the single camera
 * player and every grid tile. `enabled` is derived from the triggers (the border
 * is on when any trigger is; planning#749): there is no master switch and the
 * border does not depend on the motion layer.
 */
export function buildHighlightEmbedConfig(
  triggers: GridHighlightSettings,
  appearance: HighlightAppearance,
  holds: HighlightHolds,
): GridHighlightEmbedConfig {
  return {
    enabled: highlightBorderEnabled(triggers),
    ...triggers,
    audioHoldSec: holds.audioHoldSec,
    detectionHoldSec: holds.detectionHoldSec,
    motionHoldSec: holds.motionHoldSec,
    appearance,
  }
}

/** One pinned readout as it travels: which field, and where. The page reads the
 *  value from the hub. Mirrors the page's `tileReadoutSchema`. */
export interface TileReadoutEmbedConfig {
  readonly id: string
  readonly source: OverlayReadout['source']
  readonly label: string
  readonly unit?: string
  readonly precision?: number
  readonly corner: OverlayAnchor
  readonly fade?: boolean
  readonly showLabel?: boolean
}

/**
 * ONE camera's indicators as they travel to the embed. Mirrors the page's
 * `tileOverlaySchema` (`embed/src/embed/embed-grid-config.ts`).
 *
 * This is the protocol's first PER-DEVICE channel — everything before it
 * (highlight, boxes, names, quality) was one value for the whole wall. It
 * exists because the per-cell view-options menu offers these per camera, and a
 * menu may only offer what something DRAWS: on iOS/web the thing that draws a
 * tile is the embed, so the embed has to be told.
 */
export interface TileOverlayEmbedConfig {
  /** The picture layers that are on (`motion`, `objects`, `stationary`,
   *  `discarded`). Absent = the wall's own `showBoxes` / `showMotion`. */
  readonly layers?: readonly OverlayLayer[]
  /** What a box's class is called, in the app's language. */
  readonly kindLabels?: Readonly<Record<string, string>>
  readonly motionBadge?: OverlayPosition
  readonly audioMeter?: OverlayPosition
  readonly occupancy?: OverlayPosition
  readonly stats?: boolean
  /** Where the read-out sits. Travels BESIDE `stats` rather than replacing it,
   *  so a page built before it still draws the read-out (at its old corner) and
   *  a page built after it reads an absent field as that same corner. */
  readonly statsAt?: OverlayAnchor
  /** How many people watch this camera live. */
  readonly viewers?: OverlayPosition
  /** The operator's stacking order, as in the single view. */
  readonly order?: readonly string[]
  /** The camera's name row — the single view's and a wall tile's (grid `showName`). */
  readonly cameraName?: OverlayPosition
  /** The doorbell indicator, at the corner the operator chose. */
  readonly doorbell?: OverlayPosition
  /** The VIEWING device's pill — the single view's (a wall has one of its own). */
  readonly deviceInfo?: OverlayPosition
  /** The operator's pinned readouts for THIS camera. */
  readonly readouts?: readonly TileReadoutEmbedConfig[]
  /** Indicator ids that hide with the host's auto-hiding controls. */
  readonly fade?: readonly string[]
  /** The device's overlay size. Absent = `medium`, so a wall that never touched
   *  the setting sends exactly the bytes it always did; the page reads an
   *  absent field as medium. */
  readonly size?: OverlaySize
  /** Per-indicator size step (non-zero only), keyed by indicator id. */
  readonly sizeSteps?: Readonly<Record<string, number>>
  /** The name the app shows for this camera (the operator's local rename). */
  readonly cameraNameText?: string
  /** The words the indicators write, in the app's language. */
  readonly labels?: TileLabelsEmbedConfig
}

/**
 * The tile-drawn rows of ONE camera's overlay document, or `null` when the
 * camera placed nothing.
 *
 * Null rather than a record of falsy members on purpose: the map is re-pushed
 * whenever any camera's prefs change, and an entry per camera saying
 * "everything off" is bytes across the bridge on every push for no effect.
 *
 * The rows here are exactly the `cell`-owned picture rows of
 * `grid/view-options-scope` — the detector layers and the highlight border are
 * the BAR's, and they already travel in `showBoxes` / `highlight`.
 */
export function tileOverlayFor(
  overlay: OverlayConfig,
  size: OverlaySize = DEFAULT_OVERLAY_SIZE,
  deviceId?: number,
): TileOverlayEmbedConfig | null {
  const readouts =
    deviceId === undefined ? [] : readoutsForCamera(overlay.readouts, deviceId).map(readoutForEmbed)
  const config: TileOverlayEmbedConfig = {
    ...(overlay.motionBadge !== 'off' ? { motionBadge: overlay.motionBadge } : {}),
    ...(overlay.audioMeter !== 'off' ? { audioMeter: overlay.audioMeter } : {}),
    ...(overlay.occupancy !== 'off' ? { occupancy: overlay.occupancy } : {}),
    ...(overlay.stats !== 'off' ? { stats: true, statsAt: overlay.stats } : {}),
    ...(overlay.viewers !== 'off' ? { viewers: overlay.viewers } : {}),
    ...(overlay.doorbell ? { doorbell: overlay.doorbellAnchor } : {}),
    ...(readouts.length > 0 ? { readouts } : {}),
  }
  if (Object.keys(config).length === 0) return null
  // The size rides only on a camera that draws something — it describes how
  // those indicators are drawn, and says nothing about a camera that has none.
  const ordered: TileOverlayEmbedConfig =
    overlay.order.length > 0 ? { ...config, order: [...overlay.order] } : config
  return size === DEFAULT_OVERLAY_SIZE ? ordered : { ...ordered, size }
}

function readoutForEmbed(r: OverlayReadout): TileReadoutEmbedConfig {
  return {
    id: r.id,
    source: r.source,
    label: r.label,
    corner: r.corner,
    ...(r.unit !== undefined ? { unit: r.unit } : {}),
    ...(r.precision !== undefined ? { precision: r.precision } : {}),
    ...(r.fade === true ? { fade: true } : {}),
    ...(r.showLabel === false ? { showLabel: false } : {}),
  }
}

/** The overlay ids the operator flagged `fade`, readouts included. */
function fadedIds(overlay: OverlayConfig, readouts: readonly TileReadoutEmbedConfig[]): readonly string[] {
  const named = (Object.keys(overlay.fade) as FadeableOverlay[]).filter((id) => overlay.fade[id])
  return [...named, ...readouts.filter((r) => r.fade === true).map((r) => `readout:${r.id}`)]
}

/**
 * ONE camera's overlay as the embed draws it — the single view and a wall tile
 * build it here, so the same document gives the same rows, positions, order,
 * fade flags and size steps in both: the tile rows plus the camera's name row
 * and the `fade` / `sizeSteps` that follow the client's auto-hiding controls.
 * Null when nothing is placed. The client's own control groups are never part
 * of it: they are native chrome, and reach the page as reserved slots.
 *
 * Two things differ BY DESIGN, and each is an option, not a second builder:
 *  - `deviceInfo` is the VIEWING device's pill (its network, battery). It
 *    describes the person looking, not the camera, so a wall would repeat one
 *    pill on every tile; only the single view places it.
 *  - `layers` (the picture layers) are the single view's own; on a wall they
 *    are the grid bar's switches (`showBoxes` / `showMotion`), which travel
 *    beside the map.
 */
export function cameraOverlayFor(
  overlay: OverlayConfig,
  deviceId: number,
  size: OverlaySize,
  scope: CameraOverlayScope,
  extras: SingleViewExtras = {},
): TileOverlayEmbedConfig | null {
  const rows = tileOverlayFor(overlay, size, deviceId) ?? (size === DEFAULT_OVERLAY_SIZE ? {} : { size })
  const config: TileOverlayEmbedConfig = {
    ...rows,
    ...(overlay.cameraName !== 'off' ? { cameraName: overlay.cameraName } : {}),
    ...(scope.deviceInfo !== undefined && scope.deviceInfo !== 'off' ? { deviceInfo: scope.deviceInfo } : {}),
  }
  const placed = Object.keys(config).filter((k) => k !== 'size' && k !== 'order')
  // The picture layers ride the single view's config: the page draws them, so a
  // camera that placed no indicator but switched a layer on still has one.
  const layers = scope.layers && overlay.layers.length > 0 ? { layers: overlay.layers } : {}
  if (placed.length === 0 && Object.keys(layers).length === 0) return null
  const fade = fadedIds(overlay, rows.readouts ?? [])
  const steps: Record<string, number> = {}
  for (const id of SIZED_OVERLAYS) {
    const step = sizeStepOf(overlay, id)
    if (step !== 0) steps[id] = step
  }
  return {
    ...config,
    ...layers,
    ...(Object.keys(layers).length > 0 && extras.kindLabels !== undefined ? { kindLabels: extras.kindLabels } : {}),
    ...(fade.length > 0 ? { fade } : {}),
    ...(Object.keys(steps).length > 0 ? { sizeSteps: steps } : {}),
    ...(extras.cameraNameText !== undefined && overlay.cameraName !== 'off' ? { cameraNameText: extras.cameraNameText } : {}),
    ...(extras.labels !== undefined ? { labels: extras.labels } : {}),
  }
}

/** What differs between the single view and a wall tile (see `cameraOverlayFor`). */
export interface CameraOverlayScope {
  /** The viewing device's pill; absent = not placed (a wall tile). */
  readonly deviceInfo?: OverlayPosition
  /** Carry the camera's picture layers (the single view). */
  readonly layers: boolean
}

/** The SINGLE view's overlay: `cameraOverlayFor` with the device pill and layers. */
export function singleViewOverlayFor(
  overlay: OverlayConfig,
  deviceId: number,
  size: OverlaySize,
  deviceInfo: OverlayPosition,
  extras: SingleViewExtras = {},
): TileOverlayEmbedConfig | null {
  return cameraOverlayFor(overlay, deviceId, size, { deviceInfo, layers: true }, extras)
}

/** What the single view adds that the overlay document does not hold. */
export interface SingleViewExtras {
  /** The name to show (the local rename); absent = the hub's. */
  readonly cameraNameText?: string
  /** The app's words for the indicators. */
  readonly labels?: TileLabelsEmbedConfig
  /** What a box's class is called, in the app's language. */
  readonly kindLabels?: Readonly<Record<string, string>>
}

/** One camera's resolved overlay, as the caller reads it out of the prefs. */
export interface CameraOverlayEntry {
  readonly deviceId: number
  readonly overlay: OverlayConfig
  /** The name the app shows for this camera (`CameraInfo.name`: the operator's
   *  local rename, else the hub's). Absent or blank = the page reads the hub's. */
  readonly name?: string
}

/** The per-device map the embed receives — only the cameras that placed
 *  something. Keys are device ids as STRINGS (a JSON object's keys always are;
 *  the page reads `overlays[String(deviceId)]`). */
export function buildTileOverlayMap(
  entries: readonly CameraOverlayEntry[],
  size: OverlaySize = DEFAULT_OVERLAY_SIZE,
): Readonly<Record<string, TileOverlayEmbedConfig>> {
  const map: Record<string, TileOverlayEmbedConfig> = {}
  for (const entry of entries) {
    const config = cameraOverlayFor(entry.overlay, entry.deviceId, size, { layers: false })
    // The name rides EVERY camera, even one whose wall document places nothing:
    // grid `showName` can still draw the shared name row, and it must say the
    // rename (else the hub's name — never an id).
    const name = entry.name?.trim() ?? ''
    const named = name === '' ? config : { ...(config ?? {}), cameraNameText: name }
    if (named !== null) map[String(entry.deviceId)] = named
  }
  return map
}

/** The validated config the embed page reads from `window.__DOMINEVO_GRID__`. */
export interface GridEmbedConfig {
  readonly serverUrl: string
  readonly token: string
  readonly devices: readonly number[]
  readonly layout: GridLayout
  readonly quality: GridQuality
  readonly showName: boolean
  readonly showBadges: boolean
  readonly muted: boolean
  readonly paused: boolean
  readonly highlight?: GridHighlightEmbedConfig
  readonly activeOnly?: boolean
  /** Live detection bounding-box overlay on every tile (session toggle). */
  readonly showBoxes?: boolean
  /** The grid's motion layer: motion regions on every tile (a grid setting). */
  readonly showMotion?: boolean
  readonly audioOnIds?: readonly number[]
  readonly pausedIds?: readonly number[]
  readonly ptzIds?: readonly number[]
  /** Per-device indicators, keyed by device id (string). Absent ⇒ no camera
   *  placed one. */
  readonly overlays?: Readonly<Record<string, TileOverlayEmbedConfig>>
  /** This wall is the operator's VIEW, not a saved grid: its cells carry a
   *  remove control and a resize handle, and this host answers `tileRemove` /
   *  `tileResize`. Absent ⇒ false — every saved grid. */
  readonly editable?: boolean
  /** Per-device track spans, keyed by device id (string). Absent ⇒ the evenly
   *  distributed wall. */
  readonly spans?: Readonly<Record<string, GridCellSpan>>
  /** The page's words, already translated (`tile-labels.ts`). Absent ⇒ the page
   *  draws the English it ships with — which is what an older host, and any
   *  external iframe writing its own config, must keep getting. */
  readonly labels?: TileLabelsEmbedConfig
  /** What a detection's class is called on every tile (the app's language). */
  readonly kindLabels?: Readonly<Record<string, string>>
}

/**
 * The subset of a grid's resolved options the embed page renders from.
 *
 * Narrower than `ResolvedGridOptions` on purpose: the highlight master
 * switch, the active-only filter and the boxes overlay are per-grid settings
 * too, but they reach the embed through the explicit `highlight` / `activeOnly`
 * / `showBoxes` fields below (whose shapes the server schema owns), so taking
 * the whole options bag here would offer callers two ways to say the same thing.
 */
export interface GridEmbedRenderOptions extends Pick<ResolvedGridOptions, 'showName' | 'layout'> {
  /** The wall's tier — device-local, resolved by the host from
   *  `grid-local-store` (it is not a grid option any more). */
  readonly quality: GridQuality
}

export interface BuildGridEmbedConfigInput {
  readonly serverUrl: string
  readonly token: string
  /** Ordered, already-visible camera ids (hidden ones filtered by the caller). */
  readonly deviceIds: readonly number[]
  readonly options: GridEmbedRenderOptions
  readonly muted: boolean
  readonly paused: boolean
  readonly highlight?: GridHighlightEmbedConfig
  readonly activeOnly?: boolean
  /** Live detection bounding-box overlay on every tile (session toggle). */
  readonly showBoxes?: boolean
  /** The grid's motion layer: motion regions on every tile (a grid setting). */
  readonly showMotion?: boolean
  readonly audioOnIds?: readonly number[]
  readonly pausedIds?: readonly number[]
  /** Device ids that support PTZ (host knows from camera features) → tiles show
   *  an in-tile PTZ button; the host renders the native controls on tap. */
  readonly ptzIds?: readonly number[]
  /** Per-device indicators (see {@link buildTileOverlayMap}). */
  readonly overlays?: Readonly<Record<string, TileOverlayEmbedConfig>>
  /** This wall is the operator's view: its cells can be removed and resized. */
  readonly editable?: boolean
  /** Per-device track spans (see {@link GridCellSpan}). */
  readonly spans?: Readonly<Record<string, GridCellSpan>>
  /** The page's words, already translated (see {@link buildTileLabels}). */
  readonly labels?: TileLabelsEmbedConfig
  /** The app's translated kind dictionary, once for every tile. */
  readonly kindLabels?: Readonly<Record<string, string>>
}

/** Map a resolved grid + connection into the embed page's injected config. */
export function buildGridEmbedConfig(input: BuildGridEmbedConfigInput): GridEmbedConfig {
  return {
    serverUrl: input.serverUrl,
    token: input.token,
    devices: [...input.deviceIds],
    layout: input.options.layout,
    quality: input.options.quality,
    showName: input.options.showName,
    // Event badges are a server-side follow-up (Plan 1b); request them so the
    // embed turns them on once available — harmless no-op until then.
    showBadges: true,
    muted: input.muted,
    paused: input.paused,
    // Only include highlight / activeOnly when set so the config stays identical
    // for callers that don't use them.
    ...(input.highlight ? { highlight: input.highlight } : {}),
    ...(input.activeOnly ? { activeOnly: true } : {}),
    ...(input.showBoxes ? { showBoxes: true } : {}),
    ...(input.showMotion ? { showMotion: true } : {}),
    ...(input.audioOnIds && input.audioOnIds.length > 0 ? { audioOnIds: [...input.audioOnIds] } : {}),
    ...(input.pausedIds && input.pausedIds.length > 0 ? { pausedIds: [...input.pausedIds] } : {}),
    ...(input.ptzIds && input.ptzIds.length > 0 ? { ptzIds: [...input.ptzIds] } : {}),
    ...(input.overlays && Object.keys(input.overlays).length > 0
      ? { overlays: input.overlays }
      : {}),
    // Omitted rather than sent as `false`/`{}` so a saved grid's config stays
    // byte-identical to the one that shipped: the injected config is what a
    // reload re-runs, and a config that changed shape for every caller would
    // make the compat story impossible to reason about.
    ...(input.editable === true ? { editable: true } : {}),
    ...(input.spans && Object.keys(input.spans).length > 0 ? { spans: input.spans } : {}),
    // Omitted when empty, like every optional field above: a caller that sends
    // no words must produce the config that shipped, byte for byte, so the
    // page's English fallback is reached by absence rather than by an empty map.
    ...(input.labels && Object.keys(input.labels).length > 0 ? { labels: input.labels } : {}),
    ...(input.kindLabels && Object.keys(input.kindLabels).length > 0 ? { kindLabels: input.kindLabels } : {}),
  }
}
