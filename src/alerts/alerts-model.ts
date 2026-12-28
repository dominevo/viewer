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
import { isSnoozeExempt } from '../components/notifications/rule-field-choices.js'
import { sortRulesByName } from '../components/notifications/rule-row.js'

/** What these pages need to know of a camera. */
export interface AlertCamera {
  readonly id: number
  readonly name: string
  /** Hidden on this phone. */
  readonly hidden: boolean
  readonly doorbell: boolean
}

/** The cameras a rule covers. `every`: it names none, so a camera added tomorrow is covered too. */
export interface RuleCameras {
  readonly ids: readonly number[]
  readonly every: boolean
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
  readonly userId: string | undefined
}

const DOORBELL_KIND = 'doorbell'
const CAMERA_TYPE = 'camera'

/** `null`: the rule is not about cameras. */
export function camerasOfRule(rule: Pick<NcViewerRule, 'delivery' | 'conditions'>, cameras: readonly AlertCamera[]): RuleCameras | null {
  switch (ruleKindOf(rule)) {
    case 'detection':
    case 'sound':
    case 'occupancy':
      return scoped(rule.conditions, cameras, cameras)
    case 'sensor':
      return sensorCameras(rule.conditions, cameras)
    case 'device-events':
    case 'system':
      return systemCameras(rule.conditions, cameras)
    default:
      return null
  }
}

function scoped(conditions: NcConditions, whenUnnamed: readonly AlertCamera[], cameras: readonly AlertCamera[]): RuleCameras | null {
  const named = conditions.devices ?? []
  const excluded = new Set(conditions.devicesExclude ?? [])
  const base = named.length > 0 ? cameras.filter((camera) => named.includes(camera.id)) : whenUnnamed
  const ids = base.filter((camera) => !excluded.has(camera.id)).map((camera) => camera.id)
  return ids.length === 0 ? null : { ids, every: named.length === 0 && excluded.size === 0 }
}

/** A sensor rule is about cameras when it names some, or when it is about the bell of any doorbell. */
function sensorCameras(conditions: NcConditions, cameras: readonly AlertCamera[]): RuleCameras | null {
  const kinds = conditions.sensorKinds ?? []
  const onlyBells = kinds.length > 0 && kinds.every((kind) => kind === DOORBELL_KIND)
  if ((conditions.devices ?? []).length === 0 && !onlyBells) return null
  return scoped(conditions, cameras.filter((camera) => camera.doorbell), cameras)
}

/** "A camera went offline": only when the rule is limited to cameras, by type or by naming nothing else. */
function systemCameras(conditions: NcConditions, cameras: readonly AlertCamera[]): RuleCameras | null {
  const event = conditions.systemEvent
  if (event === undefined) return null
  const known = new Set(cameras.map((camera) => camera.id))
  const named = event.deviceIds ?? []
  const types = event.deviceTypes ?? []
  const byType = types.length > 0 && types.every((type) => type === CAMERA_TYPE)
  const byName = named.length > 0 && named.every((id) => known.has(id))
  if (!byType && !byName) return null
  return scoped({ devices: named, ...(event.excludeDeviceIds === undefined ? {} : { devicesExclude: event.excludeDeviceIds }) }, cameras, cameras)
}

export function alarmRelation(rule: Pick<NcViewerRule, 'conditions' | 'actions'>, actions: readonly NcListedAction[] | undefined): AlarmRelation {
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
function isMine(rule: NcViewerRule, userId: string | undefined): boolean {
  return rule.ownerUserId === undefined || rule.ownerUserId === userId
}

interface PlacedRule {
  readonly rule: NcViewerRule
  readonly cameras: RuleCameras
  /** On the page of each camera it covers. */
  readonly onCamera: boolean
}

function place({ rules, cameras, actions, userId }: AlertsInput): readonly PlacedRule[] {
  return sortRulesByName(rules)
    .filter((rule) => isMine(rule, userId) && !isAlarmRule(alarmRelation(rule, actions)))
    .flatMap((rule) => {
      const covered = camerasOfRule(rule, cameras)
      if (covered === null) return []
      const single = covered.ids.length === 1 && !covered.every
      return [{ rule, cameras: covered, onCamera: single || rule.delivery !== 'system-event' }]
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
    several: placed.filter((p) => p.cameras.every || p.cameras.ids.length > 1).map((p) => p.rule),
    alarm: sortRulesByName(input.rules).filter((rule) => isMine(rule, input.userId) && isAlarmRule(alarmRelation(rule, input.actions))),
  }
}
