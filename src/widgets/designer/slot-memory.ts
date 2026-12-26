/**
 * What the last slot picked left out of a draft (planning#1653), so another slot or a roomier style brings it back unless the
 * person edited it meanwhile. Pure — no React.
 */
import type { DeviceValueOption } from '@dominevo/types'

import { mostValues } from './slot-styles.js'
import { withUnit } from './value-units.js'
import { tapsFor } from './widget-design-rules.js'
import { withVariant, type WidgetDraft } from './widget-draft.js'

/** The last slot picked: the draft it was picked for, and what became of it there. */
export interface Slotted {
  readonly from: WidgetDraft
  readonly to: WidgetDraft
}

/** The values are the ones the slot kept, or all of them brought back by `withRoom`: nobody edited them. */
function sameValues(draft: WidgetDraft, { from, to }: Slotted): boolean {
  return draft.bindings === to.bindings || draft.bindings === from.bindings
}

/** How many values are out because the shape has no room for them; none once they are edited, or where there is room for more. */
export function leftOutOf(draft: WidgetDraft, slotted: Slotted | null): number {
  if (slotted === null || !sameValues(draft, slotted)) return 0
  const out = slotted.from.bindings.length - draft.bindings.length
  return out > 0 && mostValues(draft) <= draft.bindings.length ? out : 0
}

/** The draft with every value the slot left out, when its style now draws them all. */
export function withRoom(draft: WidgetDraft, slotted: Slotted | null): WidgetDraft {
  if (slotted === null || draft.type !== slotted.from.type || !sameValues(draft, slotted)) return draft
  const { bindings } = slotted.from
  return mostValues(draft) >= bindings.length ? { ...draft, bindings } : draft
}

type Units = Pick<WidgetDraft, 'showUnit' | 'showRangeUnit' | 'showTrendUnit'>

/** The unit's switches as they were before the slot, unless one was touched since. */
function unitsBefore(draft: WidgetDraft, { from, to }: Slotted): Units {
  const { showUnit, showRangeUnit, showTrendUnit } = draft.showUnit === to.showUnit && draft.showRangeUnit === to.showRangeUnit ? from : draft
  return { showUnit, showRangeUnit, showTrendUnit }
}

/**
 * The draft to put in the next slot: as it is now, with what the last slot left out. A type the slot turned into a plain
 * value comes back only with its own value and style untouched: its ends say nothing of another value.
 */
export function beforeSlot(draft: WidgetDraft, slotted: Slotted | null, main: DeviceValueOption | undefined): WidgetDraft {
  if (slotted === null || draft.type !== slotted.to.type) return draft
  const { to } = slotted
  // The numbers typed for the old draft keep their meaning in the unit picked since.
  const from = draft.unit === to.unit ? slotted.from : withUnit(slotted.from, draft.unit, main)
  const values = sameValues(draft, slotted)
  const styled = draft.variant !== to.variant
  const units = unitsBefore(draft, slotted)
  if (from.type !== to.type) {
    if (!values || styled) return draft
    const { name, color, icon, precision } = draft
    const tap = draft.tap !== to.tap && tapsFor(from.type).includes(draft.tap) ? draft.tap : from.tap
    return { ...from, name, color, icon, precision, tap, ...units }
  }
  const scaled: WidgetDraft = { ...draft, scale: draft.scale === to.scale ? from.scale : draft.scale }
  const restyled = styled || from.variant === to.variant || (from.variant === 'zones' && !values) ? draft : { ...withVariant(scaled, from.variant), zones: from.zones }
  return {
    ...restyled,
    ...units,
    bindings: values ? from.bindings : draft.bindings,
    title: draft.title === to.title ? from.title : draft.title,
    showToday: draft.showToday === to.showToday ? from.showToday : draft.showToday,
  }
}
