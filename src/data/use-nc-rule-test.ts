/**
 * use-nc-rule-test — the two ways an ADMIN tests a rule from the phone.
 *
 *  - {@link useNcTestRule} fires a SAVED rule for real (`nc.testRule` on the
 *    bridge): the notification is delivered, marked [TEST]. The screen asks
 *    first, because it really sends.
 *  - {@link useNcDryRunRule} evaluates the CURRENT draft against the last
 *    {@link NC_DRY_RUN_LOOKBACK_MINUTES} minutes of persisted records through the
 *    cap (`notificationRules.testRule`), exactly as the admin editor does. It
 *    sends nothing and has no side effects; it is a mutation only to carry the
 *    whole rule object.
 *
 * Both are `auth: 'admin'` on the hub. Hiding them from a non-admin is
 * convenience; the hub is the gate. Neither invalidates anything: a test
 * changes no rule.
 */
import { useMutation, type UseMutationResult } from '@tanstack/react-query'
import type { DevicePrincipalMethod, NcConditions as HubConditions } from '@dominevo/types'
import { NcConditionsSchema as HubConditionsSchema } from '@dominevo/types/client'
import { sameValue } from '../plugins/settings-form-model.js'
import { useConnection } from '../connection/ConnectionProvider.js'
import {
  NC_DRY_RUN_LOOKBACK_MINUTES,
  NcDryRunResultSchema,
  type NcDryRunRecord,
  type NcRuleInput,
  type NcRuleTestResult,
} from './notification-center.js'
import { ncClientForTrpc } from './use-notification-center.js'
import { NcLocalizedError, ncNotConnectedError } from './nc-errors.js'

export interface NcTestRuleVars {
  readonly ruleId: string
  /** The camera to attribute the event to when the rule scopes none. */
  readonly deviceId?: number
}

/** Fire a saved rule for real. Throws on a refusal so the screen can say why. */
export function useNcTestRule(): UseMutationResult<NcRuleTestResult, Error, NcTestRuleVars> {
  const { controller } = useConnection()
  return useMutation<NcRuleTestResult, Error, NcTestRuleVars>({
    mutationFn: async ({ ruleId, deviceId }): Promise<NcRuleTestResult> => {
      const system = controller.getSystem()
      if (!system) throw ncNotConnectedError()
      return ncClientForTrpc(system.trpcClient).testRule(ruleId, deviceId)
    },
  })
}

export interface NcDryRunVars {
  /** The draft, through the same conversion a save sends (`ruleDryRunInput`). */
  readonly rule: NcRuleInput
}

/** Dry-run the draft. Resolves the evaluated records, newest first as served. */
export function useNcDryRunRule(): UseMutationResult<readonly NcDryRunRecord[], Error, NcDryRunVars> {
  const { controller } = useConnection()
  return useMutation<readonly NcDryRunRecord[], Error, NcDryRunVars>({
    mutationFn: async ({ rule }): Promise<readonly NcDryRunRecord[]> => {
      const system = controller.getSystem()
      if (!system) throw ncNotConnectedError()
      const raw: unknown = await system.trpcClient.notificationRules.testRule.mutate({
        rule: withoutActions(rule),
        lookbackMinutes: NC_DRY_RUN_LOOKBACK_MINUTES,
      })
      return NcDryRunResultSchema.parse(raw).results
    },
  })
}

/** The draft minus `actions`, which is what a dry run is asked to evaluate.
 *  A dry run judges which records MATCH; it runs no Action. Sending the
 *  rule's Action ids would fail the whole dry run on a field it never reads. */
export function withoutActions(rule: NcRuleInput): NcDryRunRule {
  const { actions: _actions, systemEventDelivery, conditions, ...rest } = rule
  const { lockMethods, serviceValue: kept, ...otherConditions } = conditions
  // The mirror keeps `lockMethods` a plain string list (a method the hub adds later must not drop the rule on
  // load); the hub's input is the method enum. A dry run is NEVER sent an altered rule: dropping a method would
  // widen it ("any method") or shrink it, and the verdict would not be the rule's. So a method this build cannot
  // send refuses the dry run.
  if (lockMethods !== undefined && !lockMethods.every(isLockMethod)) throw new NcDryRunUnknownLockMethodError()
  const serviceValue = kept === undefined ? undefined : serviceValueForHub(kept)
  const sent = {
    ...otherConditions,
    ...(lockMethods === undefined ? {} : { lockMethods }),
    ...(serviceValue === undefined ? {} : { serviceValue }),
  }
  // The combined-moments delivery (D1019) says WHEN a rule speaks, which a dry
  // run — a verdict on which records match — never reads; the published input
  // type does not know it yet, so it is left out rather than sent.
  return systemEventDelivery === undefined || systemEventDelivery.mode === 'modes'
    ? { ...rest, conditions: sent }
    : { ...rest, conditions: sent, systemEventDelivery }
}

/** The service condition as the hub's input states it. One that would lose something on the way refuses, like a method. */
function serviceValueForHub(kept: NonNullable<NcRuleInput['conditions']['serviceValue']>): HubConditions['serviceValue'] {
  const read = HubConditionsSchema.shape.serviceValue.safeParse(kept)
  if (!read.success || !sameValue(read.data, kept)) throw new NcDryRunUnknownServiceValueError()
  return read.data
}

/** The rule's service condition says something this build does not know: the hub could not be asked the same question. */
export class NcDryRunUnknownServiceValueError extends NcLocalizedError {
  constructor() {
    super('v2.nc.rules.test.dryRun.unknownServiceValue', 'dry run refused: the rule has a service condition this app cannot send')
    this.name = 'NcDryRunUnknownServiceValueError'
  }
}

/** The rule names an unlock method this build does not know: the hub could not be asked the same question. */
export class NcDryRunUnknownLockMethodError extends NcLocalizedError {
  constructor() {
    super('v2.nc.rules.test.dryRun.unknownLockMethod', 'dry run refused: the rule has a lock method this app cannot send')
    this.name = 'NcDryRunUnknownLockMethodError'
  }
}

const LOCK_METHODS: readonly DevicePrincipalMethod[] = ['pin', 'rfid', 'fingerprint', 'finger-vein', 'face', 'biometric', 'manual', 'remote', 'auto', 'schedule', 'unknown']

function isLockMethod(value: string): value is DevicePrincipalMethod {
  return LOCK_METHODS.some((method) => method === value)
}

/** What a dry run is sent: the draft without actions, and without the modes delivery. */
export type NcDryRunRule = Omit<NcRuleInput, 'actions' | 'systemEventDelivery' | 'conditions'> & {
  readonly conditions: Omit<NcRuleInput['conditions'], 'lockMethods' | 'serviceValue'> & {
    readonly lockMethods?: DevicePrincipalMethod[]
    readonly serviceValue?: HubConditions['serviceValue']
  }
  readonly systemEventDelivery?: Exclude<NcRuleInput['systemEventDelivery'], { readonly mode: 'modes' } | undefined>
}
