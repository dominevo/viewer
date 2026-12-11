/**
 * A rule's `conditions.sensorDwell` (planning#1145) survives opening it in the editor and saving it.
 *
 * Zod strips a key the mirror does not declare, and `buildConditions` re-parses the conditions: an unmirrored
 * `sensorDwell` is a condition an edit from the phone silently deletes, or (worse) a dwell rule turned into
 * "every change" because the stripped rule still parses. The descriptor's `valueType` is mirrored too, or the
 * whole descriptor is dropped from the served catalogue and the key is pruned as "not applicable".
 */
import { describe, expect, it } from 'vitest'
import { NcConditionDescriptorSchema, NcConditionsSchema, NcRuleSchema } from '../../../data/notification-center.js'
import type { NcConditionDescriptor, NcRule } from '../../../data/notification-center.js'
import { formToInput, inputToForm } from '../rule-editor.js'

const DWELL = { state: 'raised', afterSec: 600, repeatEverySec: 1800, maxRepeats: 3, notifyOnEnd: true } as const

const RULE = {
  id: 'r1',
  createdBy: 'u',
  createdAt: 1,
  updatedAt: 1,
  name: 'Porta aperta',
  enabled: true,
  delivery: 'device-event',
  targets: [{ targetId: 't' }],
  priority: 5,
  throttle: { cooldownSec: 0 },
  conditions: { sensorKinds: ['contact'], sensorDwell: DWELL },
} as const

const SERVED = {
  id: 'sensorDwell',
  group: 'device',
  label: 'Stays in a state',
  valueType: 'sensorDwell',
  operator: 'in',
  appliesTo: ['device-event'],
  phase: 'P2',
}

describe('sensorDwell round-trip', () => {
  it('the mirror parses every field', () => {
    expect(NcConditionsSchema.parse({ sensorDwell: DWELL }).sensorDwell).toEqual(DWELL)
    expect(NcConditionsSchema.safeParse({ sensorDwell: { state: 'both', afterSec: 5 } }).success).toBe(false)
    expect(NcConditionsSchema.safeParse({ sensorDwell: { state: 'raised', afterSec: 0 } }).success).toBe(false)
  })

  it('the served descriptor decodes (else the catalogue drops it and a save prunes the key)', () => {
    expect(NcConditionDescriptorSchema.safeParse(SERVED).success).toBe(true)
  })

  it('open -> save keeps sensorDwell and does not invent a transition', () => {
    const descriptor: NcConditionDescriptor = NcConditionDescriptorSchema.parse(SERVED)
    const rule: NcRule = NcRuleSchema.parse(RULE)
    const input = formToInput(inputToForm(rule), { catalog: [descriptor] })
    expect(input.conditions.sensorDwell).toEqual(DWELL)
    expect(input.conditions).not.toHaveProperty('sensorTransition')
  })

  it('open -> save keeps it with no catalogue to judge against', () => {
    const input = formToInput(inputToForm(NcRuleSchema.parse(RULE)))
    expect(input.conditions.sensorDwell).toEqual(DWELL)
  })
})
