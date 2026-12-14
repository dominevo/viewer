import type { GridLayout } from '../../store/grid-store.js'

export type LayoutChoice = 'auto' | '2' | '3' | '4'

/** A shared link has no size editor behind it, so a Custom wall is shared as Auto. */
export function layoutToChoice(layout: GridLayout): LayoutChoice {
  if (layout === 'custom') return 'auto'
  if (layout === 2) return '2'
  if (layout === 3) return '3'
  if (layout === 4) return '4'
  return 'auto'
}
