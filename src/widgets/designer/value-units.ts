/**
 * The unit a widget is shown in, against the values it reads (planning#1617): which units may be picked, a unit that no
 * longer fits, and what was typed in one unit when another is picked. Pure — no React.
 */
import type { DeviceValueOption } from '@dominevo/types'

import { splitReading } from './preview-content.js'
import { convertShown, unitsFor } from './unit-scales.js'
import { parseFixed, type DraftRangeEnd, type WidgetDraft } from './widget-draft.js'

/** The values behind a draft's bindings as the hub answered them; `undefined` for one it has not answered. */
export type PickedOptions = readonly (DeviceValueOption | undefined)[]

/** The one quantity every picked value measures, or `undefined` when they differ or one is unknown. */
function sharedQuantity(options: PickedOptions): string | undefined {
  const first = options[0]?.quantity
  return options.every((option) => option?.quantity === first) ? first : undefined
}

/** The units a draft's values can all be shown in. Empty: nothing to choose, so no choice is shown. */
export function unitChoices(options: PickedOptions): readonly string[] {
  return unitsFor(sharedQuantity(options))
}

/** The unit the hub shows a value in on its own ("12.5 °C" is °C). */
export function hubUnitOf(option: DeviceValueOption | undefined): string | null {
  return splitReading(option?.reading ?? null, null).unit
}

/** The draft without a unit its (answered) values cannot be shown in: Auto again. */
export function withFittingUnit(draft: WidgetDraft, options: PickedOptions): WidgetDraft {
  return draft.unit === null || unitChoices(options).includes(draft.unit) ? draft : { ...draft, unit: null }
}

/** A typed number is written the way a person would: at most two decimals, none that say nothing. */
export function typedNumber(value: number): string {
  return String(Number(value.toFixed(2)))
}

/** Another unit: the numbers typed in the old one keep their meaning. */
export function withUnit(draft: WidgetDraft, unit: string | null, main: DeviceValueOption | undefined): WidgetDraft {
  const hub = hubUnitOf(main)
  const move = (end: DraftRangeEnd): DraftRangeEnd => {
    const typed = end.kind === 'fixed' ? parseFixed(end.text) : null
    const moved = typed === null ? null : convertShown(typed, main?.quantity, draft.unit ?? hub, unit ?? hub)
    return moved === null ? end : { kind: 'fixed', text: typedNumber(moved) }
  }
  return { ...draft, unit, rangeMin: move(draft.rangeMin), rangeMax: move(draft.rangeMax), zones: draft.zones.map(move) }
}
