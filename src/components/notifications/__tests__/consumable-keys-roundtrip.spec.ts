/**
 * A system-event rule's `consumableKeys` / `excludeConsumableKeys` (planning#1135) survive opening the rule on the
 * phone, editing something else and saving it.
 *
 * Zod strips a key the mirror does not declare and `formToInput` prunes to the family's visible filters, so an
 * unmirrored or unkept key is a restriction an edit from the phone silently deletes ("only the food tank"
 * becomes "every consumable"). No control authors them here; they are carried, like `faultCodes`.
 */
import { describe, expect, it } from 'vitest'
import { NcListRulesResultSchema, type NcViewerRule } from '../../../data/notification-center.js'
import { ruleSaveRequest } from '../../../screens/notifications/rule-editor/rule-draft-source.js'
import { familyFilterVisibility, pruneSystemEventForFamily } from '../system-event-family.js'
import { inputToForm } from '../rule-editor.js'

const BASE = {
  id: 'r1',
  enabled: true,
  targets: [{ targetId: 't1' }],
  media: { attach: 'none' },
  throttle: { cooldownSec: 60, scope: 'rule-device' },
  priority: 3,
  createdBy: 'u1',
  createdAt: 1,
  updatedAt: 2,
  disabledTargetIds: [],
  readOnly: false,
}

function served(systemEvent: Record<string, unknown>): NcViewerRule {
  const { rules } = NcListRulesResultSchema.parse({
    rules: [{ ...BASE, name: 'Feeder', delivery: 'system-event', conditions: { systemEvent } }],
  })
  const rule = rules[0]
  if (rule === undefined) throw new Error('the mirror dropped the rule')
  return rule
}

const CONDITION = {
  kinds: ['device-consumable-low', 'device-consumable-normal'],
  consumableKeys: ['foodTank', 'water'],
  excludeConsumableKeys: ['cleanWater'],
}

describe('consumable keys round-trip', () => {
  it('the mirror keeps both lists', () => {
    expect(served(CONDITION).conditions.systemEvent).toEqual(CONDITION)
  })

  it('open -> rename -> save keeps both lists', () => {
    const rule = served(CONDITION)
    const request = ruleSaveRequest({ ...inputToForm(rule), name: 'Feeder renamed' }, rule, {
      isAdmin: true,
      ownTargetIds: ['t1'],
      hubKeepsSummary: true,
    })
    if (request.mode !== 'update') throw new Error('expected an update')
    expect(request.patch.conditions.systemEvent).toEqual(CONDITION)
  })

  it('shows them only for a consumable kind of a device-events rule', () => {
    expect(familyFilterVisibility('device-events', ['device-consumable-low'])).toMatchObject({
      consumableKeys: true,
      excludeConsumableKeys: true,
    })
    const stray = pruneSystemEventForFamily('device-events', { kinds: ['device-offline'], consumableKeys: ['water'] })
    expect(stray.consumableKeys).toBeUndefined()
  })
})
