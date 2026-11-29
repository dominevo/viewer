/**
 * zone-projection — pure, RN-free math for a zone drawn over a ZOOMED picture.
 *
 * The picture is drawn by a wrapper transformed `translate(tx, ty) scale(k)`
 * about the wrapper's own centre (`foldGrowth`'s render transform). A zone
 * polygon rides inside that transform, so it follows the picture for free. The
 * zone NAME must not: it is a chip of constant on-screen size that stays
 * inside the visible box. So the chip's anchor goes through the SAME transform
 * (`projectPoint`) and is then clamped to the viewport (`clampChip`).
 *
 * Every function is a worklet: the chip is positioned on the UI thread, every
 * frame of a pinch.
 */

export interface ZoomTransform {
  readonly scale: number
  readonly tx: number
  readonly ty: number
}

export interface PxBox {
  readonly width: number
  readonly height: number
}

export interface PxPoint {
  readonly x: number
  readonly y: number
}

/** The identity transform — the picture at rest. */
export const NO_ZOOM: ZoomTransform = Object.freeze({ scale: 1, tx: 0, ty: 0 })

/**
 * A 0..1 point of the picture box → where it lands on screen, relative to the
 * box's own top-left. Scale about the box centre, then the translation —
 * exactly the order the wrapper's transform applies them.
 */
export function projectPoint(point: PxPoint, box: PxBox, t: ZoomTransform): PxPoint {
  'worklet'
  const cx = box.width / 2
  const cy = box.height / 2
  return {
    x: cx + t.tx + (point.x * box.width - cx) * t.scale,
    y: cy + t.ty + (point.y * box.height - cy) * t.scale,
  }
}

/** Gap between a chip and the edge of the visible box. */
export const CHIP_EDGE_MARGIN = 4

/**
 * Keep a chip of `size` fully inside `box`, as close to `anchor` as the box
 * allows. A chip bigger than the box pins to the top-left margin.
 */
export function clampChip(anchor: PxPoint, size: PxBox, box: PxBox): PxPoint {
  'worklet'
  const maxX = box.width - size.width - CHIP_EDGE_MARGIN
  const maxY = box.height - size.height - CHIP_EDGE_MARGIN
  return {
    x: Math.max(CHIP_EDGE_MARGIN, Math.min(anchor.x, maxX)),
    y: Math.max(CHIP_EDGE_MARGIN, Math.min(anchor.y, maxY)),
  }
}

/** Where a zone's name chip sits: the projected top-left of the zone's bounds,
 *  nudged in by a few px, then clamped to the visible box. */
export function zoneChipPosition(
  boundsTopLeft: PxPoint,
  chip: PxBox,
  box: PxBox,
  t: ZoomTransform,
): PxPoint {
  'worklet'
  const p = projectPoint(boundsTopLeft, box, t)
  return clampChip({ x: p.x + 4, y: p.y + 2 }, chip, box)
}
