/**
 * A hub for the Alerts pages: invented cameras and rules, and a store that merges a rule patch the way
 * the hub does (`conditions` is replaced whole except `serviceValue`, everything else key by key).
 */
import type { HubResponses } from './hub-stub.js'

export type JsonRule = Readonly<Record<string, unknown>>

export function field(input: unknown, key: string): unknown {
  return input !== null && typeof input === 'object' && key in input ? Reflect.get(input, key) : undefined
}

const record = (value: unknown): Record<string, unknown> => (value !== null && typeof value === 'object' ? { ...value } : {})

export function alertRule(id: string, name: string, over: JsonRule = {}): JsonRule {
  return {
    id,
    name,
    enabled: true,
    delivery: 'immediate',
    conditions: { classes: ['person'], devices: [1] },
    targets: [{ targetId: 't1' }, { targetId: 't2' }],
    media: {},
    priority: 3,
    createdBy: 'u1',
    createdAt: 1,
    updatedAt: 1,
    disabledTargetIds: [],
    readOnly: false,
    ...over,
  }
}

export function alertCamera(id: number, name: string, features: readonly string[] = []): JsonRule {
  return { id, name, type: 'camera', isCamera: true, online: true, disabled: false, features, location: null }
}

/** The hub's merge of `nc.updateRule`. */
export function mergeRulePatch(stored: JsonRule, patch: unknown, clear: unknown = []): JsonRule {
  const changes = record(patch)
  const kept = field(stored.conditions, 'serviceValue')
  const conditions = changes.conditions === undefined ? record(stored.conditions) : record(changes.conditions)
  const merged = {
    ...stored,
    ...changes,
    conditions: conditions.serviceValue === undefined && kept !== undefined ? { ...conditions, serviceValue: kept } : conditions,
  }
  const cleared = new Set(Array.isArray(clear) ? clear : [])
  return Object.fromEntries(Object.entries(merged).filter(([key]) => !cleared.has(key)))
}

export interface AlertsHubOptions {
  readonly rules?: readonly JsonRule[]
  readonly cameras?: readonly JsonRule[]
  readonly admin?: boolean
  readonly actions?: readonly JsonRule[]
  readonly summaries?: readonly JsonRule[]
  readonly timelapses?: readonly JsonRule[]
  /** `undefined`: a hub without the personal stop. */
  readonly stops?: { readonly stopped: readonly number[]; readonly muted: readonly number[] }
  readonly refuseWrites?: boolean
  /** This person's own destinations; `undefined`: the hub does not answer for them. */
  readonly ownTargets?: readonly string[]
  /** The groups of destinations, with their members. */
  readonly groups?: Readonly<Record<string, readonly string[]>>
  readonly zones?: readonly { readonly id: string; readonly name: string }[]
}

export interface AlertsHub {
  readonly responses: HubResponses
  readonly rules: () => readonly JsonRule[]
}

export function alertsHub(options: AlertsHubOptions): AlertsHub {
  let rules = options.rules ?? []
  let stopped = options.stops?.stopped ?? []
  let muted = options.stops?.muted ?? []
  const refuse = (): void => {
    if (options.refuseWrites === true) throw new Error('refused by the hub')
  }
  const custom = (input?: unknown): unknown => {
    const body = field(input, 'input')
    switch (field(input, 'action')) {
      case 'nc.listRules':
        return { rules }
      case 'nc.listTimelapseRules':
        return { rules: options.timelapses ?? [] }
      case 'nc.listSummaryRules':
        return { rules: options.summaries ?? [], canAuthor: true }
      case 'nc.updateRule': {
        refuse()
        const id = field(body, 'ruleId')
        rules = rules.map((rule) => (rule.id === id ? mergeRulePatch(rule, field(body, 'patch'), field(body, 'clear')) : rule))
        const { readOnly: _readOnly, ...rule } = rules.find((entry) => entry.id === id) ?? {}
        return { rule }
      }
      default:
        throw new Error('NOT_FOUND')
    }
  }
  const houseSwitch = (deviceId: number) => ({
    deviceId,
    switches: [
      { id: 'notifications', label: 'Notifications', costWhenOff: '', authority: '', available: true, unavailableReason: null, enabled: !muted.includes(deviceId), warning: null },
    ],
  })
  const instances = (input?: unknown): unknown => {
    if (field(input, 'addonId') === 'core-notifier') {
      if (options.groups === undefined) throw new Error('NOT_FOUND')
      return Object.entries(options.groups).map(([id, members]) => ({ id, name: id, kind: 'group', formValues: { members: members.map((targetId) => ({ targetId })) } }))
    }
    if (options.ownTargets === undefined) throw new Error('down')
    return options.ownTargets.map((id) => ({ id, name: id, kind: 'phone', formValues: { ownerUserId: 'u1' } }))
  }
  const responses: HubResponses = {
    'integrationInstances.listInstances': instances,
    'auth.me': { id: 'u1', username: 'user', isAdmin: options.admin === true },
    'deviceManager.listAll': options.cameras ?? [],
    'addons.custom': custom,
    'zones.listZones': options.zones ?? [],
    'pipelineOrchestrator.getCameraSwitches': (input?: unknown) => houseSwitch(Number(field(input, 'deviceId'))),
    ...(options.admin === true
      ? {
          'actions.list': options.actions ?? [],
          'pipelineOrchestrator.setCameraSwitch': (input?: unknown) => {
            refuse()
            const id = Number(field(input, 'deviceId'))
            muted = field(input, 'enabled') === true ? muted.filter((entry) => entry !== id) : [...muted, id]
            return houseSwitch(id)
          },
        }
      : {}),
    ...(options.stops === undefined
      ? {}
      : {
          'notificationRules.listMyDeviceStops': () => ({ stoppedDeviceIds: stopped, mutedForAllDeviceIds: muted }),
          'notificationRules.setMyDeviceStop': (input?: unknown) => {
            refuse()
            const id = Number(field(input, 'deviceId'))
            stopped = field(input, 'stopped') === true ? [...stopped, id] : stopped.filter((entry) => entry !== id)
            return { success: true }
          },
        }),
  }
  return { responses, rules: () => rules }
}
