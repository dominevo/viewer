/**
 * wall-panel-size — the Wall's timeline panel: how big the operator made it,
 * the clamps that keep both the wall and the panel usable, and the grid inputs
 * while the panel is open (planning#1258).
 *
 * The size is per DEVICE and per ORIENTATION (a phone upright and sideways are
 * two layouts): the panel's WIDTH in landscape (side rail), its HEIGHT in
 * portrait (band below the wall).
 *
 * Pure — the store glue is `store/wall-panel-store.ts`.
 */
import type { GridLayout } from '../store/grid-store.js'
import type { TileSizes } from './tile-sizes.js'
import type { DetailLayoutMode } from '../screens/camera-detail/detail-layout.js'
import { GRID_WALL_STACK_FRACTION } from './grid-timeline-surface.js'

export const PANEL_MIN_WIDTH = 280
export const WALL_MIN_WIDTH = 320
/** The phone-landscape drawer's floor (the geometry's own minimum). */
export const DRAWER_MIN_WIDTH = 240
export const PANEL_MIN_HEIGHT = 200
export const WALL_MIN_HEIGHT = 180

/**
 * Below this size on the panel's DRAG axis the Wall's timeline is drawn compact
 * (planning#1260): one control bar and a dense list. The axis is the panel's
 * height at the bottom (`stack`) and its width at the side (`wide` / `fill`),
 * which is also what the grip resizes, so dragging across the threshold flips it.
 */
export const WALL_PANEL_COMPACT_BELOW = 360

/**
 * Whether the Wall panel of this shape and size is compact. `size` is the panel's
 * extent on its drag axis; an unmeasured size (undefined, non-finite) is the full
 * timeline — compact is only ever a claim about a size we know.
 */
export function isWallPanelCompact(shape: DetailLayoutMode, size: number | undefined): boolean {
  if (shape !== 'stack' && shape !== 'wide' && shape !== 'fill') return false
  if (size === undefined || !Number.isFinite(size) || size <= 0) return false
  return size < WALL_PANEL_COMPACT_BELOW
}

/** Kept per layout mode: a rail WIDTH (`wide`), a drawer WIDTH (`fill`), a band HEIGHT (`stack`) are different quantities. */
export type WallPanelSizes = Partial<Record<DetailLayoutMode, number>>

/** The panel's width, kept inside [panel minimum, window − wall minimum]. */
export function clampPanelWidth(width: number, windowWidth: number): number {
  const max = Math.max(PANEL_MIN_WIDTH, windowWidth - WALL_MIN_WIDTH)
  return Math.round(Math.min(max, Math.max(PANEL_MIN_WIDTH, width)))
}

/** The phone-landscape drawer's width, kept inside [drawer minimum, window − wall minimum]. */
export function clampDrawerWidth(width: number, windowWidth: number): number {
  const max = Math.max(DRAWER_MIN_WIDTH, windowWidth - WALL_MIN_WIDTH)
  return Math.round(Math.min(max, Math.max(DRAWER_MIN_WIDTH, width)))
}

/** The panel's height, kept inside [panel minimum, available − wall minimum]. */
export function clampPanelHeight(height: number, availableHeight: number): number {
  const max = Math.max(PANEL_MIN_HEIGHT, availableHeight - WALL_MIN_HEIGHT)
  return Math.round(Math.min(max, Math.max(PANEL_MIN_HEIGHT, height)))
}

/** The wall's height in the stacked shape: the old fraction until the operator drags, then what the panel leaves. */
export function wallStackHeightFor(panelHeight: number | undefined, availableHeight: number): number {
  if (!(availableHeight > 0)) return 0
  if (panelHeight === undefined) return Math.round(availableHeight * GRID_WALL_STACK_FRACTION)
  return availableHeight - clampPanelHeight(panelHeight, availableHeight)
}

/**
 * What the grid is given: while the panel is open the wall re-packs into the
 * remaining area (`custom` → `auto`, no forced sizes); the stored sizes return
 * when it closes.
 */
export function wallGridInputs(
  layout: GridLayout,
  sizes: TileSizes,
  panelOpen: boolean,
): { readonly layout: GridLayout; readonly sizes: TileSizes } {
  if (!panelOpen) return { layout, sizes }
  return { layout: layout === 'custom' ? 'auto' : layout, sizes: {} }
}

/** The stored document, validated: only finite positive numbers per layout mode. */
export function parseWallPanelSizes(raw: string | null): WallPanelSizes {
  if (raw === null) return {}
  try {
    const value: unknown = JSON.parse(raw)
    if (typeof value !== 'object' || value === null) return {}
    const out: { wide?: number; fill?: number; stack?: number } = {}
    for (const [key, v] of Object.entries(value)) {
      if (key !== 'wide' && key !== 'fill' && key !== 'stack') continue
      if (typeof v === 'number' && Number.isFinite(v) && v > 0) out[key] = v
    }
    return out
  } catch {
    return {}
  }
}
