/**
 * wall-span-edit — the state of sizing a wall IN PLACE (planning#1258), and who
 * may do it.
 *
 * The operator picks Custom (or "Edit layout"): the wall itself becomes the
 * editor. A DRAFT of the spans is what the embed draws while editing; Done
 * stores it, Cancel drops it. The orientation is fixed when editing starts — a
 * rotation mid-edit must not turn the draft into the other orientation's wall,
 * and the bar names the one being edited.
 *
 * Pure: no store, no render.
 */
import type { GridLayout } from '../store/grid-store.js'
import {
  customColumns,
  sameSpans,
  setSpan,
  spansFor,
  type Orientation,
  type SpanMap,
  type TileSpan,
} from '../lib/wall-spans.js'

export interface SpanEdit {
  readonly orientation: Orientation
  /** What the wall had when editing started (Cancel returns to it). */
  readonly base: SpanMap
  /** What the wall shows now. */
  readonly draft: SpanMap
}

export function beginSpanEdit(orientation: Orientation, stored: SpanMap): SpanEdit {
  return { orientation, base: stored, draft: stored }
}

/** One tile's new size (1×1 clears it). */
export function resizeInEdit(edit: SpanEdit, deviceId: number, span: TileSpan): SpanEdit {
  return { ...edit, draft: setSpan(edit.draft, deviceId, span) }
}

/** Every tile back to 1×1. */
export function resetSpanEdit(edit: SpanEdit): SpanEdit {
  return { ...edit, draft: {} }
}

export function isSpanEditDirty(edit: SpanEdit): boolean {
  return !sameSpans(edit.base, edit.draft)
}

/** What Done stores: the draft for the cameras still on the wall. */
export function committedSpans(edit: SpanEdit, deviceIds: readonly number[]): SpanMap {
  return spansFor(edit.draft, deviceIds)
}

/** The kinds of wall the editor is offered on. Motion is whoever moved, in
 *  order of arrival — a layout the operator cannot hold still — and an ad-hoc
 *  wall has no identity to keep sizes under. */
export interface WallIdentity {
  readonly adhoc: boolean
  /** The Motion wall (automatic membership). */
  readonly motion: boolean
}

export function canCustomiseWall(wall: WallIdentity): boolean {
  return !wall.adhoc && !wall.motion
}

/**
 * The layout a wall SHOWS (menu and picture). A stored 'custom' is honoured only
 * where the editor exists: on a wall that can be customised, and — once it has
 * reported — on an embed page that names `setSpanEdit`. Elsewhere it reads as
 * Auto, so Motion and an older page never draw a wall nobody can edit.
 * `pageSupports` is null until the page's ready report arrives (assumed able).
 */
export function shownLayoutOf(layout: GridLayout, customisable: boolean, pageSupports: boolean | null): GridLayout {
  return layout === 'custom' && !(customisable && pageSupports !== false) ? 'auto' : layout
}

/**
 * What the embed page is given: Auto and a column count pass through; Custom is
 * the orientation's column count (never below two, so two cameras can differ)
 * and the wall's spans.
 */
export function pageLayoutOf(layout: GridLayout, cameraCount: number, orientation: Orientation): 'auto' | number {
  return layout === 'custom' ? customColumns(cameraCount, orientation) : layout
}

/** The spans the embed draws: the draft while editing, the stored ones on a
 *  Custom wall, none otherwise (spans only mean something with columns). */
export function pageSpansOf(
  layout: GridLayout,
  edit: SpanEdit | null,
  stored: SpanMap,
  deviceIds: readonly number[],
): SpanMap {
  if (edit !== null) return spansFor(edit.draft, deviceIds)
  return layout === 'custom' ? spansFor(stored, deviceIds) : {}
}

/** A size the embed reported, validated: only 1 or 2 cells per axis are sizes. */
export function spanFromMessage(cw: number, ch: number): TileSpan | null {
  return (cw === 1 || cw === 2) && (ch === 1 || ch === 2) ? { cw, ch } : null
}
