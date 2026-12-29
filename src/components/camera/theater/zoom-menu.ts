/**
 * zoom-menu — the zoom preset list and the pick rule, shared by the floating
 * tools (full) and the compact bar (planning#1260), so both reach the same
 * spans and "Auto" through one definition.
 */
import { zoomSpanLabel, zoomIndicesByRange } from '../../../timeline/zoom-levels.js'
import { formatZoomSpan, type ZoomSpanTranslator } from '../../../timeline/zoom-range-label.js'
import type { TimelineZoomMode } from './timeline-zoom-mode.js'

export type ZoomMenuValue = number | 'auto'

export interface ZoomMenuOption {
  readonly value: ZoomMenuValue
  readonly label: string
}

/** Auto first, then every preset span shortest to longest. */
export function zoomMenuOptions(autoLabel: string, t: ZoomSpanTranslator): readonly ZoomMenuOption[] {
  return [
    { value: 'auto', label: autoLabel },
    ...zoomIndicesByRange().map((index) => ({
      value: index,
      label: formatZoomSpan(zoomSpanLabel(index), t),
    })),
  ]
}

/** The entry that is selected for the current mode and index. */
export function zoomMenuValue(mode: TimelineZoomMode, index: number): ZoomMenuValue {
  return mode === 'auto' ? 'auto' : index
}

/** A pick: Auto sets the mode only; a span fixes the mode, then the index. */
export function applyZoomPick(
  value: ZoomMenuValue,
  setMode: (mode: TimelineZoomMode) => void,
  setIndex: (index: number) => void,
): void {
  if (value === 'auto') {
    setMode('auto')
    return
  }
  setMode('fixed')
  setIndex(value)
}
