/**
 * alerts-model — where every notification rule goes on the Alerts pages (planning#1504).
 *
 * Alerts answers "which cameras alert me, and for what". A rule about cameras is on the page of each
 * camera it covers; one that covers several is also in the group of several cameras, because its
 * switch acts on all of them. A rule of the alarm is in a group of its own, never on a camera: the
 * camera's stop does not touch it. Everything else (a door contact, a node, an update) is not about
 * a camera and stays in the Notifications app.
 *
 * Pure, so the grouping is read by a spec and not by a screen.
 */
import { ruleKindOf, stepPullsAlarmTrigger } from '@dominevo/types/client'

import type { NcListedAction } from '../data/listed-actions.js'
import type { NcConditions, NcViewerRule } from '../data/notification-center.js'
import { actionsToForm, referencedActionIds, storedActionSteps } from '../components/notifications/rule-action-form.js'
import { namesArmedState } from '../components/notifications/armed-state-rule.js'
import { isSnoozeExempt } from '../components/notifications/rule-field-choices.js'
import { sortRulesByName } from '../components/notifications/rule-row.js'
import { knownNotSentToCaller, type CallerTargets } from '../components/notifications/target-ownership.js'

/** What these pages need to know of a camera. */
export interface AlertCamera {
  readonly id: number
  readonly name: string
  /** Hidden on this phone. */
  readonly hidden: boolean
  readonly doorbell: boolean
}

/** The cameras a rule covers. */
export interface RuleCameras {
  /** The ones this person may see. */
  readonly ids: readonly number[]
  /** It names none, so a camera added tomorrow is covered too. */
  readonly every: boolean
  /**
   * How many its switch acts on, the ones this person may not see included. `undefined`: every camera
   * but some, for a person who does not see them all, so the number is not known to them.
   */
  readonly total: number | undefined
  /** How many it leaves out, when it covers all the others. */
  readonly except: number
}

/**
 * What a rule has to do with the alarm. `unknown`: it runs an Action nobody could read, so whether it
 * sets the alarm off is not known, and is never said to be "no".
 */
export type AlarmRelation = 'triggers' | 'actuates' | 'about' | 'unknown' | 'none'

export interface CameraAlerts {
  readonly camera: AlertCamera
  readonly rules: readonly NcViewerRule[]
}

export interface AlertsOverview {
  readonly alerting: readonly CameraAlerts[]
  readonly silent: readonly AlertCamera[]
  readonly several: readonly NcViewerRule[]
  readonly alarm: readonly NcViewerRule[]
}

export interface AlertsInput {
  readonly rules: readonly NcViewerRule[]
  readonly cameras: readonly AlertCamera[]
  /** The hub's Actions; `undefined` when they were not read (only an administrator may). */
  readonly actions: readonly NcListedAction[] | undefined
  readonly userId: string
  /**
   * This person is served every camera of the house (an administrator). A camera a rule names and
   * they do not see is then one that is gone; for anybody else it is one they may not see.
   */
  readonly seesEveryCamera: boolean
  /** This person's destinations, to tell a rule that is not sent to them. */
  readonly destinations: Pick<CallerTargets, 'ownTargetIds' | 'groups'>
}

/** What decides which cameras a rule covers. */
export type CameraScope = Pick<AlertsInput, 'cameras' | 'seesEveryCamera'>

const DOORBELL_KIND = 'doorbell'
const CAMERA_TYPE = 'camera'

/** `null`: the rule is not about cameras. */
export function camerasOfRule(rule: Pick<NcViewerRule, 'delivery' | 'conditions'>, scope: CameraScope): RuleCameras | null {
  switch (ruleKindOf(rule)) {
    case 'detection':
    case 'sound':
    case 'occupancy':
      return scoped(rule.conditions, scope.cameras, scope)
    case 'sensor':
      return sensorCameras(rule.conditions, scope)
    case 'device-events':
    case 'system':
      return systemCameras(rule.conditions, scope)
    default:
      return null
  }
}

/** `namesOnlyCameras`: a device it names and nobody here knows is a camera too, not a contact or a lock. */
function scoped(
  conditions: Pick<NcConditions, 'devices' | 'devicesExclude'>,
  whenUnnamed: readonly AlertCamera[],
  { cameras, seesEveryCamera }: CameraScope,
  namesOnlyCameras = true,
): RuleCameras | null {
  const named = new Set(conditions.devices ?? [])
  const excluded = new Set(conditions.devicesExclude ?? [])
  const base = named.size > 0 ? cameras.filter((camera) => named.has(camera.id)) : whenUnnamed
  const ids = base.filter((camera) => !excluded.has(camera.id)).map((camera) => camera.id)
  if (ids.length === 0) return null
  if (named.size > 0) {
    const unseen = seesEveryCamera || !namesOnlyCameras ? 0 : [...named].filter((id) => !excluded.has(id) && !ids.includes(id)).length
    return { ids, every: false, total: ids.length + unseen, except: 0 }
  }
  const countKnown = seesEveryCamera || excluded.size === 0
  return { ids, every: excluded.size === 0, total: countKnown ? ids.length : undefined, except: excluded.size }
}

/** A sensor rule is about cameras when it names some, or when it is about the bell of any doorbell. */
function sensorCameras(conditions: NcConditions, scope: CameraScope): RuleCameras | null {
  const kinds = conditions.sensorKinds ?? []
  const onlyBells = kinds.length > 0 && kinds.every((kind) => kind === DOORBELL_KIND)
  if ((conditions.devices ?? []).length === 0 && !onlyBells) return null
  return scoped(conditions, scope.cameras.filter((camera) => camera.doorbell), scope, onlyBells)
}

/** "A camera went offline": only when the rule is limited to cameras, by type or by naming nothing else. */
function systemCameras(conditions: NcConditions, scope: CameraScope): RuleCameras | null {
  const event = conditions.systemEvent
  if (event === undefined) return null
  const known = new Set(scope.cameras.map((camera) => camera.id))
  const named = event.deviceIds ?? []
  const types = event.deviceTypes ?? []
  const byType = types.length > 0 && types.every((type) => type === CAMERA_TYPE)
  const byName = named.length > 0 && named.every((id) => known.has(id))
  if (!byType && !byName) return null
  return scoped({ devices: named, ...(event.excludeDeviceIds === undefined ? {} : { devicesExclude: event.excludeDeviceIds }) }, scope.cameras, scope)
}

export function alarmRelation(rule: Pick<NcViewerRule, 'conditions' | 'actions'>, actions: readonly NcListedAction[] | undefined): AlarmRelation {
  if (namesArmedState(rule.conditions)) return 'triggers'
  if (isSnoozeExempt(rule.conditions, [])) return 'about'
  const steps = storedActionSteps(rule.actions, actions ?? [])
  if (steps.some(stepPullsAlarmTrigger)) return 'triggers'
  if (isSnoozeExempt(rule.conditions, steps)) return 'actuates'
  const read = new Set((actions ?? []).map((action) => action.id))
  const named = rule.actions === undefined ? [] : referencedActionIds(actionsToForm(rule.actions))
  return named.some((id) => !read.has(id)) ? 'unknown' : 'none'
}

/** In the alarm's group: a stop for one camera never silences it. */
export function isAlarmRule(relation: AlarmRelation): boolean {
  return relation === 'triggers' || relation === 'actuates' || relation === 'about'
}

/** A rule another person owns alerts that person, not this one (an administrator is served those too). */
function isMine(rule: NcViewerRule, userId: string): boolean {
  return rule.ownerUserId === undefined || rule.ownerUserId === userId
}

/** It is known that none of its destinations is this person's. What is not known is not said. */
export function isNotSentToMe(rule: Pick<NcViewerRule, 'targets'> & { readonly targetUsers?: readonly string[] | undefined }, input: Pick<AlertsInput, 'userId' | 'destinations'>): boolean {
  return knownNotSentToCaller(rule, { userId: input.userId, ...input.destinations })
}

/** Its switch acts on more than one camera, whether or not this person sees the others. */
function coversSeveral(cameras: RuleCameras): boolean {
  return cameras.every || cameras.total === undefined || cameras.total > 1
}

interface PlacedRule {
  readonly rule: NcViewerRule
  readonly cameras: RuleCameras
  /** On the page of each camera it covers. */
  readonly onCamera: boolean
}

function place(input: AlertsInput): readonly PlacedRule[] {
  const { rules, actions, userId } = input
  return sortRulesByName(rules)
    .filter((rule) => isMine(rule, userId) && !isAlarmRule(alarmRelation(rule, actions)))
    .flatMap((rule) => {
      const covered = camerasOfRule(rule, input)
      if (covered === null) return []
      return [{ rule, cameras: covered, onCamera: !coversSeveral(covered) || rule.delivery !== 'system-event' }]
    })
}

/** The rules on one camera's page, by name. */
export function rulesOfCamera(input: AlertsInput, cameraId: number): readonly NcViewerRule[] {
  return place(input)
    .filter((placed) => placed.onCamera && placed.cameras.ids.includes(cameraId))
    .map((placed) => placed.rule)
}

export function buildAlertsOverview(input: AlertsInput): AlertsOverview {
  const placed = place(input)
  const byName = [...input.cameras].sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }) || a.id - b.id)
  const withRules = byName.map((camera) => ({
    camera,
    rules: placed.filter((p) => p.onCamera && p.cameras.ids.includes(camera.id)).map((p) => p.rule),
  }))
  return {
    alerting: withRules.filter((entry) => entry.rules.length > 0),
    silent: withRules.filter((entry) => entry.rules.length === 0 && !entry.camera.hidden).map((entry) => entry.camera),
    several: placed.filter((p) => coversSeveral(p.cameras)).map((p) => p.rule),
    alarm: sortRulesByName(input.rules).filter((rule) => isMine(rule, input.userId) && isAlarmRule(alarmRelation(rule, input.actions))),
  }
}
