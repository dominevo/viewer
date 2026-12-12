/**
 * A rule's `conditions.deviceReading` (planning#1145, D1169) survives opening it in the editor and saving it.
 *
 * Zod strips a key the mirror does not declare, and `buildConditions` re-parses the conditions: an unmirrored
 * `deviceReading` is a gate an edit from the phone silently deletes, turning "only while it rains" into
 * "always". The descriptor's `valueType` is mirrored too, or the served catalogue drops the descriptor.
 */
import { describe, expect, it } from 'vitest'
import { NcConditionDescriptorSchema, NcConditionsSchema, NcRuleSchema } from '../../../data/notification-center.js'
import type { NcConditionDescriptor } from '../../../data/notification-center.js'
import { formToInput, inputToForm } from '../rule-editor.js'

const THRESHOLD = { deviceId: 7, cap: 'weather', fieldPath: 'rain.rate', operator: 'gt', value: 5, unit: 'mm' } as const
const RANGE = { deviceId: 7, cap: 'weather', fieldPath: 'temp', operator: 'outside', value: [2, 30] } as const

const ruleWith = (deviceReading: unknown) => ({
  id: 'r1',
  createdBy: 'u',
  createdAt: 1,
  updatedAt: 1,
  name: 'Rain',
  enabled: true,
  delivery: 'immediate',
  targets: [{ targetId: 't' }],
  priority: 5,
  throttle: { cooldownSec: 0 },
  conditions: { deviceReading },
})

const SERVED = {
  id: 'deviceReading',
  group: 'scope',
  label: 'Device reading',
  valueType: 'deviceReading',
  operator: 'in',
  appliesTo: ['immediate'],
  phase: 'P2',
}

describe('deviceReading round-trip', () => {
  it('the mirror parses a number and a range, and refuses the wrong shape', () => {
    expect(NcConditionsSchema.parse({ deviceReading: THRESHOLD }).deviceReading).toEqual(THRESHOLD)
    expect(NcConditionsSchema.parse({ deviceReading: RANGE }).deviceReading).toEqual(RANGE)
    expect(NcConditionsSchema.safeParse({ deviceReading: { ...THRESHOLD, value: [1, 2] } }).success).toBe(false)
    expect(NcConditionsSchema.safeParse({ deviceReading: { ...RANGE, value: 3 } }).success).toBe(false)
    expect(NcConditionsSchema.safeParse({ deviceReading: { ...THRESHOLD, operator: 'eq' } }).success).toBe(false)
  })

  it('the served descriptor decodes', () => {
    expect(NcConditionDescriptorSchema.safeParse(SERVED).success).toBe(true)
  })

  it.each([THRESHOLD, RANGE])('open -> save keeps deviceReading %#', (reading) => {
    const descriptor: NcConditionDescriptor = NcConditionDescriptorSchema.parse(SERVED)
    const rule = NcRuleSchema.parse(ruleWith(reading))
    const input = formToInput(inputToForm(rule), { catalog: [descriptor] })
    expect(input.conditions.deviceReading).toEqual(reading)
  })

  it('open -> save keeps it with no catalogue to judge against', () => {
    const input = formToInput(inputToForm(NcRuleSchema.parse(ruleWith(THRESHOLD))))
    expect(input.conditions.deviceReading).toEqual(THRESHOLD)
  })
})
