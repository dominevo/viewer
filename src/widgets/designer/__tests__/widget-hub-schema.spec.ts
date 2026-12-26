/**
 * Every design the designer can write is accepted by the schema the hub PUBLISHES (`@dominevo/types`), and stays
 * inside the tree bounds the hub refuses a write over (planning#1399). A design that drifts from the hub fails here.
 */
import { describe, expect, it } from 'vitest'
import { WidgetDesignSchema, widgetDesignBoundsViolation } from '@dominevo/types/client'
import { WIDGET_PLACES, formatsOf, type WidgetFamily, type WidgetPlace, type WidgetType } from '../create-flow.js'
import { stylesFor, typesFor } from '../slot-styles.js'
import { designFromDraft, newDraft, withVariant, type WidgetDraft } from '../widget-draft.js'
import { planSave } from '../widget-save.js'

const bindingsOf = (type: WidgetType): WidgetDraft['bindings'] =>
  type === 'list'
    ? [1, 2, 3, 4].map((deviceId) => ({ key: 'main', deviceId, cap: 'sensor', path: 'level', label: `Row ${String(deviceId)}` }))
    : [{ key: 'main', deviceId: 7, cap: 'sensor', path: 'level' }]

function draftsOf(place: WidgetPlace, families: readonly WidgetFamily[], type: WidgetType): readonly WidgetDraft[] {
  const base: WidgetDraft = { ...newDraft('w1', place, type), families, name: 'Tank', bindings: bindingsOf(type) }
  const variants = stylesFor(type, families).map((variant) => withVariant(base, variant))
  if (type !== 'gauge') return [...variants, { ...base, showUnit: true }, { ...base, color: 'live', unit: 'kWh', precision: 1 }]
  return [
    ...variants,
    { ...base, unit: '%', precision: 0, rangeMin: { kind: 'fixed', text: '0' }, rangeMax: { kind: 'fixed', text: '100' } },
    { ...base, rangeMin: { kind: 'device', binding: { key: 'min', deviceId: 8, cap: 'sensor', path: 'low' } }, rangeMax: { kind: 'device', binding: { key: 'max', deviceId: 9, cap: 'sensor', path: 'cap' } } },
  ]
}

/** Every slot on its own, as a new widget has it, and all of a place together, as widgets saved before have them. */
const SLOTS = WIDGET_PLACES.flatMap((place) => [...formatsOf(place).map((family) => [family]), formatsOf(place)].map((families) => ({ place, families })))

const CASES = SLOTS.flatMap(({ place, families }) =>
  typesFor(families).flatMap((type) => draftsOf(place, families, type).map((draft, index) => [`${place} ${families.join('+')}`, type, index, draft] as const)),
)

describe('what the designer writes, against the published hub schema', () => {
  it.each(CASES)('%s %s #%i', (_slot, _type, _index, draft) => {
    const design = designFromDraft(draft)
    const parsed = WidgetDesignSchema.safeParse(design)
    expect(parsed.success, parsed.success ? '' : JSON.stringify(parsed.error.issues)).toBe(true)
    if (parsed.success) {
      expect(widgetDesignBoundsViolation(parsed.data)).toBeNull()
      expect(planSave(undefined, true, draft).kind).toBe('ok')
    }
  })
})
