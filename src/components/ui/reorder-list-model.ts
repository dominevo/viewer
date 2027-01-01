/** The arithmetic of a list put in order by a finger, pure. */

/** The place a row carried `dy` points from `from` is dropped on, in a list of `count` rows of one height. */
export function dropIndex(from: number, dy: number, rowHeight: number, count: number): number {
  return Math.max(0, Math.min(count - 1, from + Math.round(dy / rowHeight)))
}

export function moved<T>(items: readonly T[], from: number, to: number): readonly T[] {
  const without = items.filter((_, index) => index !== from)
  return [...without.slice(0, to), ...items.slice(from, from + 1), ...without.slice(to)]
}

/** How far the row at `index` stands aside while the one at `from` is held over `to`. */
export function shiftOf(index: number, from: number, to: number, rowHeight: number): number {
  if (from < to) return index > from && index <= to ? -rowHeight : 0
  return index >= to && index < from ? rowHeight : 0
}
