/**
 * planning#1662: a rule's `conditions.serviceValue` ("only while this service says so") survives parse -> draft ->
 * save, and what a newer hub adds to it never drops the rule. planning#1671, #1636: the alarm's lock event and the
 * rule's own time in front are read too.
 */
import { describe, expect, it } from 'vitest'
import { NcRuleSchema, NcSystemEventKindSchema, NcTemplateCatalogResultSchema } from '../../../data/notification-center.js'
import { formToInput, inputToForm } from '../rule-editor.js'

const GATE = {
  ref: { service: 'sample', item: 'i-1', value: 'level', args: { day: 1 } },
  operator: 'gt',
  value: 3,
  unit: 'm',
  whenUnknown: 'notify',
  futureField: true,
}

const RULE = {
  id: 'r1',
  createdBy: 'u',
  createdAt: 1,
  updatedAt: 1,
  name: 'Rule',
  enabled: true,
  delivery: 'immediate',
  targets: [{ targetId: 't' }],
  priority: 3,
  throttle: { cooldownSec: 0 },
  conditions: { classes: ['person'], serviceValue: GATE },
}

describe('what a newer hub writes on a rule', () => {
  it('keeps the service condition, with a catalogue that does not list it and with none', () => {
    const form = inputToForm(NcRuleSchema.parse(RULE))
    expect(formToInput(form).conditions.serviceValue).toEqual(GATE)
    expect(formToInput(form, { catalog: [] }).conditions.serviceValue).toEqual(GATE)
  })

  it('reads the time in front, and a value it does not know costs only that value', () => {
    expect(NcRuleSchema.parse({ ...RULE, keepInFrontMin: 2 }).keepInFrontMin).toBe(2)
    const parsed = NcRuleSchema.safeParse({ ...RULE, keepInFrontMin: 'long' })
    expect(parsed.success && parsed.data.keepInFrontMin).toBeUndefined()
  })

  it('knows the lock the alarm did not lock', () => {
    expect(NcSystemEventKindSchema.safeParse('alarm-lock-failed').success).toBe(true)
  })

  it('loses only the template variable it cannot read, never the whole vocabulary', () => {
    const known = { name: 'lock', label: 'Lock', example: 'Door', group: 'subject', families: ['rule'] }
    const served = { vars: [known, { ...known, name: 'later', systemEventKinds: ['some-future-kind'] }] }
    expect(NcTemplateCatalogResultSchema.parse(served).vars).toEqual([known])
  })
})
