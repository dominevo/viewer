/**
 * planning#1234: a rule's `conditions.lockUsers` / `conditions.lockMethods` survive parse -> draft -> save.
 *
 * Keep-only mirror (no editor). An unmirrored key is stripped by Zod and a phone save re-emits `conditions`
 * whole, so "only these lock users" would silently become "anyone". A member this build cannot decode drops the
 * whole rule, so an unknown method string or an extra field on a user must still parse.
 */
import { describe, expect, it } from 'vitest'
import { NcConditionDescriptorSchema, NcConditionsSchema, NcRuleSchema } from '../../../data/notification-center.js'
import type { NcConditionDescriptor } from '../../../data/notification-center.js'
import { formToInput, inputToForm } from '../rule-editor.js'

const LOCK_USERS = [{ name: 'Anna' }, { ref: { deviceId: 7, userRef: 'u-2' }, futureField: 1 }]
const LOCK_METHODS = ['pin', 'face', 'some-future-method']

const RULE = {
  id: 'r1',
  createdBy: 'u',
  createdAt: 1,
  updatedAt: 1,
  name: 'Serratura',
  enabled: true,
  delivery: 'device-event',
  targets: [{ targetId: 't' }],
  priority: 5,
  throttle: { cooldownSec: 0 },
  conditions: { sensorKinds: ['lock'], lockUsers: LOCK_USERS, lockMethods: LOCK_METHODS },
}

const OTHER: NcConditionDescriptor = NcConditionDescriptorSchema.parse({
  id: 'sensorKinds',
  group: 'device',
  label: 'Kinds',
  valueType: 'stringList',
  operator: 'in',
  appliesTo: ['device-event'],
  phase: 'P2',
})

describe('lock conditions round-trip', () => {
  it('the mirror parses both keys, tolerating unknown methods and extra fields', () => {
    const parsed = NcConditionsSchema.parse({ lockUsers: LOCK_USERS, lockMethods: LOCK_METHODS })
    expect(parsed.lockUsers).toEqual(LOCK_USERS)
    expect(parsed.lockMethods).toEqual(LOCK_METHODS)
  })

  it('lockUsers.ref keeps the slot the hub writes (an integer deviceId, a userRef) and any extra field', () => {
    const ref = { deviceId: 7, userRef: 'u-2', futureField: true }
    expect(NcConditionsSchema.parse({ lockUsers: [{ ref }] }).lockUsers).toEqual([{ ref }])
  })

  it('lockUsers.ref is the hub shape: a ref without a numeric deviceId is not one the hub ever writes', () => {
    expect(NcConditionsSchema.safeParse({ lockUsers: [{ ref: { deviceId: 'seven', userRef: 'u' } }] }).success).toBe(false)
    expect(NcConditionsSchema.safeParse({ lockUsers: [{ ref: { userRef: 'u' } }] }).success).toBe(false)
  })

  it('a rule with an unknown lock method is not dropped', () => {
    expect(NcRuleSchema.safeParse(RULE).success).toBe(true)
  })

  it('parse -> draft -> save keeps both keys, with a catalogue that lists neither', () => {
    const form = inputToForm(NcRuleSchema.parse(RULE))
    const input = formToInput(form, { catalog: [OTHER] })
    expect(input.conditions.lockUsers).toEqual(LOCK_USERS)
    expect(input.conditions.lockMethods).toEqual(LOCK_METHODS)
  })

  it('parse -> draft -> save keeps both keys with no catalogue', () => {
    const input = formToInput(inputToForm(NcRuleSchema.parse(RULE)))
    expect(input.conditions.lockUsers).toEqual(LOCK_USERS)
    expect(input.conditions.lockMethods).toEqual(LOCK_METHODS)
  })
})
