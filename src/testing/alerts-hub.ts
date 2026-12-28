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
  readonly zones?: readonly { readonly id: string; readonly name: string }[]
}

export interface AlertsHub {
  readonly responses: HubResponses
  readonly rules: () => readonly JsonRule[]
}

export function alertsHub(options: AlertsHubOptions): AlertsHub {
  let rules = options.rules ?? []
  let stopped = options.stops?.stopped ?? []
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
  const responses: HubResponses = {
    'auth.me': { id: 'u1', username: 'user', isAdmin: options.admin === true },
    'deviceManager.listAll': options.cameras ?? [],
    'addons.custom': custom,
    'zones.listZones': options.zones ?? [],
    ...(options.admin === true ? { 'actions.list': options.actions ?? [] } : {}),
    ...(options.stops === undefined
      ? {}
      : {
          'notificationRules.listMyDeviceStops': () => ({ stoppedDeviceIds: stopped, mutedForAllDeviceIds: options.stops?.muted ?? [] }),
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
