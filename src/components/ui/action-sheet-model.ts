/** ActionSheet, pure: how tall the rows are drawn when they do not all fit (planning#1577). */

/** The fewest whole rows worth showing above the half one. */
const MIN_WHOLE_ROWS = 1

/**
 * The height that ends the view half-way through a row, so that it is plain there are more below: whole rows plus a
 * half, as many as `room` holds. `undefined` when every row fits, or when there is no room for one and a half.
 */
export function peekHeight(rowHeights: readonly number[], room: number): number | undefined {
  const tops = rowHeights.map((_, i) => rowHeights.slice(0, i).reduce((sum, h) => sum + h, 0))
  const content = rowHeights.reduce((sum, h) => sum + h, 0)
  // A pixel is the layout's rounding, not a hidden row.
  if (content - room <= 1) return undefined
  return tops
    .map((top, i) => top + (rowHeights[i] ?? 0) / 2)
    .slice(MIN_WHOLE_ROWS)
    .findLast((cut) => cut <= room)
}
