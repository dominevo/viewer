/**
 * grid-toolbar-placement — where the wall's toolbar sits, as one pure answer.
 *
 * The operator's rule: the position is `auto` by default, and the SYSTEM
 * decides — a rail down the left edge in landscape (the thumb that holds a
 * tablet or a phone on its short sides lands there), a bar along the bottom in
 * portrait. The operator may pin a side instead (`left`, `right`, `bottom`).
 *
 * The toolbar OVERLAYS the wall and auto-hides, so the placement costs no
 * picture; what it has to respect is the safe area. {@link toolbarOffsets}
 * says how far the bar stands off each window edge: the inset of the edge it
 * hugs (notch, camera island, home indicator) plus a gutter, and the insets of
 * the two perpendicular edges so a rail or a bar never runs under them.
 *
 * Pure — no React, no I/O.
 */
import { SPACING } from '../theme/tokens.js'

/** What the operator can choose. `auto` is the default. */
export type ToolbarPosition = 'auto' | 'left' | 'right' | 'bottom'
/** Every position the operator can pin, in the order the picker lists them. */
export const TOOLBAR_POSITIONS: readonly ToolbarPosition[] = ['auto', 'left', 'right', 'bottom']
export const TOOLBAR_POSITION_DEFAULT: ToolbarPosition = 'auto'

/** The window edge a toolbar actually hugs. */
export type ToolbarEdge = 'left' | 'right' | 'bottom'
/** The axis its buttons run along. */
export type ToolbarOrientation = 'horizontal' | 'vertical'

export interface ToolbarPlacement {
  readonly edge: ToolbarEdge
  readonly orientation: ToolbarOrientation
}

export interface PlacementInput {
  readonly position: ToolbarPosition
  /** The window the wall lives in. */
  readonly width: number
  readonly height: number
}

/** A stored value this build understands, or `null`. */
export function parseToolbarPosition(raw: unknown): ToolbarPosition | null {
  return TOOLBAR_POSITIONS.find((p) => p === raw) ?? null
}

/** `auto` decided from the window: landscape → left rail, portrait → bottom. */
export function autoEdge(width: number, height: number): ToolbarEdge {
  return width > height ? 'left' : 'bottom'
}

export function resolveToolbarPlacement({ position, width, height }: PlacementInput): ToolbarPlacement {
  const edge: ToolbarEdge = position === 'auto' ? autoEdge(width, height) : position
  return { edge, orientation: edge === 'bottom' ? 'horizontal' : 'vertical' }
}

/** Safe-area insets of the window, in points. */
export interface ToolbarInsets {
  readonly top: number
  readonly bottom: number
  readonly left: number
  readonly right: number
}

/** Distance from the window edge to the bar's near edge, per side. */
export interface ToolbarOffsets {
  readonly top: number
  readonly bottom: number
  readonly left: number
  readonly right: number
}

/** Gutter between the bar and the edge it hugs (or the inset on that edge). */
export const TOOLBAR_GUTTER = SPACING.lg

/**
 * How far each side of the bar stands off the window.
 *
 * - bottom bar: `bottom` = home-indicator inset + gutter; `left` / `right` are
 *   the side insets, so the bar centres inside the safe area.
 * - rail: the hugged side = its inset + gutter; `top` / `bottom` are the
 *   vertical insets plus a gutter, so the rail runs inside the safe area.
 */
export function toolbarOffsets(edge: ToolbarEdge, insets: ToolbarInsets): ToolbarOffsets {
  if (edge === 'bottom') {
    return { top: 0, bottom: insets.bottom + TOOLBAR_GUTTER, left: insets.left, right: insets.right }
  }
  return {
    top: insets.top + TOOLBAR_GUTTER,
    bottom: insets.bottom + TOOLBAR_GUTTER,
    left: edge === 'left' ? insets.left + TOOLBAR_GUTTER : 0,
    right: edge === 'right' ? insets.right + TOOLBAR_GUTTER : 0,
  }
}

/** What shares the window with the wall: a timeline rail on the right, a
 *  timeline column under it, or nothing. */
export type WallTimelineShape = 'none' | 'wide' | 'stack'

/** The timeline shape that really sits beside the wall: its layout mode, but
 *  only while the timeline is both offered and switched on. */
export function timelineBesideWall(
  layoutMode: string,
  offered: boolean,
  on: boolean,
): WallTimelineShape {
  if (!offered || !on) return 'none'
  return layoutMode === 'wide' || layoutMode === 'stack' ? layoutMode : 'none'
}

/**
 * The insets that actually touch the WALL's box. The toolbar lives inside the
 * wall, so an edge the timeline's rail or column covers is not a window edge
 * any more: the notch inset on the right of a window is nothing to a wall that
 * stops 380 pt short of it.
 */
export function wallEdgeInsets(insets: ToolbarInsets, timeline: WallTimelineShape): ToolbarInsets {
  if (timeline === 'wide') return { ...insets, right: 0 }
  if (timeline === 'stack') return { ...insets, bottom: 0 }
  return insets
}
