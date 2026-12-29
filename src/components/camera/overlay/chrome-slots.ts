/**
 * chrome-slots — how much of each corner the app's NATIVE interactive chrome
 * (the two control groups, and the PTZ disc that joins the left one) occupies,
 * in the shape the embed's overlay contract reserves it
 * (`live/overlay-bridge` `ReservedSlotsEmbed`).
 *
 * The embed draws every indicator; the chrome stays native because it takes
 * touches. The embed's stack at an anchor starts after what is reserved here, so
 * the two never overlap. Pure — the measuring is the component's.
 */
import { STACK_GAP } from './overlay-stack.js'
import type { OverlayAnchor } from '../../../lib/overlay-position.js'
import type { ReservedSlotsEmbed } from '../../../live/overlay-bridge.js'

/** One measured chrome group and the anchor its stack sits at. */
export interface ChromeMeasure {
  readonly anchor: OverlayAnchor
  readonly width: number
  readonly height: number
}

/** The reserved slot per anchor: groups sharing an anchor stack one above the
 *  other (the same gap the stack uses), so their heights add. An unmeasured
 *  group (zero size) reserves nothing. */
export function reservedSlotsFor(measures: readonly ChromeMeasure[]): ReservedSlotsEmbed {
  const out: Partial<Record<OverlayAnchor, { width: number; height: number }>> = {}
  for (const m of measures) {
    if (m.width <= 0 || m.height <= 0) continue
    const prev = out[m.anchor]
    out[m.anchor] =
      prev === undefined
        ? { width: Math.round(m.width), height: Math.round(m.height) }
        : { width: Math.max(prev.width, Math.round(m.width)), height: prev.height + STACK_GAP + Math.round(m.height) }
  }
  return out
}
