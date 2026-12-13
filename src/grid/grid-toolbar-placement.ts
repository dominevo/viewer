/**
 * grid-toolbar-placement — where the wall's toolbar sits, as one pure answer.
 *
 * The position is `auto` until the operator drags the bar, and then the SYSTEM
 * decides — a rail down the left edge in landscape (the thumb that holds a
 * tablet or a phone on its short sides lands there), a bar along the bottom in
 * portrait, centred. Dragging (a long press on the bar, then a move, as the
 * on-demand window does) pins one of the four window sides and WHERE along it:
 * `left` / `right` are vertical rails, `top` / `bottom` horizontal bars, and the
 * offset is a fraction 0..1 of the free run along that side.
 *
 * The toolbar OVERLAYS the wall and auto-hides, so the placement costs no
 * picture — and it IGNORES the safe area: it stands one gutter off the window
 * edge and nothing else, so a rail can sit in the black band beside a notch
 * instead of being pushed into the picture. {@link toolbarRect} resolves the
 * rest position against the live container; {@link nearestToolbarAnchor} turns
 * a drop point back into a side and an offset, clamped so the bar stays fully
 * on screen.
 *
 * Pure — no React, no I/O.
 */
import { SPACING } from '../theme/tokens.js'

/** What the operator can choose. `auto` is the default. */
export type ToolbarPosition = 'auto' | 'left' | 'right' | 'top' | 'bottom'
/** Every position the operator can pin, in the order the picker lists them. */
export const TOOLBAR_POSITIONS: readonly ToolbarPosition[] = ['auto', 'left', 'right', 'top', 'bottom']
export const TOOLBAR_POSITION_DEFAULT: ToolbarPosition = 'auto'
/** Along the side: the middle of the free run. */
export const TOOLBAR_OFFSET_DEFAULT = 0.5

/** The window edge a toolbar actually hugs. */
export type ToolbarEdge = 'left' | 'right' | 'top' | 'bottom'
/** The axis its buttons run along. */
export type ToolbarOrientation = 'horizontal' | 'vertical'

export interface ToolbarPlacement {
  readonly edge: ToolbarEdge
  readonly orientation: ToolbarOrientation
  /** Fraction 0..1 along the edge. */
  readonly offset: number
}

export interface PlacementInput {
  readonly position: ToolbarPosition
  /** Where along the side it was dropped; absent ⇒ centred. */
  readonly offset?: number
  /** The window the wall lives in. */
  readonly width: number
  readonly height: number
}

/** A stored value this build understands, or `null`. */
export function parseToolbarPosition(raw: unknown): ToolbarPosition | null {
  return TOOLBAR_POSITIONS.find((p) => p === raw) ?? null
}

/** A fraction 0..1 held to its range. */
export function clampOffset(n: number): number {
  return Math.min(1, Math.max(0, n))
}

/** A stored offset: a finite number, clamped to 0..1; anything else `null`. */
export function parseToolbarOffset(raw: unknown): number | null {
  return typeof raw === 'number' && Number.isFinite(raw) ? clampOffset(raw) : null
}

/** A vertical rail of the full control set needs about this much height (a dozen
 *  34 pt buttons, the gap, the badges and the padding). Shorter than that — a
 *  phone in landscape — the rail would scroll and hide its last buttons. */
export const RAIL_MIN_HEIGHT = 480

/** `auto` decided from the window: a landscape window tall enough for the rail →
 *  left rail; portrait, or a landscape window too short for it → bottom bar,
 *  which has the whole width to run along. */
export function autoEdge(width: number, height: number): ToolbarEdge {
  return width > height && height >= RAIL_MIN_HEIGHT ? 'left' : 'bottom'
}

export function orientationOf(edge: ToolbarEdge): ToolbarOrientation {
  return edge === 'left' || edge === 'right' ? 'vertical' : 'horizontal'
}

export function resolveToolbarPlacement({ position, offset, width, height }: PlacementInput): ToolbarPlacement {
  if (position === 'auto') {
    const edge = autoEdge(width, height)
    return { edge, orientation: orientationOf(edge), offset: TOOLBAR_OFFSET_DEFAULT }
  }
  return {
    edge: position,
    orientation: orientationOf(position),
    offset: clampOffset(offset ?? TOOLBAR_OFFSET_DEFAULT),
  }
}

export interface ToolbarSize {
  readonly width: number
  readonly height: number
}

export interface ToolbarRect extends ToolbarSize {
  readonly x: number
  readonly y: number
}

/** Gutter between the bar and the window edge it hugs. The ONLY clearance:
 *  the safe area is deliberately not part of it. */
export const TOOLBAR_GUTTER = SPACING.lg

/** Gap between the bar and the popover that opens beside it. */
export const TOOLBAR_POPOVER_GAP = SPACING.sm

/** Free run along an axis: what is left of the container once the bar and a
 *  gutter at each end are taken out. Never negative. */
function freeRun(container: number, bar: number): number {
  return Math.max(0, container - bar - TOOLBAR_GUTTER * 2)
}

/**
 * Where the bar sits, in the container's own coordinates. The hugged axis is
 * one gutter off the edge; the other axis is `offset` along the free run, so
 * the bar is fully on screen at 0, at 1 and anywhere between.
 */
export function toolbarRect(
  edge: ToolbarEdge,
  offset: number,
  bar: ToolbarSize,
  container: ToolbarSize,
): ToolbarRect {
  const o = clampOffset(offset)
  if (edge === 'left' || edge === 'right') {
    return {
      ...bar,
      x: edge === 'left' ? TOOLBAR_GUTTER : container.width - bar.width - TOOLBAR_GUTTER,
      y: TOOLBAR_GUTTER + o * freeRun(container.height, bar.height),
    }
  }
  return {
    ...bar,
    x: TOOLBAR_GUTTER + o * freeRun(container.width, bar.width),
    y: edge === 'top' ? TOOLBAR_GUTTER : container.height - bar.height - TOOLBAR_GUTTER,
  }
}

export interface AnchorInput {
  /** Where the bar's centre is now, drag included. */
  readonly center: { readonly x: number; readonly y: number }
  /** The bar's long side — the same either way up. */
  readonly length: number
  readonly container: ToolbarSize
}

export interface ToolbarAnchor {
  readonly position: Exclude<ToolbarPosition, 'auto'>
  readonly offset: number
}

/**
 * The side a drop lands on — the window edge nearest the bar's centre — and
 * where along it, clamped to 0..1 so the bar stays fully on screen. The inverse
 * of {@link toolbarRect}.
 */
export function nearestToolbarAnchor({ center, length, container }: AnchorInput): ToolbarAnchor {
  const distances: ReadonlyArray<readonly [ToolbarEdge, number]> = [
    ['left', center.x],
    ['right', container.width - center.x],
    ['top', center.y],
    ['bottom', container.height - center.y],
  ]
  let edge: ToolbarEdge = 'left'
  let best = Number.POSITIVE_INFINITY
  for (const [e, d] of distances) {
    if (d < best) {
      best = d
      edge = e
    }
  }
  const vertical = orientationOf(edge) === 'vertical'
  const run = freeRun(vertical ? container.height : container.width, length)
  const lead = (vertical ? center.y : center.x) - length / 2 - TOOLBAR_GUTTER
  return { position: edge, offset: run === 0 ? TOOLBAR_OFFSET_DEFAULT : clampOffset(lead / run) }
}

/** The popover's anchors, in container coordinates: only the sides that apply. */
export interface PopoverBox {
  readonly left?: number
  readonly right?: number
  readonly top?: number
  readonly bottom?: number
}

/**
 * Where a popover opens: on the wall's side of the bar (beside a rail, above a
 * bottom bar, below a top bar), flush with the bar on the half of the window
 * the bar is in, so a long list grows toward the middle.
 */
export function toolbarPopoverBox(edge: ToolbarEdge, bar: ToolbarRect, container: ToolbarSize): PopoverBox {
  const gap = TOOLBAR_POPOVER_GAP
  if (edge === 'left') return { left: bar.x + bar.width + gap, ...alongY(bar, container) }
  if (edge === 'right') return { right: container.width - bar.x + gap, ...alongY(bar, container) }
  const across = edge === 'top' ? { top: bar.y + bar.height + gap } : { bottom: container.height - bar.y + gap }
  return bar.x + bar.width / 2 < container.width / 2
    ? { ...across, left: bar.x }
    : { ...across, right: container.width - (bar.x + bar.width) }
}

function alongY(bar: ToolbarRect, container: ToolbarSize): PopoverBox {
  return bar.y + bar.height / 2 < container.height / 2
    ? { top: bar.y }
    : { bottom: container.height - (bar.y + bar.height) }
}
