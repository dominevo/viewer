/**
 * The `addon-event` system-event kind in the rule editor (planning#855): the
 * viewer must author a rule the hub accepts — `addonEventKinds` non-empty — and
 * refuse to save one without. Judged against the hub's own validator
 * (`systemEventFamilyProblems`), not against a copy of its rule.
 */
import { describe, expect, it } from 'vitest'
import { systemEventFamilyProblems } from '@dominevo/types'
import {
  NcRuleSchema,
  NcSystemEventConditionSchema,
  NcSystemEventKindSchema,
  type NcSystemEventCondition,
} from '../../../data/notification-center.js'
import { parseAddonEventKinds } from '../../../data/use-addon-event-kinds.js'
import { addonEventKindItems, addonEventScopeState } from '../addon-event-picker.helpers.js'
import {
  emptyRuleForm,
  formToInput,
  isRuleFormValid,
  ruleFormProblems,
  type NcRuleFormState,
} from '../rule-editor.js'
import {
  addonEventKindsMissing,
  familyFilterVisibility,
  pruneSystemEventForFamily,
  systemEventKindGroupsForFamily,
} from '../system-event-family.js'

const KIND = 'addon-media/episode-added'

function addonRule(systemEvent: NcSystemEventCondition): NcRuleFormState {
  return {
    ...emptyRuleForm(),
    name: 'Episodes',
    delivery: 'system-event',
    targetIds: ['tgt-a'],
    conditions: { systemEvent },
  }
}

describe('addon-event in the rule editor', () => {
  it('the viewer mirror decodes the kind and the condition key', () => {
    expect(NcSystemEventKindSchema.safeParse('addon-event').success).toBe(true)
    expect(
      NcSystemEventConditionSchema.parse({ kinds: ['addon-event'], addonEventKinds: [KIND] }),
    ).toEqual({ kinds: ['addon-event'], addonEventKinds: [KIND] })
  })

  it('offers addon-event under the system family, and shows the kind picker only for it', () => {
    const offered = systemEventKindGroupsForFamily('system', undefined).flatMap((g) =>
      g.options.map((o) => o.kind),
    )
    expect(offered).toContain('addon-event')
    expect(familyFilterVisibility('system', ['addon-event']).addonEvents).toBe(true)
    expect(familyFilterVisibility('system', ['node-offline']).addonEvents).toBe(false)
  })

  it('saves a valid rule: addonEventKinds is kept, and the hub validator accepts it', () => {
    const form = addonRule({ kinds: ['addon-event'], addonEventKinds: [KIND] })
    expect(ruleFormProblems(form)).not.toContain('addonEventKinds')
    expect(isRuleFormValid(form)).toBe(true)
    const input = formToInput(form, { ownTargetIds: ['tgt-a'] })
    const saved = input.conditions.systemEvent
    expect(saved?.addonEventKinds).toEqual([KIND])
    expect(systemEventFamilyProblems(saved)).toEqual([])
  })

  it('refuses to save an addon-event rule with no kind — as the hub would', () => {
    const empty = addonRule({ kinds: ['addon-event'] })
    expect(addonEventKindsMissing(empty.conditions.systemEvent)).toBe(true)
    expect(ruleFormProblems(empty)).toContain('addonEventKinds')
    expect(isRuleFormValid(empty)).toBe(false)
    // The hub's verdict on the same condition agrees.
    expect(systemEventFamilyProblems(empty.conditions.systemEvent)).toContainEqual({
      code: 'addon-event-kinds-missing',
    })
  })

  it('does not demand a kind from a rule that does not watch addon events', () => {
    const other = addonRule({ kinds: ['node-offline'] })
    expect(ruleFormProblems(other)).not.toContain('addonEventKinds')
  })

  it('prunes addonEventKinds once addon-event is unticked, so no hidden filter is saved', () => {
    const pruned = pruneSystemEventForFamily('system', {
      kinds: ['node-offline'],
      addonEventKinds: [KIND],
    })
    expect(pruned.addonEventKinds).toBeUndefined()
  })

  it('a stored addon-event rule survives a phone save (the key is not stripped)', () => {
    const parsed = NcRuleSchema.shape.conditions.parse({
      systemEvent: { kinds: ['addon-event'], addonEventKinds: [KIND] },
    })
    expect(parsed.systemEvent?.addonEventKinds).toEqual([KIND])
  })
})

describe('the addon event kind list', () => {
  const wire = [
    { id: 'b/two', addonId: 'b', kind: 'two', label: { key: 'k', en: 'Two' }, group: 'x', noise: false },
    { id: 'a/one', addonId: 'a', kind: 'one', label: { key: 'k', en: 'One' }, group: 'x', noise: false },
  ]

  it('parses the hub list into addon-grouped rows named by the declared label', () => {
    const kinds = parseAddonEventKinds(wire)
    expect(kinds).not.toBeNull()
    const items = addonEventKindItems(kinds ?? [])
    expect(items.map((i) => [i.id, i.name, i.type])).toEqual([
      ['a/one', 'One', 'a'],
      ['b/two', 'Two', 'b'],
    ])
  })

  it('an unreadable answer is null, never an empty list (D315)', () => {
    expect(parseAddonEventKinds({ nope: true })).toBeNull()
  })

  it('pending and failed never claim a stored kind is absent', () => {
    expect(addonEventScopeState({ data: undefined, isError: false }).listState).toBe('pending')
    expect(addonEventScopeState({ data: undefined, isError: true }).listState).toBe('failed')
    expect(addonEventScopeState({ data: [], isError: false }).listState).toBe('answered')
  })
})
