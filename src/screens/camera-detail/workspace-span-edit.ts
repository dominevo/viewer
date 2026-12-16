/**
 * workspace-span-edit — sizing the camera-detail wall IN PLACE (planning#1258).
 *
 * The same editor as the saved grids' (`SpanEditChrome` in the embed, a draft,
 * Done / Cancel in the bar), over this wall's own arrangement. The one
 * difference is the starting point: the draft begins from the spans the wall
 * SHOWS, the automatic primary span included, so entering the editor never
 * resizes anything and a tile the operator leaves alone keeps the size it had.
 *
 * Pure: no store, no render.
 */
import type { GridCellSpan } from '../../grid-embed/embed-messages.js'
import type { TileSpan } from '../../grid/wall-spans.js'

export type WorkspaceSpanDraft = Readonly<Record<string, GridCellSpan>>

/** One tile's new size; 1×1 clears the entry. */
export function draftWithSpan(draft: WorkspaceSpanDraft, deviceId: number, span: TileSpan): WorkspaceSpanDraft {
  const { [String(deviceId)]: _dropped, ...rest } = draft
  return span.cw === 1 && span.ch === 1 ? rest : { ...rest, [String(deviceId)]: span }
}

/** Whether two arrangements hold the same sizes (an absent entry is 1×1). */
export function sameDraft(a: WorkspaceSpanDraft, b: WorkspaceSpanDraft): boolean {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)])
  for (const k of keys) {
    const x = a[k] ?? { cw: 1, ch: 1 }
    const y = b[k] ?? { cw: 1, ch: 1 }
    if (x.cw !== y.cw || x.ch !== y.ch) return false
  }
  return true
}

/**
 * What Done writes: nothing when the draft is the arrangement the wall started
 * with, else one entry per camera still on the wall (1×1 for a cleared one).
 */
export function spansToCommit(
  base: WorkspaceSpanDraft,
  draft: WorkspaceSpanDraft,
  deviceIds: readonly number[],
): ReadonlyArray<{ readonly deviceId: number; readonly span: GridCellSpan }> {
  if (sameDraft(base, draft)) return []
  return deviceIds.map((deviceId) => ({ deviceId, span: draft[String(deviceId)] ?? { cw: 1, ch: 1 } }))
}
