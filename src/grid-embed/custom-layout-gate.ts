/**
 * What an embed page is told about a Custom layout (planning#1211).
 *
 * A page built before Custom existed cannot draw it, and an unknown layout
 * would leave its wall blank. So the page's INITIAL config never carries
 * 'custom', and the live `setLayout` carries it only once the page's ready
 * report named `setSizes` (the hot command). Until then a Custom wall stays on
 * Auto.
 */
import type { GridLayout } from '../store/grid-store.js'

/** The layout injected into the page's initial config: never 'custom'. */
export function initialPageLayout(layout: GridLayout): 'auto' | number {
  return layout === 'custom' ? 'auto' : layout
}

/** The layout sent live: 'custom' only to a page that implements `setSizes`. */
export function livePageLayout(layout: GridLayout, hotSizes: boolean): GridLayout {
  return layout === 'custom' && !hotSizes ? 'auto' : layout
}
