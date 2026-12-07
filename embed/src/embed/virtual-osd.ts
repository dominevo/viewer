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
import { emitDeviceLog } from './device-log'

const LOG_SCOPE = 'virtual-osd'

/** The hub's anchor names (`OsdVirtualAnchorEnum`) and the tile's. The hub
 *  speaks a 3x3 grid (`middle-*`), the tile has eight anchors. The tile has no
 *  centre-centre stack: that cell is the play / loading UI, so a line there
 *  would sit on top of it. `middle-center` therefore falls back to
 *  `top-center` and is logged, never dropped. */
const HUB_ANCHOR_TO_TILE: Readonly<Record<string, OverlayAnchor>> = {
  'top-left': 'top-left',
  'top-center': 'top-center',
  'top-right': 'top-right',
  'middle-left': 'left-center',
  'middle-center': 'top-center',
  'middle-right': 'right-center',
  'bottom-left': 'bottom-left',
  'bottom-center': 'bottom-center',
  'bottom-right': 'bottom-right',
}

/** The tile anchor of a hub anchor, or null when the hub sent a name it does
 *  not know. */
export function tileAnchorOf(hubAnchor: unknown): OverlayAnchor | null {
  if (typeof hubAnchor !== 'string') return null
  const mapped = HUB_ANCHOR_TO_TILE[hubAnchor]
  if (mapped !== undefined) return mapped
  return isOverlayAnchor(hubAnchor) ? hubAnchor : null
}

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
export function parseVirtualLines(raw: unknown, deviceId: number): readonly VirtualOsdLine[] | null {
  if (!isRecord(raw) || !Array.isArray(raw.lines)) return null
  const drop = (why: string, extra: Readonly<Record<string, unknown>> = {}): void =>
    emitDeviceLog(LOG_SCOPE, `virtual line dropped: ${why}`, deviceId, extra)
  const seen = new Set<string>()
  const out: VirtualOsdLine[] = []
  for (const entry of raw.lines) {
    if (!isRecord(entry)) {
      drop('not an object')
      continue
    }
    const { id, text, position } = entry
    if (typeof id !== 'string' || id.length === 0) {
      drop('no id')
      continue
    }
    if (seen.has(id)) {
      drop('duplicate id', { id })
      continue
    }
    if (typeof text !== 'string' || text.length === 0) {
      drop('no text', { id })
      continue
    }
    const anchor = tileAnchorOf(position)
    if (anchor === null) {
      drop('unknown anchor', { id, position: String(position) })
      continue
    }
    if (position === 'middle-center') {
      emitDeviceLog(LOG_SCOPE, 'virtual line moved: middle-center has no tile anchor, drawn at top-center', deviceId, { id })
    }
    seen.add(id)
    out.push({ id, text, position: anchor })
  }
  return out
}

/** The stack rows of the lines: one chip per line, at the line's anchor. */
export function virtualStackItems(lines: readonly VirtualOsdLine[]): readonly StackItem[] {
  return lines.map((line) => ({ id: virtualItemId(line), anchor: line.position }))
}
