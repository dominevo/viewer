/**
 * Every design the designer can write is accepted by the schema the hub PUBLISHES (`@dominevo/types`), and stays
 * inside the tree bounds the hub refuses a write over (planning#1399). A preset that drifts from the hub fails here.
 */
import { describe, expect, it } from 'vitest'
import { WidgetDesignSchema, widgetDesignBoundsViolation } from '@dominevo/types/client'
import { designFromDraft, newDraft, type WidgetDraft } from '../widget-draft.js'
import { planSave } from '../widget-save.js'

const TEMPLATES = ['device-state', 'value', 'gauge', 'multi', 'camera-snapshot'] as const

const bindings = (template: (typeof TEMPLATES)[number]): WidgetDraft['bindings'] =>
  template === 'multi'
    ? [1, 2, 3, 4].map((deviceId) => ({ key: 'main', deviceId, cap: 'sensor', path: 'level', label: `Row ${String(deviceId)}` }))
    : [{ key: 'main', deviceId: 7, cap: 'sensor', path: 'level' }]

function draftsOf(template: (typeof TEMPLATES)[number]): readonly WidgetDraft[] {
  const base: WidgetDraft = { ...newDraft('w1'), name: 'Tank', template, bindings: bindings(template) }
  if (template !== 'gauge') return [base, { ...base, color: 'live', unit: 'kWh', precision: 1 }]
  return [
    base,
    { ...base, unit: '%', precision: 0, rangeMin: { kind: 'fixed', text: '0' }, rangeMax: { kind: 'fixed', text: '100' } },
    { ...base, rangeMin: { kind: 'device', binding: { key: 'min', deviceId: 8, cap: 'sensor', path: 'low' } }, rangeMax: { kind: 'device', binding: { key: 'max', deviceId: 9, cap: 'sensor', path: 'cap' } } },
  ]
}

describe('what the designer writes, against the published hub schema', () => {
  it.each(TEMPLATES.flatMap((template) => draftsOf(template).map((draft, index) => [template, index, draft] as const)))('%s #%i', (_template, _index, draft) => {
    const design = designFromDraft(draft)
    const parsed = WidgetDesignSchema.safeParse(design)
    expect(parsed.success, parsed.success ? '' : JSON.stringify(parsed.error.issues)).toBe(true)
    if (parsed.success) {
      expect(widgetDesignBoundsViolation(parsed.data)).toBeNull()
      expect(planSave(undefined, true, draft).kind).toBe('ok')
    }
  })
})
