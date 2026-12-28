/**
 * Which cameras alert this person, and where every rule goes on the Alerts pages (planning#1504).
 */
import { describe, expect, it } from 'vitest'

import { NcViewerRuleSchema, type NcViewerRule } from '../../data/notification-center.js'
import { parseListedActions, type NcListedAction } from '../../data/listed-actions.js'
import { ruleLine } from '../alert-words.js'
import { alarmRelation, buildAlertsOverview, camerasOfRule as camerasIn, isNotSentToMe, rulesOfCamera, type AlertCamera, type AlertsInput } from '../alerts-model.js'

const CAMERAS: readonly AlertCamera[] = [
  { id: 1, name: 'Porch', hidden: false, doorbell: true },
  { id: 2, name: 'Garden', hidden: false, doorbell: false },
  { id: 3, name: 'Attic', hidden: false, doorbell: false },
  { id: 4, name: 'Cellar', hidden: true, doorbell: false },
]

function rule(id: string, over: Readonly<Record<string, unknown>> = {}): NcViewerRule {
  return NcViewerRuleSchema.parse({
    id,
    name: id,
    enabled: true,
    delivery: 'immediate',
    conditions: { classes: ['person'], devices: [1] },
    targets: [{ targetId: 't1' }],
    media: {},
    priority: 3,
    createdBy: 'u1',
    createdAt: 1,
    updatedAt: 1,
    readOnly: false,
    ...over,
  })
}

const input = (rules: readonly NcViewerRule[], over: Partial<AlertsInput> = {}): AlertsInput => ({
  rules,
  cameras: CAMERAS,
  actions: [],
  userId: 'u1',
  seesEveryCamera: true,
  destinations: { ownTargetIds: undefined, groups: undefined },
  ...over,
})
const overview = (rules: readonly NcViewerRule[], actions: readonly NcListedAction[] | undefined = []) => buildAlertsOverview(input(rules, { actions }))
const camerasOfRule = (subject: NcViewerRule, cameras: readonly AlertCamera[]) => {
  const covered = camerasIn(subject, { cameras, seesEveryCamera: true })
  return covered === null ? null : { ids: covered.ids, every: covered.every }
}
const t = (key: string, params?: Readonly<Record<string, string | number>>): string => (params?.count === undefined ? key : `${key}:${params.count}`)
const ids = (rules: readonly { readonly id: string }[]): readonly string[] => rules.map((r) => r.id)

describe('the cameras a rule speaks about', () => {
  it('a detection rule covers the ones it names, all when it names none, all but the excluded', () => {
    expect(camerasOfRule(rule('a'), CAMERAS)).toEqual({ ids: [1], every: false })
    expect(camerasOfRule(rule('b', { conditions: { classes: ['person'] } }), CAMERAS)).toEqual({ ids: [1, 2, 3, 4], every: true })
    expect(camerasOfRule(rule('c', { conditions: { devicesExclude: [2] } }), CAMERAS)).toEqual({ ids: [1, 3, 4], every: false })
  })

  it('a bell press with no device named covers the doorbells; any other sensor rule covers no camera', () => {
    const bell = { delivery: 'device-event', conditions: { sensorKinds: ['doorbell'] } }
    expect(camerasOfRule(rule('bell', bell), CAMERAS)?.ids).toEqual([1])
    expect(camerasOfRule(rule('contact', { delivery: 'device-event', conditions: { sensorKinds: ['contact'] } }), CAMERAS)).toBeNull()
    expect(camerasOfRule(rule('lock', { delivery: 'device-event', conditions: { devices: [77] } }), CAMERAS)).toBeNull()
  })

  it('a rule about devices going offline covers cameras only when it is limited to them', () => {
    const offline = (systemEvent: Readonly<Record<string, unknown>>) =>
      rule('off', { delivery: 'system-event', conditions: { systemEvent: { kinds: ['device-offline'], ...systemEvent } } })
    expect(camerasOfRule(offline({ deviceTypes: ['camera'] }), CAMERAS)).toEqual({ ids: [1, 2, 3, 4], every: true })
    expect(camerasOfRule(offline({ deviceIds: [2, 3] }), CAMERAS)).toEqual({ ids: [2, 3], every: false })
    expect(camerasOfRule(offline({ deviceIds: [2, 77] }), CAMERAS)).toBeNull()
    expect(camerasOfRule(offline({}), CAMERAS)).toBeNull()
  })
})

describe('the list', () => {
  it('puts each visible camera in one group, and an off rule still counts as one of the camera', () => {
    const view = overview([rule('on'), rule('off', { enabled: false, conditions: { devices: [2] } })])
    expect(view.alerting.map((c) => [c.camera.name, ids(c.rules)])).toEqual([
      ['Garden', ['off']],
      ['Porch', ['on']],
    ])
    expect(view.silent.map((c) => c.name)).toEqual(['Attic'])
  })

  it('a hidden camera shows only when something alerts from it', () => {
    expect(overview([]).silent.map((c) => c.id)).not.toContain(4)
    expect(overview([rule('x', { conditions: { devices: [4] } })]).alerting.map((c) => c.camera.id)).toEqual([4])
  })

  it('a rule on several cameras is on each of them and in the group of several cameras', () => {
    const view = overview([rule('both', { conditions: { classes: ['person'], devices: [1, 2] } })])
    expect(view.alerting.map((c) => c.camera.id)).toEqual([2, 1])
    expect(ids(view.several)).toEqual(['both'])
  })

  it('a rule about cameras going offline is in the group of several cameras only', () => {
    const offline = rule('offline', { delivery: 'system-event', conditions: { systemEvent: { kinds: ['device-offline'], deviceTypes: ['camera'] } } })
    const view = overview([offline])
    expect(ids(view.several)).toEqual(['offline'])
    expect(view.alerting).toEqual([])
    expect(rulesOfCamera(input([offline]), 1)).toEqual([])
  })

  it('leaves out what another person owns and what is about no camera', () => {
    const view = overview([
      rule('theirs', { ownerUserId: 'u2' }),
      rule('contact', { delivery: 'device-event', conditions: { sensorKinds: ['contact'] } }),
    ])
    expect(view.alerting).toEqual([])
    expect(view.several).toEqual([])
    expect(view.alarm).toEqual([])
  })
})

describe('a person who may see only the porch', () => {
  const limited = { cameras: CAMERAS.slice(0, 1), seesEveryCamera: false }
  const both = rule('both', { conditions: { classes: ['person'], devices: [1, 2] } })

  it('a rule that also covers a camera they do not see is one on several cameras, with the true number', () => {
    expect(camerasIn(both, limited)).toMatchObject({ ids: [1], total: 2 })
    const view = buildAlertsOverview(input([both], limited))
    expect(ids(view.several)).toEqual(['both'])
    expect(ids(view.alerting[0]?.rules ?? [])).toEqual(['both'])
    expect(ruleLine({ rule: both, t, cameras: camerasIn(both, limited), notSent: false })).toContain('v2.alerts.cameras:2')
  })

  it('"all but some" is said as that: how many are left is not known to them', () => {
    const but = rule('but', { conditions: { classes: ['person'], devicesExclude: [2] } })
    expect(ids(buildAlertsOverview(input([but], limited)).several)).toEqual(['but'])
    expect(ruleLine({ rule: but, t, cameras: camerasIn(but, limited), notSent: false })).toContain('v2.alerts.everyCameraExcept:1')
  })

  it('a camera that is gone is not counted for who sees them all; a contact named with a doorbell is not a camera', () => {
    expect(camerasIn(rule('gone', { conditions: { devices: [1, 99] } }), { cameras: CAMERAS, seesEveryCamera: true })?.total).toBe(1)
    const mixed = rule('mixed', { delivery: 'device-event', conditions: { devices: [1, 77], sensorKinds: ['doorbell', 'contact'] } })
    expect(camerasIn(mixed, limited)?.total).toBe(1)
  })
})

describe('a rule that is not sent to this person', () => {
  const mine = { ownTargetIds: ['mine'], groups: new Map([['family', ['mine', 'x']], ['others', ['x']]]) }
  const sent = (targets: readonly string[], destinations: AlertsInput['destinations'] = mine, over: Readonly<Record<string, unknown>> = {}) =>
    isNotSentToMe(rule('r', { targets: targets.map((targetId) => ({ targetId })), ...over }), input([], { destinations }))

  it('is said only when none of its destinations is theirs, a group they are in included', () => {
    expect(sent(['x'])).toBe(true)
    expect(sent(['others'])).toBe(true)
    expect(sent(['x', 'mine'])).toBe(false)
    expect(sent(['family'])).toBe(false)
    expect(sent(['x'], mine, { targetUsers: ['u1'] })).toBe(false)
    expect(sent([], mine, { targetUsers: ['u2'] })).toBe(true)
  })

  it('is never said on a guess: own list unread, or a destination that may be a group', () => {
    expect(sent(['x'], { ...mine, ownTargetIds: undefined })).toBe(false)
    expect(sent(['x'], { ...mine, groups: undefined })).toBe(false)
  })
})

describe('alarm rules', () => {
  const acts = rule('acts', { actions: { onTrigger: ['act-1'] }, conditions: { classes: ['person'], devices: [1, 2] } })
  const action = (steps: readonly unknown[]): readonly NcListedAction[] => parseListedActions([{ id: 'act-1', name: 'Act', steps }]) ?? []
  const command = (actionId: string) => ({ kind: 'command', actionId, target: { deviceId: 9 } })

  it('are separate: never on a camera, never among several cameras', () => {
    const about = rule('about', { delivery: 'system-event', conditions: { systemEvent: { kinds: ['alarm-triggered'] } } })
    const view = overview([about, acts], action([command('alarm.trigger')]))
    expect(ids(view.alarm)).toEqual(['about', 'acts'])
    expect(view.several).toEqual([])
    expect(view.alerting).toEqual([])
    expect(alarmRelation(about, [])).toBe('about')
    expect(alarmRelation(acts, action([command('alarm.trigger')]))).toBe('triggers')
    expect(alarmRelation(acts, action([command('alarm.disarm')]))).toBe('actuates')
    expect(alarmRelation(acts, action([command('light.turn_on')]))).toBe('none')
  })

  it('an action nobody could read is unknown, never "not the alarm"', () => {
    expect(alarmRelation(acts, undefined)).toBe('unknown')
    expect(alarmRelation(acts, [])).toBe('unknown')
    expect(alarmRelation(rule('plain'), undefined)).toBe('none')
  })

  it('one that waits for an armed state sets the alarm off by itself, however the word is written', () => {
    const armed = (states: readonly string[]) => rule('armed', { conditions: { classes: ['person'], devices: [1], deviceState: { deviceId: 9, states } } })
    for (const word of ['armed_away', ' Armed_Home ']) {
      expect(alarmRelation(armed([word]), undefined)).toBe('triggers')
      const view = overview([armed([word])])
      expect(ids(view.alarm)).toEqual(['armed'])
      expect(view.alerting).toEqual([])
      expect(rulesOfCamera(input([armed([word])]), 1)).toEqual([])
    }
    expect(alarmRelation(armed(['disarmed', 'on']), [])).toBe('none')
  })

  it('"only while armed" is on the line of the rules it is true of, and of no other', () => {
    const line = (states: readonly string[]) =>
      ruleLine({ rule: rule('r', { conditions: { classes: ['person'], deviceState: { deviceId: 9, states } } }), t, notSent: false })
    expect(line(['armed_away', 'armed_home'])).toContain('v2.alerts.onlyArmed')
    expect(line(['armed_away', 'disarmed'])).not.toContain('v2.alerts.onlyArmed')
    const about = rule('about', { delivery: 'system-event', conditions: { systemEvent: { kinds: ['alarm-disarmed'] } } })
    expect(ruleLine({ rule: about, t, notSent: false })).not.toContain('v2.alerts.onlyArmed')
  })
})
