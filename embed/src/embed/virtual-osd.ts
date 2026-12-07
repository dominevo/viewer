/**
 * virtual-osd — the lines the hub composes for a camera (the OSD manager's
 * virtual layers) and how a tile draws them.
 *
 * The hub renders the text; a tile only places it at the layer's own anchor, in
 * the stack the other indicators share. Pure — no React (`use-virtual-osd` is
 * the hook, `TileVirtualLine` the chip).
 */
import type { StackItem } from '../../../src/components/camera/overlay/overlay-stack'
import type { OverlayAnchor } from './tile-overlays'
import { isOverlayAnchor } from './tile-overlays'

/** The event the OSD manager emits when a camera's lines change. Telemetry: it
 *  may be dropped, which is why the hook also polls. */
export const VIRTUAL_OSD_CHANGED_EVENT = 'osd.virtual-changed'

/** The poll that covers a dropped event: a line is at most this late. */
export const VIRTUAL_OSD_REFRESH_MS = 30_000

/** One rendered line, as `osdManager.getVirtualOsd` answers it. */
export interface VirtualOsdLine {
  readonly id: string
  readonly text: string
  readonly position: OverlayAnchor
}

/** The id a line has in a stack (`OverlayItemId`'s `virtual:<id>` member). */
export function virtualItemId(line: Pick<VirtualOsdLine, 'id'>): `virtual:${string}` {
  return `virtual:${line.id}`
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null
}

/**
 * Narrow the hub's answer into lines. A malformed entry, an empty text or a
 * repeated id is dropped on its own and the rest survives; an answer that is
 * not `{ lines: [...] }` is `null` (unknown), never an empty list.
 */
export function parseVirtualLines(raw: unknown): readonly VirtualOsdLine[] | null {
  if (!isRecord(raw) || !Array.isArray(raw.lines)) return null
  const seen = new Set<string>()
  const out: VirtualOsdLine[] = []
  for (const entry of raw.lines) {
    if (!isRecord(entry)) continue
    const { id, text, position } = entry
    if (typeof id !== 'string' || id.length === 0 || seen.has(id)) continue
    if (typeof text !== 'string' || text.length === 0) continue
    if (!isOverlayAnchor(position)) continue
    seen.add(id)
    out.push({ id, text, position })
  }
  return out
}

/** The stack rows of the lines: one chip per line, at the line's anchor. */
export function virtualStackItems(lines: readonly VirtualOsdLine[]): readonly StackItem[] {
  return lines.map((line) => ({ id: virtualItemId(line), anchor: line.position }))
}
