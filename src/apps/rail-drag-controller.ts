/**
 * rail-drag-controller — the pointer logic of dragging an app inside the desktop rail (planning#1238),
 * free of React so it can be exercised with a fake event target. A mouse or pen press that moves past a
 * small threshold lifts the entry, the pointer carries it, and a release reports the drop; a touch or a
 * non-primary button never starts one, and `pointercancel` drops nothing. A press that became a drag
 * must not also select the app (`consumedClick`), and a mouse that holds still must not open the sheet
 * from the long press (`allowsLongPress`): the right click opens it there.
 */
import { dropIndexFor, slotStride, type RailSlot } from './rail-reorder.js'

export const DRAG_THRESHOLD = 6
/** How long the click that follows a drag is still ignored. */
export const CLICK_SWALLOW_MS = 300

export interface RailDragState {
  readonly id: string
  /** How far the pointer has carried the entry from its slot. */
  readonly dy: number
  /** Where the entry sits in the list, and where it would land. */
  readonly from: number
  readonly target: number
  /** One slot's height plus the gap: how far the entries it passes step aside. */
  readonly stride: number
}

export interface RailDomEvent {
  readonly clientY?: number
  preventDefault(): void
}

/** What the controller needs of `document`. */
export interface RailEventTarget {
  addEventListener(type: string, listener: (ev: RailDomEvent) => void): void
  removeEventListener(type: string, listener: (ev: RailDomEvent) => void): void
}

export interface RailPointerInput {
  readonly clientY?: number
  readonly pointerType?: string
  readonly button?: number
}

export interface RailDragOptions {
  readonly target: RailEventTarget
  readonly getIds: () => readonly string[]
  readonly onDrop: (id: string, toIndex: number) => void
  readonly onChange: (state: RailDragState | null) => void
  /**
   * Where an entry sits right now. A reorder moves the DOM nodes without laying them out again, so the
   * slots remembered from `setSlot` go stale after the first drop; the press reads them afresh.
   */
  readonly measure?: (id: string) => RailSlot | undefined
}

export interface RailDragController {
  setSlot(id: string, slot: RailSlot): void
  pointerDown(id: string, input: RailPointerInput): void
  /** A press that was a drag (or just ended one) is not a selection. */
  consumedClick(): boolean
  /** A mouse or pen reaches "Edit apps" by right click, never by holding; a touch keeps the long press. */
  allowsLongPress(): boolean
  dispose(): void
}

export function createRailDrag(options: RailDragOptions): RailDragController {
  const { target, getIds, onDrop, onChange, measure } = options
  const slots = new Map<string, RailSlot>()
  let stop: (() => void) | null = null
  let dragging = false
  let swallow = false
  let swallowTimer: ReturnType<typeof setTimeout> | null = null
  let lastPointerType: string | undefined

  const settle = (): void => {
    stop?.()
    if (!dragging) return
    dragging = false
    swallow = true
    if (swallowTimer !== null) clearTimeout(swallowTimer)
    swallowTimer = setTimeout(() => {
      swallow = false
      swallowTimer = null
    }, CLICK_SWALLOW_MS)
    onChange(null)
  }

  return {
    setSlot: (id, slot) => void slots.set(id, slot),
    pointerDown: (id, { clientY, pointerType, button }) => {
      lastPointerType = pointerType
      if (clientY === undefined || pointerType === 'touch' || (button !== undefined && button !== 0)) return
      stop?.()
      const startY = clientY
      if (measure !== undefined) {
        for (const key of getIds()) {
          const fresh = measure(key)
          if (fresh !== undefined) slots.set(key, fresh)
        }
      }
      const geometry = (): { index: number; list: RailSlot[] } => {
        const ids = getIds()
        return { index: ids.indexOf(id), list: ids.map((key) => slots.get(key) ?? { y: 0, height: 0 }) }
      }
      const move = (ev: RailDomEvent): void => {
        const dy = (ev.clientY ?? startY) - startY
        if (!dragging && Math.abs(dy) < DRAG_THRESHOLD) return
        dragging = true
        const { index, list } = geometry()
        onChange({ id, dy, from: index, target: dropIndexFor(list, index, dy), stride: slotStride(list) })
      }
      const up = (ev: RailDomEvent): void => {
        const wasDragging = dragging
        settle()
        if (!wasDragging) return
        const { index, list } = geometry()
        const to = dropIndexFor(list, index, (ev.clientY ?? startY) - startY)
        if (to !== index) onDrop(id, to)
      }
      const cancel = (): void => settle()
      // The glyph is an <img>: the browser would start its own image drag and cancel the pointer.
      const noNativeDrag = (ev: RailDomEvent): void => ev.preventDefault()
      target.addEventListener('dragstart', noNativeDrag)
      target.addEventListener('pointermove', move)
      target.addEventListener('pointerup', up)
      target.addEventListener('pointercancel', cancel)
      stop = () => {
        target.removeEventListener('dragstart', noNativeDrag)
        target.removeEventListener('pointermove', move)
        target.removeEventListener('pointerup', up)
        target.removeEventListener('pointercancel', cancel)
        stop = null
      }
    },
    consumedClick: () => swallow || dragging,
    allowsLongPress: () => lastPointerType !== 'mouse' && lastPointerType !== 'pen',
    dispose: () => {
      stop?.()
      if (swallowTimer !== null) clearTimeout(swallowTimer)
    },
  }
}

/** Right click on an entry opens "Edit apps" instead of the browser menu. Opening is idempotent, so a touch long press that fires this AND `onLongPress` opens the sheet once. */
export function bindContextMenu(node: RailEventTarget, open: () => void): () => void {
  const handler = (ev: RailDomEvent): void => {
    ev.preventDefault()
    open()
  }
  node.addEventListener('contextmenu', handler)
  return () => node.removeEventListener('contextmenu', handler)
}
