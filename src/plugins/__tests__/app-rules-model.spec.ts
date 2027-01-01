/**
 * The notification rules of the apps, read by hand guards over the frozen contract (planning#1504). The examples are
 * the ones of `@dominevo/types`, which the hub's own specs prove.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { appRulesContractFixture as fixture } from '@dominevo/types/testing'

import i18n from '../../app/i18n.js'
import { log } from '../../lib/logger.js'
import {
  changeOutcome,
  configPatch,
  fullConfig,
  mergeSources,
  readAppRuleList,
  readAppRuleSources,
  ruleFormSections,
  ruleFormValues,
  targetChoices,
  targetsText,
  type AppRuleKind,
  type TargetsText,
} from '../app-rules-model.js'


const warn = vi.spyOn(log, 'warn').mockImplementation(() => undefined)
beforeEach(() => warn.mockClear())
afterEach(() => vi.clearAllMocks())

function present<T>(value: T | null | undefined): T {
  if (value === null || value === undefined) throw new Error('expected a value')
  return value
}
const { ruleWithUnknownTargets, ruleDamaged, kindOfALaterVersion } = fixture.unreadable
const calendarsSource = present(fixture.listSources.sources[0])

describe('how a rule is delivered', () => {
  it('a time in front this app cannot read costs only that time', () => {
    const rule = present(fixture.list.rules[0])
    const read = (delivery: unknown) => present(readAppRuleList({ ...fixture.list, rules: [{ ...rule, delivery }] })).rules[0]
    expect(read({ keepInFrontMin: 2 })?.delivery).toEqual({ keepInFrontMin: 2 })
    expect(read({ keepInFrontMin: 'long' })?.delivery).toEqual({})
    expect(read('later')).toMatchObject({ id: rule.id })
  })
})

describe('readAppRuleSources', () => {
  it.each([
    ['a person', fixture.listSources],
    ['an administrator', fixture.listSourcesForAdministrator],
  ])('reads every kind for %s, and leaves none out', (_name, example) => {
    const read = present(readAppRuleSources(example))
    expect(read.sources.map((source) => source.kinds)).toEqual(example.sources.map((source) => source.kinds))
    expect(read.sources.map((source) => source.status)).toEqual(example.sources.map((source) => source.status))
    expect(read.targetOptions).toEqual(example.targetOptions)
    expect(warn).not.toHaveBeenCalled()
  })

  it('passes on who a kind is for and its full explanation; a hub that sends neither changes nothing', () => {
    const [kind] = calendarsSource.kinds
    const read = (more: object) => present(readAppRuleSources({ sources: [{ ...calendarsSource, kinds: [{ ...kind, ...more }] }], targetOptions: [] })).sources[0]
    expect(read({ audience: 'admin', help: 'In full' })?.kinds[0]).toEqual({ ...kind, audience: 'admin', help: 'In full' })
    expect(read({ audience: 'everyone' })?.kinds[0]).toMatchObject({ audience: 'everyone' })
    const older = read({})
    expect(older).toMatchObject({ status: 'ok', skippedHere: 0 })
    expect(older?.kinds[0]).toEqual(kind)
    expect(older?.kinds[0]).toMatchObject({ audience: undefined, help: undefined })
    // Outside the contract, like every other word this app does not know.
    expect(read({ audience: 'nobody' })?.kinds).toEqual([])
    expect(read({ help: 3 })?.kinds).toEqual([])
  })

  it('keeps targets that could not be read as null, never as an empty list', () => {
    expect(readAppRuleSources(fixture.listSourcesTargetsUnread)).toMatchObject({ targetOptions: null })
    expect(readAppRuleSources({ sources: [] })).toMatchObject({ targetOptions: null })
    expect(readAppRuleSources({ sources: [], targetOptions: [] })).toMatchObject({ targetOptions: [] })
  })

  it('says the targets were not all read when one of them is damaged', () => {
    const read = readAppRuleSources({ sources: [], targetOptions: [{ id: 't-phone', label: 'Phone' }, { id: 't-hall' }] })
    expect(read).toMatchObject({ targetOptions: null })
    expect(warn).toHaveBeenCalledTimes(1)
  })

  it.each([['yes'], [null], [1]])('a target whose `enabled` is %j is kept, and nothing is known of it', (enabled) => {
    const read = present(readAppRuleSources({ sources: [], targetOptions: [{ id: 't-phone', label: 'Phone', enabled }] }))
    expect(read.targetOptions).toStrictEqual([{ id: 't-phone', label: 'Phone', kindId: undefined }])
  })

  it('leaves out a kind of a later version, counts it, logs it once without its form, and keeps the others', () => {
    const read = present(readAppRuleSources({ sources: [{ ...calendarsSource, kinds: [kindOfALaterVersion, ...calendarsSource.kinds] }], targetOptions: [] }))
    expect(read.sources[0]).toMatchObject({ addonId: 'calendars', status: 'partial', skippedHere: 1 })
    expect(read.sources[0]?.kinds.map((kind) => kind.kindId)).toEqual(['digest', 'reminders'])
    expect(warn).toHaveBeenCalledTimes(1)
    expect(warn).toHaveBeenCalledWith('plugin', expect.any(String), { addonId: 'calendars', what: 'kind', id: 'later' })
  })

  it.each(['deviceFields', 'targetFields'])('a kind whose %s name no field is not readable', (name) => {
    const [kind] = calendarsSource.kinds
    const read = present(readAppRuleSources({ sources: [{ ...calendarsSource, kinds: [{ ...kind, [name]: ['misspelt'] }] }], targetOptions: [] }))
    expect(read.sources[0]).toMatchObject({ kinds: [], skippedHere: 1 })
  })

  it('reads a status it does not know as unavailable, never ok', () => {
    const read = present(readAppRuleSources({ sources: [{ ...calendarsSource, status: 'resting' }], targetOptions: [] }))
    expect(read.sources[0]).toMatchObject({ status: 'unavailable', kinds: [] })
  })

  it('a partial source that does not say how many were left out has an unknown count, not zero', () => {
    const read = present(readAppRuleSources({ sources: [{ ...calendarsSource, status: 'partial' }], targetOptions: [] }))
    expect(read.sources[0]?.skipped).toBeNull()
  })

  it('an answer of another shape is no answer at all', () => {
    expect(readAppRuleSources([])).toBeNull()
    expect(readAppRuleSources({ sources: {}, targetOptions: [] })).toBeNull()
  })
})

describe('readAppRuleList', () => {
  it.each([
    ['a person', fixture.list],
    ['an administrator', fixture.listForAdministrator],
  ])('reads every rule for %s', (_name, example) => {
    const read = present(readAppRuleList(example))
    expect(read.rules).toEqual(example.rules)
    expect(read.sources.map((source) => source.status)).toEqual(example.sources.map((source) => source.status))
    expect(read.unplaced).toBe(0)
    expect(warn).not.toHaveBeenCalled()
  })

  it('leaves out the unreadable rules, counts and logs each once without its config, and keeps the rest', () => {
    const read = present(readAppRuleList({ rules: [ruleWithUnknownTargets, ...fixture.list.rules, ruleDamaged], sources: fixture.list.sources }))
    expect(read.rules).toEqual(fixture.list.rules)
    expect(read.sources[0]).toMatchObject({ addonId: 'calendars', status: 'partial', skippedHere: 2 })
    expect(warn.mock.calls.map(([, , data]) => data)).toEqual([
      { addonId: 'calendars', what: 'rule', id: 'd-later' },
      { addonId: 'calendars', what: 'rule', id: 'd-damaged' },
    ])
  })

  it.each([
    ['not a list', 'all'],
    ['a list with one damaged entry', [{ id: 't-phone', label: 'Phone', enabled: true }, { id: 't-hall', label: 'Hall' }]],
    ['null', null],
  ])('known targets that are %s are absent as a whole, and the rule is kept', (_what, knownTargets) => {
    const read = present(readAppRuleList({ ...fixture.list, rules: [{ ...fixture.list.rules[0], knownTargets }] }))
    expect(read.rules).toHaveLength(1)
    expect(read.rules[0]).not.toHaveProperty('knownTargets')
    expect(read.sources[0]).toMatchObject({ status: 'ok', skippedHere: 0 })
    expect(warn).toHaveBeenCalledTimes(1)
  })

  it('known targets the hub left out are absent, not an empty list, and nothing is logged', () => {
    expect(present(readAppRuleList(fixture.listTargetsUnread)).rules[0]).not.toHaveProperty('knownTargets')
    expect(warn).not.toHaveBeenCalled()
  })

  it('an addon the hub gave no status for is named when one of its rules is left out', () => {
    expect(readAppRuleList({ rules: [ruleDamaged], sources: [] })?.sources).toMatchObject([{ addonId: 'calendars', status: 'partial', skippedHere: 1 }])
  })

  it('counts what names no addon apart', () => {
    expect(readAppRuleList({ rules: ['?'], sources: [{}] })).toMatchObject({ rules: [], sources: [], unplaced: 2 })
  })

  it('an answer of another shape is no answer, never "no rules"', () => {
    expect(readAppRuleList(null)).toBeNull()
    expect(readAppRuleList({ sources: [] })).toBeNull()
  })
})

describe('mergeSources', () => {
  const sources = present(readAppRuleSources(fixture.listSources)).sources
  const list = present(readAppRuleList(fixture.list)).sources

  it('has one entry per addon with the worse status; what the hub counted twice is counted once', () => {
    expect(mergeSources(list, sources).map(({ addonId, status, skipped, kinds }) => [addonId, status, skipped, kinds.length])).toEqual([
      ['calendars', 'ok', 0, 2],
      ['climate', 'partial', 2, 1],
      ['study', 'unavailable', 0, 0],
    ])
  })

  it('adds what this app left out to what the hub did', () => {
    const own = present(readAppRuleList({ ...fixture.list, rules: [{ ...ruleDamaged, addonId: 'climate' }] })).sources
    expect(mergeSources(own, sources).find((source) => source.addonId === 'climate')?.skipped).toBe(3)
  })
})

describe('changeOutcome', () => {
  const { changes } = fixture

  it('has one outcome for each answer of the contract', () => {
    expect(changeOutcome(changes.saved)).toEqual({ kind: 'saved', rule: changes.saved.rule })
    expect(changeOutcome(changes.done)).toEqual({ kind: 'done' })
    expect(changeOutcome(changes.invalid)).toEqual({ kind: 'invalid', issues: new Map([['name', ['Dai un nome al riepilogo.']]]) })
    expect(changeOutcome(changes.conflict)).toEqual({ kind: 'conflict', rule: changes.conflict.rule })
    expect(changeOutcome(changes['not-found'])).toEqual({ kind: 'not-found' })
    expect(changeOutcome(changes.refused)).toEqual({ kind: 'refused', reason: 'other', code: 'targets-unreadable', message: changes.refused.message })
    expect(changeOutcome(changes['refused-device'])).toEqual({
      kind: 'refused',
      reason: 'device-not-visible',
      code: 'device-not-visible',
      message: changes['refused-device'].message,
      deviceIds: [42],
    })
    expect(changeOutcome(changes['refused-unreadable'])).toMatchObject({ kind: 'refused', reason: 'rule-unreadable' })
    expect(changeOutcome(changes['saved-targets-unread'])).toEqual({ kind: 'saved', rule: changes['saved-targets-unread'].rule })
    expect(Object.keys(changes)).toHaveLength(9)
  })

  it.each(['target-not-allowed', 'read-only'])('names the refusal %s', (code) => {
    expect(changeOutcome({ status: 'refused', code, message: 'No.' })).toMatchObject({ reason: code })
  })

  it('keeps every issue of one field', () => {
    const issues = [{ path: 'a', message: 'one' }, { path: 'a', message: 'two' }, { path: 7 }]
    expect(changeOutcome({ status: 'invalid', issues })).toEqual({ kind: 'invalid', issues: new Map([['a', ['one', 'two']]]) })
  })

  it('an answer that cannot be read is no answer, never "saved"', () => {
    expect(changeOutcome(null)).toEqual({ kind: 'no-answer' })
    expect(changeOutcome({ status: 'stored-later' })).toEqual({ kind: 'no-answer' })
    expect(changeOutcome({ status: 'saved', rule: ruleDamaged })).toEqual({ kind: 'no-answer' })
  })
})

const FORM_KIND = {
  ...present(calendarsSource.kinds[0]),
  form: {
    sections: [
      {
        id: 'main',
        fields: [
          { type: 'text', key: 'title', label: 'Title', required: true },
          { type: 'number', key: 'priority', label: 'Priority' },
          { type: 'multiselect', key: 'topics', label: 'Topics', options: [{ value: 'a', label: 'A' }] },
          { type: 'group', key: 'g', fields: [{ type: 'boolean', key: 'empty', label: 'Empty' }] },
          { type: 'colour-wheel', key: 'colour', label: 'Colour' },
          { type: 'info', key: 'note', label: 'Note', content: 'x' },
          { type: 'schedule', key: 'when', label: 'When', mode: 'times' },
          { type: 'schedule', key: 'week', label: 'Week', mode: 'week' },
          { type: 'notification-target-multiselect', key: 'targetIds', label: 'Send to' },
          { type: 'a-later-target-field', key: 'phones', label: 'Phones' },
        ],
      },
    ],
  },
  defaults: { priority: 3, targetIds: [] },
  targetFields: ['phones'],
}
const kind: AppRuleKind = present(readAppRuleSources({ sources: [{ ...calendarsSource, kinds: [FORM_KIND] }], targetOptions: [] })?.sources[0]?.kinds[0])
const STORED = { title: 'Morning', priority: 4, topics: ['a'], colour: 'red', targetIds: ['t-gone'], elsewhere: 1 }

describe('configPatch', () => {
  it('sends only the keys that changed', () => {
    expect(configPatch(kind, STORED, { ...STORED, priority: 5 })).toEqual({ priority: 5 })
    expect(configPatch(kind, STORED, ruleFormValues(kind, STORED))).toEqual({})
    expect(configPatch(kind, STORED, {})).toEqual({})
  })

  it('never sends a key the form could not draw', () => {
    expect(configPatch(kind, STORED, { colour: 'blue', note: 'y', week: {}, elsewhere: 2, unknown: 3 })).toEqual({})
  })

  it('sends a schedule of times and a field that is grouped', () => {
    const when = { windows: [{ days: [1], startMinute: 419, endMinute: 420 }] }
    expect(configPatch(kind, STORED, { when, empty: true })).toEqual({ when, empty: true })
  })

  it('clears an optional field with null, and never a required one', () => {
    expect(configPatch(kind, STORED, { priority: null, title: null })).toEqual({ priority: null })
  })

  it('has nothing to clear where nothing is stored', () => {
    expect(configPatch(kind, { title: 'Morning' }, { priority: null })).toEqual({})
  })

  it('a new rule sends what differs from the defaults of its kind', () => {
    expect(configPatch(kind, null, { title: 'New', priority: 3, targetIds: [] })).toEqual({ title: 'New' })
  })

  it('never sends targets that are not shown', () => {
    expect(configPatch(kind, STORED, { targetIds: { kind: 'not-shown' }, phones: [{ kind: 'not-shown' }] })).toEqual({})
  })

  it('knows a target field by its type or by its name in the kind, and keeps a target that is no longer offered', () => {
    expect(configPatch(kind, STORED, { targetIds: ['t-gone', 't-phone'], phones: ['t-hall'] })).toEqual({ targetIds: ['t-gone', 't-phone'], phones: ['t-hall'] })
  })
})

describe('fullConfig', () => {
  it('is every setting, the ones the form does not draw included, with the draft over them', () => {
    expect(fullConfig(kind, STORED, { priority: 5 })).toEqual({ ...STORED, priority: 5 })
    expect(fullConfig(kind, null, { title: 'New' })).toEqual({ ...kind.defaults, title: 'New' })
  })

  it('leaves out what was cleared, what is not shown and what the form cannot draw', () => {
    expect(fullConfig(kind, { title: 'A', priority: 2, targetIds: { kind: 'not-shown' } }, { priority: null, unknown: 1 })).toEqual({ title: 'A' })
  })

  it('never sends the view of a stored secret, only one that was typed', () => {
    const withSecret: AppRuleKind = { ...kind, form: { sections: [{ id: 'a', title: 'A', fields: [{ type: 'password', key: 'token', label: 'Token' }] }] } }
    const stored = { title: 'A', token: { $secret: null, v: 1, set: true } }
    expect(fullConfig(withSecret, stored, {})).toEqual({ title: 'A' })
    expect(fullConfig(withSecret, stored, { token: 'typed' })).toEqual({ title: 'A', token: 'typed' })
  })
})

describe('ruleFormSections', () => {
  it('says how each field is drawn, and drops none', () => {
    const drawn = new Map(ruleFormSections(kind).flatMap((section) => section.fields).map((entry) => [entry.key, entry.draw]))
    expect(drawn.get('targetIds')).toBe('target')
    expect(drawn.get('phones')).toBe('target')
    expect(drawn.get('when')).toBe('times')
    expect(drawn.get('week')).toBe('unsupported')
    expect(drawn.get('colour')).toBe('unsupported')
    expect(drawn.get('priority')).toBe('plain')
  })
})

describe('ruleFormSections: an action button', () => {
  it('is not run from a rule', () => {
    const field = { type: 'addon-action-button', key: 'go', label: 'Go', addonId: 'a', action: 'x', buttonLabel: 'Go' }
    const withButton = present(readAppRuleSources({ sources: [{ ...calendarsSource, kinds: [{ ...FORM_KIND, targetFields: [], defaults: {}, form: { sections: [{ id: 'main', fields: [field] }] } }] }], targetOptions: [] })?.sources[0]?.kinds[0])
    expect(ruleFormSections(withButton)[0]?.fields[0]?.draw).toBe('unsupported')
  })
})

describe('targetsText', () => {
  const options = present(readAppRuleSources(fixture.listSources)).targetOptions
  const en = i18n.getFixedT('en')
  const it_ = i18n.getFixedT('it')

  it('own devices', () => {
    expect(targetsText(en, { kind: 'own-devices' }, options, true)).toEqual({
      text: 'My phones and tablets only',
      hint: 'Nothing chosen: only your own phones and tablets receive it.',
      goneIds: [],
    })
    expect(targetsText(it_, { kind: 'own-devices' }, options, true)).toEqual({
      text: 'Solo i miei telefoni e tablet',
      hint: 'Nessuna scelta: lo ricevono solo i tuoi telefoni e tablet.',
      goneIds: [],
    })
  })

  it("somebody else's devices are never called mine", () => {
    expect(targetsText(en, { kind: 'own-devices' }, options, false)).toEqual({
      text: 'Their phones and tablets only',
      hint: 'Nothing chosen: only their own phones and tablets receive it.',
      goneIds: [],
    })
    expect(targetsText(it_, { kind: 'own-devices' }, options, false)).toEqual({
      text: 'Solo i suoi telefoni e tablet',
      hint: 'Nessuna scelta: lo ricevono solo i suoi telefoni e tablet.',
      goneIds: [],
    })
  })

  const phone = { id: 't-phone', label: 'Phone', enabled: true }
  const hall = { id: 't-hall', label: 'Hall', enabled: false }

  it('named targets; one the hub no longer knows is said and kept', () => {
    const targets = { kind: 'ids', ids: ['t-phone', 't-gone'] } as const
    expect(targetsText(en, targets, options, true, [phone])).toEqual({ text: 'Phone, 1 no longer available', goneIds: ['t-gone'] })
    expect(targetsText(it_, targets, options, true, [phone])).toEqual({ text: 'Phone, 1 non più disponibile', goneIds: ['t-gone'] })
  })

  it('one that is only missing from the choices is never called gone: its name is not known', () => {
    const targets = { kind: 'ids', ids: ['t-phone', 't-other'] } as const
    expect(targetsText(en, targets, options, true)).toEqual({ text: 'Phone, 1 with an unknown name', goneIds: [] })
    expect(targetsText(it_, targets, options, true)).toEqual({ text: 'Phone, 1 con nome sconosciuto', goneIds: [] })
    expect(targetsText(en, { kind: 'ids', ids: ['a', 'b'] }, [], true)).toEqual({ text: '2 with an unknown name', goneIds: [] })
  })

  it('a name comes from the choices, then from what the hub knows of the rule', () => {
    const targets = { kind: 'ids', ids: ['t-phone', 't-desk'] } as const
    const known = [{ ...phone, label: 'Older name' }, { id: 't-desk', label: 'Desk', enabled: true }]
    expect(targetsText(en, targets, options, true, known)).toEqual({ text: 'Phone, Desk', goneIds: [] })
  })

  it('one that is off says so beside its name; one of which it is not known says nothing', () => {
    const targets = { kind: 'ids', ids: ['t-phone', 't-hall', 't-desk'] } as const
    const offered = [phone, hall, { id: 't-desk', label: 'Desk' }]
    expect(targetsText(en, targets, offered, true).text).toBe('Phone, Hall (off), Desk')
    expect(targetsText(it_, targets, offered, true).text).toBe('Phone, Hall (non riceve), Desk')
    expect(targetsText(en, targets, options, true, [phone, hall, { id: 't-desk', label: 'Desk', enabled: true }]).text).toBe('Phone, Hall (off), Desk')
  })

  it('what the hub says of the rule decides whether one is on', () => {
    const targets = { kind: 'ids', ids: ['t-phone'] } as const
    expect(targetsText(en, targets, [phone], true, [{ ...phone, enabled: false }])).toMatchObject({ text: 'Phone (off): nothing is sent', sendsNothing: true })
    expect(targetsText(en, targets, [{ ...phone, enabled: false }], true, [phone])).toEqual({ text: 'Phone', goneIds: [] })
  })

  it('every chosen one gone or off, and the hub said so: nothing is sent', () => {
    const targets = { kind: 'ids', ids: ['t-hall', 't-gone'] } as const
    expect(targetsText(en, targets, options, true, [hall])).toEqual({ text: 'Hall (off), 1 no longer available: nothing is sent', goneIds: ['t-gone'], sendsNothing: true })
    expect(targetsText(it_, targets, options, true, [hall])).toEqual({ text: 'Hall (non riceve), 1 non più disponibile: non viene inviato nulla', goneIds: ['t-gone'], sendsNothing: true })
    expect(targetsText(en, targets, options, true, [])).toEqual({ text: '2 no longer available: nothing is sent', goneIds: ['t-hall', 't-gone'], sendsNothing: true })
  })

  it('never claims that nothing is sent on the choices alone, or while one may receive it', () => {
    expect(targetsText(en, { kind: 'ids', ids: ['t-hall'] }, [hall], true)).toEqual({ text: 'Hall (off)', goneIds: [] })
    expect(targetsText(en, { kind: 'ids', ids: ['t-hall', 't-phone'] }, options, true, [hall, phone])).not.toHaveProperty('sendsNothing')
  })

  it('what the hub knows is about the ids it judged: another one is not gone', () => {
    const targets = { kind: 'ids', ids: ['t-hall', 't-new'] } as const
    expect(targetsText(en, targets, options, true, [hall], { storedIds: ['t-hall'], ruleIds: ['t-hall', 't-new'] })).toEqual({ text: 'Hall (off), 1 with an unknown name', goneIds: [] })
  })

  it('one the hub says is gone is gone, also when older choices still offer it', () => {
    const targets = { kind: 'ids', ids: ['t-phone'] } as const
    expect(targetsText(en, targets, [phone], true, [])).toEqual({ text: '1 no longer available: nothing is sent', goneIds: ['t-phone'], sendsNothing: true })
    expect(targetChoices(en, ['t-phone'], [phone], [], ['t-phone'])).toEqual([{ value: 't-phone', label: 'No longer available' }])
    // Picked here and not saved: the hub said nothing about it.
    expect(targetChoices(en, ['t-phone'], [phone], [], [])).toEqual([{ value: 't-phone', label: 'Phone' }])
  })

  it('choices that could not be read take nothing from what the hub knows of the rule', () => {
    const targets = { kind: 'ids', ids: ['t-phone', 't-hall', 't-gone'] } as const
    expect(targetsText(en, targets, null, true, [phone, hall])).toEqual({ text: 'Phone, Hall (off), 1 no longer available', goneIds: ['t-gone'] })
    expect(targetsText(en, { kind: 'ids', ids: ['t-hall'] }, null, true, [hall])).toEqual({ text: 'Hall (off): nothing is sent', goneIds: [], sendsNothing: true })
  })

  it('choices that could not be read, and one nobody can name: they could not be read', () => {
    const targets = { kind: 'ids', ids: ['t-hall', 't-new'] } as const
    expect(targetsText(en, targets, null, true, [hall], { storedIds: ['t-hall'], ruleIds: ['t-hall', 't-new'] })).toEqual({ text: 'Destinations could not be read. Yours are kept as they are.', goneIds: [] })
  })

  it('"nothing is sent" is about the whole rule, not about one of its fields', () => {
    const targets = { kind: 'ids', ids: ['t-hall'] } as const
    const say = (ruleIds: readonly string[]): TargetsText => targetsText(en, targets, options, true, [hall, phone], { storedIds: ['t-hall', 't-phone', 't-gone'], ruleIds })
    expect(say(['t-hall', 't-phone'])).toEqual({ text: 'Hall (off)', goneIds: [] })
    expect(say(['t-hall', 't-new'])).toEqual({ text: 'Hall (off)', goneIds: [] })
    expect(say(['t-hall', 't-gone'])).toEqual({ text: 'Hall (off): nothing is sent', goneIds: [], sendsNothing: true })
  })

  it('the contract: a rule whose targets were not all read makes no claim', () => {
    const offered = present(readAppRuleSources(fixture.listSourcesTargetsIncomplete)).targetOptions
    const [rule] = present(readAppRuleList(fixture.listTargetsUnread)).rules
    const { targets, knownTargets } = present(rule)
    expect(targetsText(en, targets, offered, true, knownTargets)).toEqual({ text: 'Phone, 1 with an unknown name', goneIds: [] })
  })

  it('the contract: a house rule whose one device is off and whose other one is gone', () => {
    const offered = present(readAppRuleSources(fixture.listSourcesForAdministrator)).targetOptions
    const [rule] = present(readAppRuleList(fixture.listForAdministrator)).rules
    const { targets, knownTargets } = present(rule)
    expect(targetsText(en, targets, offered, false, knownTargets)).toEqual({
      text: 'Hall tablet (off), 1 no longer available: nothing is sent',
      goneIds: ['t-gone'],
      sendsNothing: true,
    })
  })

  it('an empty list sends nothing, whoever reads it, and is never the own devices', () => {
    expect(targetsText(en, { kind: 'ids', ids: [] }, options, true)).toEqual({ text: 'No destination: nothing is sent', goneIds: [], sendsNothing: true })
    expect(targetsText(it_, { kind: 'ids', ids: [] }, null, false)).toEqual({ text: 'Nessuna destinazione: non viene inviato nulla', goneIds: [], sendsNothing: true })
  })

  it('targets that could not be read are not called gone', () => {
    const targets = { kind: 'ids', ids: ['t-phone'] } as const
    expect(targetsText(en, targets, null, true)).toEqual({ text: 'Destinations could not be read. Yours are kept as they are.', goneIds: [] })
    expect(targetsText(it_, targets, null, true).text).toBe('Le destinazioni non sono leggibili. Le tue restano come sono.')
  })

  it('not shown', () => {
    expect(targetsText(en, { kind: 'not-shown' }, options, true).text).toBe('Sent to destinations you cannot see')
    expect(targetsText(it_, { kind: 'not-shown' }, options, true).text).toBe('Inviato a destinazioni che non puoi vedere')
  })
})
