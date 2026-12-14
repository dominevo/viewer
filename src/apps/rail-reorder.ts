/**
 * rail-reorder — the geometry of dragging an app inside the desktop rail (planning#1238), pure.
 * The entries are stacked in one column; a drag moves the lifted entry by `dy` from where it sat.
 */

export interface RailSlot {
  /** Top of the entry in the column. */
  readonly y: number
  readonly height: number
}

/** The index the lifted entry would land on: the slot whose centre is nearest to the lifted entry's centre. */
export function dropIndexFor(slots: readonly RailSlot[], draggedIndex: number, dy: number): number {
  const dragged = slots[draggedIndex]
  if (dragged === undefined) return draggedIndex
  const centre = dragged.y + dragged.height / 2 + dy
  let best = draggedIndex
  let bestDistance = Number.POSITIVE_INFINITY
  slots.forEach((slot, index) => {
    const distance = Math.abs(slot.y + slot.height / 2 - centre)
    if (distance < bestDistance) {
      best = index
      bestDistance = distance
    }
  })
  return best
}

/** The distance from one slot's top to the next one's (the entry plus the gap between entries). */
export function slotStride(slots: readonly RailSlot[]): number {
  const first = slots[0]
  const second = slots[1]
  if (first === undefined) return 0
  return second === undefined ? first.height : second.y - first.y
}

/**
 * How far entry `index` moves, while one entry is carried from `from` toward `target`, to open the gap
 * where it would land: the entries it passes step one slot back the way it came, so the list stays
 * whole and nothing sits under the carried entry but the gap.
 */
export function shiftFor(index: number, from: number, target: number, stride: number): number {
  if (index === from) return 0
  if (target > from && index > from && index <= target) return -stride
  if (target < from && index >= target && index < from) return stride
  return 0
}
