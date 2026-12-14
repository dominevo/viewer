/**
 * planning#1224: `conditions.applianceCycle` and `systemEventDelivery.onSchedule.verbatim` survive parse -> draft -> save.
 *
 * Keep-only mirrors (no editor). An unmirrored key is stripped by Zod and a phone save re-emits the block whole, so
 * the operator's cycle floor / verbatim scheduled send would silently disappear. Both stay lenient: a field this
 * build cannot decode must never drop the rule.
 */
import { describe, expect, it } from 'vitest'
import { NcConditionDescriptorSchema, NcConditionsSchema, NcRuleSchema } from '../../../data/notification-center.js'
import type { NcConditionDescriptor } from '../../../data/notification-center.js'
import { formToInput, inputToForm } from '../rule-editor.js'

const CYCLE = { minDurationSec: 600, minEnergyKwh: 0.4 }
const WEEKDAYS = { timezone: 'Europe/Rome', windows: [{ days: [1, 2, 3], startMinute: 480, endMinute: 540 }] }

const RULE = {
  id: 'r1',
  createdBy: 'u',
  createdAt: 1,
  updatedAt: 1,
  name: 'Lavatrice',
  enabled: true,
  delivery: 'device-event',
  targets: [{ targetId: 't' }],
  priority: 5,
  throttle: { cooldownSec: 0 },
  conditions: { sensorKinds: ['appliance-cycle'], applianceCycle: CYCLE },
}

const SCHEDULED = {
  ...RULE,
  delivery: 'system-event',
  conditions: {},
  systemEventDelivery: {
    mode: 'modes',
    onActivation: false,
    onDeactivation: false,
    onSchedule: { schedule: WEEKDAYS, grouping: 'rule', verbatim: true },
  },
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

describe('appliance cycle floor round-trip', () => {
  it('the mirror parses the floor, tolerating a half-set or extended block', () => {
    expect(NcConditionsSchema.parse({ applianceCycle: CYCLE }).applianceCycle).toEqual(CYCLE)
    expect(NcConditionsSchema.parse({ applianceCycle: { minEnergyKwh: 1, future: 2 } }).applianceCycle).toEqual({
      minEnergyKwh: 1,
      future: 2,
    })
  })

  it('parse -> draft -> save keeps the floor, with a catalogue that does not list it', () => {
    const input = formToInput(inputToForm(NcRuleSchema.parse(RULE)), { catalog: [OTHER] })
    expect(input.conditions.applianceCycle).toEqual(CYCLE)
  })

  it('parse -> draft -> save keeps the floor with no catalogue', () => {
    const input = formToInput(inputToForm(NcRuleSchema.parse(RULE)))
    expect(input.conditions.applianceCycle).toEqual(CYCLE)
  })
})

describe('verbatim scheduled send round-trip', () => {
  it('parse -> draft -> save keeps onSchedule.verbatim', () => {
    const rule = NcRuleSchema.parse(SCHEDULED)
    expect(rule.systemEventDelivery).toMatchObject({ onSchedule: { verbatim: true } })
    const input = formToInput(inputToForm(rule))
    expect(input.systemEventDelivery).toMatchObject({ onSchedule: { verbatim: true } })
  })
})
