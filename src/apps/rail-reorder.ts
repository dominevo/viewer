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

/** Where the drop indicator line sits: above the target when moving up, below it when moving down. */
export function indicatorY(slots: readonly RailSlot[], draggedIndex: number, targetIndex: number): number | null {
  const target = slots[targetIndex]
  if (target === undefined || targetIndex === draggedIndex) return null
  return targetIndex > draggedIndex ? target.y + target.height : target.y
}
