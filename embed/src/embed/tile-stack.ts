/**
 * tile-stack — where a grid tile's indicators go, decided by the SAME pure
 * stacking the single view uses (`overlay-stack`: `buildStacks`, `stackBox`).
 *
 * The tile used to pin each indicator to its own corner with a fixed offset, so
 * two indicators on one corner overlapped. Now every indicator placed at an
 * anchor is a row of that anchor's stack, in the single view's order (the
 * operator's `order`, then the default order), growing the same way and clipped
 * to the same budgets. There is no copy of the rules here: this file only maps
 * the tile's per-device config onto the shared module and the shared box onto
 * CSS.
 *
 * Pure — no React.
 */
import type { CSSProperties } from 'react'
import {
  DEFAULT_STACK_ORDER,
  buildStacks,
  stackBox,
  type StackBox,
  type StackItem,
} from '../../../src/components/camera/overlay/overlay-stack'
import type { OverlayItemId } from '../../../src/components/camera/overlay/overlay-config'
import { SPACING } from '../../../src/theme/tokens'
import type { OverlayAnchor } from './tile-overlays'
import { isOverlayAnchor } from './tile-overlays'
import type { TileOverlayConfig } from './embed-grid-config'
import type { ReservedSlots } from './overlay-contract'
import { NO_INSETS, type Insets } from './overlay-view'
import { virtualStackItems, type VirtualOsdLine } from './virtual-osd'

/** The indicators a tile can draw, as the ids the single view's stack uses. */
export type TileIndicatorId = Extract<
  OverlayItemId,
  | 'cameraName'
  | 'doorbell'
  | 'motionBadge'
  | 'stats'
  | 'audioMeter'
  | 'occupancy'
  | 'viewers'
  | 'deviceInfo'
  | `virtual:${string}`
>

/** Where the read-out sits when a page built before `statsAt` sent only `stats`. */
export const STATS_DEFAULT_ANCHOR: OverlayAnchor = 'top-right'

/** One anchor's stack on a tile: its ordered indicators and its CSS box. */
export interface TileStack {
  readonly anchor: OverlayAnchor
  readonly ids: readonly TileIndicatorId[]
  readonly style: CSSProperties
}

function isItemId(id: string): id is OverlayItemId {
  return (DEFAULT_STACK_ORDER as readonly string[]).includes(id) || id.startsWith('virtual:')
}

function isTileIndicator(id: OverlayItemId): id is TileIndicatorId {
  return (
    id === 'cameraName' ||
    id === 'doorbell' ||
    id === 'deviceInfo' ||
    id.startsWith('virtual:') ||
    id === 'motionBadge' ||
    id === 'stats' ||
    id === 'audioMeter' ||
    id === 'occupancy' ||
    id === 'viewers'
  )
}

/** What the client says about the moment: the auto-hiding controls, what the
 *  transport hides, and the safe-area it keeps clear. All optional: a wall
 *  tile sends none. */
export interface TileStackView {
  readonly controlsVisible?: boolean
  /** True = this indicator does not draw now (and reserves no room). */
  readonly gatedOut?: (id: string) => boolean
  readonly insets?: Insets
  /** The hub's virtual OSD lines for this camera: one chip each, at the
   *  line's own anchor. They exist without any overlay config. */
  readonly virtualLines?: readonly VirtualOsdLine[]
}

/** The placed indicators of one tile, in default order (the stack orders them). */
export function tileStackItems(
  overlay: TileOverlayConfig | undefined,
  view: TileStackView = {},
): readonly StackItem[] {
  const controlsVisible = view.controlsVisible ?? true
  const items: StackItem[] = []
  const add = (id: TileIndicatorId, at: unknown): void => {
    if (isOverlayAnchor(at)) items.push({ id, anchor: at })
  }
  if (overlay !== undefined) {
    add('cameraName', overlay.cameraName)
    add('doorbell', overlay.doorbell)
    add('motionBadge', overlay.motionBadge)
    if (overlay.stats === true) add('stats', overlay.statsAt ?? STATS_DEFAULT_ANCHOR)
    add('audioMeter', overlay.audioMeter)
    add('occupancy', overlay.occupancy)
    add('viewers', overlay.viewers)
    add('deviceInfo', overlay.deviceInfo)
  }
  items.push(...virtualStackItems(view.virtualLines ?? []))
  // The auto-hiding controls are away: what is flagged `fade` goes with them
  // (and stops reserving room), exactly as the single view's `isOverlayShown`.
  const fade = new Set(overlay?.fade ?? [])
  const gatedOut = view.gatedOut
  const live = gatedOut === undefined ? items : items.filter((i) => !gatedOut(i.id))
  return controlsVisible ? live : live.filter((i) => !fade.has(i.id))
}

const px = (n: number | `${number}%` | undefined): string | number | undefined => n

/** A shared stack box as CSS (numbers are px, percentages pass through). */
export function stackBoxToCss(box: StackBox): CSSProperties {
  return {
    position: 'absolute',
    display: 'flex',
    flexDirection: box.flexDirection,
    alignItems: box.alignItems,
    justifyContent: box.justifyContent,
    gap: box.gap,
    overflow: box.overflow,
    maxWidth: box.maxWidth,
    maxHeight: box.maxHeight,
    top: px(box.top),
    bottom: px(box.bottom),
    left: px(box.left),
    right: px(box.right),
    pointerEvents: 'none',
  }
}

/** The stacks of one tile, nearest-the-corner first within each. */
export function buildTileStacks(
  overlay: TileOverlayConfig | undefined,
  reserved: ReservedSlots = {},
  view: TileStackView = {},
): readonly TileStack[] {
  const items = tileStackItems(overlay, view)
  const pad = view.insets ?? NO_INSETS
  if (items.length === 0) return []
  const userOrder = (overlay?.order ?? []).filter(isItemId)
  const stacks = buildStacks(items, userOrder)
  const occupied = new Set(stacks.map((s) => s.anchor))
  const gutter = SPACING.md
  return stacks.map((s) => {
    // The client's native chrome at this anchor comes FIRST (nearest the
    // corner); the stack starts after it, along the edge it grows from.
    const taken = reserved[s.anchor]?.height ?? 0
    const inset = {
      top: gutter + pad.top + (s.anchor.startsWith('top') ? taken : 0),
      bottom: gutter + pad.bottom + (s.anchor.startsWith('bottom') ? taken : 0),
      left: gutter + pad.left,
      right: gutter + pad.right,
    }
    return {
      anchor: s.anchor,
      ids: s.ids.filter(isTileIndicator),
      style: stackBoxToCss(stackBox(s.anchor, occupied, inset)),
    }
  })
}
