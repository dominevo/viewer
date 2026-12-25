/**
 * kit-app-rules — `useAppRules`: the notification rules of one app or of all of them, through the hub's one door
 * (`appRules`), and the changes a person makes to them (planning#1504). The shapes and their readers are in
 * `app-rules-model.ts`.
 *
 * Only what the hub confirmed is shown. A change resolves to one typed outcome and never throws; one that got no answer
 * is not "saved", is never sent again by itself, and the hub is read again to see what it holds.
 */
import { useCallback, useMemo } from 'react'
import { onlineManager, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'

import { isMissingProcedureError } from '../auth/missing-procedure.js'
import { useConnection } from '../connection/ConnectionProvider.js'
import { BULK_QUERY_DEADLINE_MS } from '../data/cap-query.js'
import { resolveLanguage, useLanguage } from '../data/use-language.js'
import { useAdminVerdict, useMe } from '../data/use-me.js'
import { log } from '../lib/logger.js'
import {
  changeOutcome,
  mergeSources,
  NO_ANSWER,
  readAppRuleList,
  readAppRuleSources,
  targetsText,
  withoutNotShown,
  type AppRule,
  type AppRuleKind,
  type AppRuleKnownTarget,
  type AppRuleList,
  type AppRuleSourceView,
  type AppRuleTargetOption,
  type AppRuleTargets,
  type RuleConfig,
  type RuleOutcome,
  type SourceRule,
  type TargetsText,
} from './app-rules-model.js'
import { useCapClient } from './kit-cap-client.js'
import { useKitFeatureRetry } from './kit-feature.js'

const CAP = 'appRules'
const RULES_KEY = ['plugin', 'app-rules'] as const
const LIST_KEY = [...RULES_KEY, 'list'] as const

export interface AppRulesOptions {
  /** Only this addon's rules and kinds. */
  readonly addonId?: string
  /** `mine`: the person's own rules. `all`: everything the hub shows them; for an administrator, every rule. */
  readonly scope: 'mine' | 'all'
  /** Administrators only: whom new rules are for, and whose targets are offered. A person's own session ignores it. */
  readonly ownerUserId?: string
}

export interface AppRulesData {
  readonly status: 'ready'
  readonly rules: readonly AppRule[]
  /** Every addon the hub named, the ones that did not answer included. */
  readonly sources: readonly AppRuleSourceView[]
  /** What a target field may choose from; `null`: could not be read. */
  readonly targetOptions: readonly AppRuleTargetOption[] | null
  /** Unreadable entries that name no addon. */
  readonly unplaced: number
  /** The last read failed: these are the values of the one before it. */
  readonly refreshFailed: boolean
}

/** `pending`: not answered yet. `failed`: it did not, or cannot now. `absent`: this hub has no rules of apps. */
export type AppRulesState = { readonly status: 'pending' | 'failed' | 'absent' } | AppRulesData

export interface SaveAppRule {
  readonly addonId: string
  readonly kind: AppRuleKind
  /** The rule as it was read; `null` makes a new one. */
  readonly rule: AppRule | null
  readonly name: string
  readonly enabled: boolean
  /** Only the keys that changed (`configPatch`): the hub keeps the others. */
  readonly config: RuleConfig
}

export interface TestAppRule {
  readonly addonId: string
  readonly kind: AppRuleKind
  /** Every setting of the rule, not a patch: the hub fills what is missing from the kind's defaults, not from a stored rule. */
  readonly config: RuleConfig
}

export interface AppRules {
  readonly state: AppRulesState
  /** Reads the hub again; the known values stay up meanwhile. */
  readonly retry: () => void
  readonly save: (change: SaveAppRule) => Promise<RuleOutcome>
  readonly setEnabled: (rule: AppRule, enabled: boolean) => Promise<RuleOutcome>
  readonly remove: (rule: AppRule) => Promise<RuleOutcome>
  /** Sends once, now, what a rule with these settings would send. Nothing is stored. */
  readonly test: (request: TestAppRule) => Promise<RuleOutcome>
}

interface RuleCommand {
  readonly method: 'save' | 'setEnabled' | 'delete' | 'test'
  readonly input: Readonly<Record<string, unknown>>
}

/** One read: `null` on a hub without the capability; throws when it failed or cannot be read, which is never "empty". */
async function readOrThrow<T>(call: Promise<unknown>, read: (raw: unknown) => T | null): Promise<T | null> {
  let raw: unknown
  try {
    raw = await call
  } catch (error) {
    if (isMissingProcedureError(error)) return null
    throw error
  }
  if (raw === null) return null
  const value = read(raw)
  if (value === null) throw new Error('the notification rules of the apps could not be read')
  return value
}

function withRule(list: AppRuleList, addonId: string, rule: SourceRule): AppRuleList {
  return {
    ...list,
    rules: list.rules.map((held) => (held.addonId === addonId && held.id === rule.id ? { ...rule, addonId, ownerName: held.ownerName } : held)),
  }
}

function withoutRule(list: AppRuleList, gone: AppRule): AppRuleList {
  return { ...list, rules: list.rules.filter((held) => held.addonId !== gone.addonId || held.id !== gone.id) }
}

/** `isMine`: the rule belongs to the person who reads it. `knownTargets`: the rule's own; without it nothing is called gone. */
export type RuleTargetsText = (targets: AppRuleTargets, options: readonly AppRuleTargetOption[] | null, isMine: boolean, knownTargets?: readonly AppRuleKnownTarget[]) => TargetsText

/** Where a rule sends, in the shell's words, for an app that draws its own list of rules. */
export function useRuleTargetsText(): RuleTargetsText {
  const { t } = useTranslation()
  return useCallback((targets, options, isMine, knownTargets) => targetsText(t, targets, options, isMine, knownTargets), [t])
}

export function useAppRules({ addonId, scope, ownerUserId }: AppRulesOptions): AppRules {
  const client = useCapClient()
  const queryClient = useQueryClient()
  const { state: connection } = useConnection()
  const { data: me, fetchStatus: meFetch } = useMe()
  const rereadMe = useKitFeatureRetry()
  const verdict = useAdminVerdict()
  const { preference } = useLanguage()
  const locale = resolveLanguage(preference)
  /** Until the hub said who is asking nothing is asked: whose rules an answer holds, and whose are "mine", would not be known. */
  const personId = me?.id ?? null
  const owner = verdict === 'admin' ? ownerUserId : undefined
  const enabled = connection === 'connected' && personId !== null

  const listInput = useMemo(() => ({ ...(addonId !== undefined ? { addonId } : {}), ...(scope === 'mine' ? { mine: true } : {}), locale }), [addonId, scope, locale])
  const sourcesInput = useMemo(() => ({ locale, ...(owner !== undefined ? { ownerUserId: owner } : {}) }), [locale, owner])
  // The hub waits for each addon with a bound of its own, longer than a badge read's deadline: a slow one must reach us as `unavailable`.
  const list = useQuery({
    queryKey: [...LIST_KEY, personId, listInput],
    enabled,
    queryFn: () => readOrThrow(client.query(CAP, 'list', listInput, { deadlineMs: BULK_QUERY_DEADLINE_MS }), readAppRuleList),
  })
  const sources = useQuery({
    queryKey: [...RULES_KEY, 'sources', personId, sourcesInput],
    enabled,
    queryFn: () => readOrThrow(client.query(CAP, 'listSources', sourcesInput, { deadlineMs: BULK_QUERY_DEADLINE_MS }), readAppRuleSources),
  })

  const { data: listData } = list
  const { data: sourcesData } = sources
  const refreshFailed = list.isError || sources.isError
  const cannotAnswer = refreshFailed || verdict === 'unknown' || connection === 'disconnected' || meFetch === 'paused' || list.fetchStatus === 'paused' || sources.fetchStatus === 'paused'
  const state = useMemo((): AppRulesState => {
    if (listData === null || sourcesData === null) return { status: 'absent' }
    if (listData === undefined || sourcesData === undefined) return { status: cannotAnswer ? 'failed' : 'pending' }
    const offered = addonId === undefined ? sourcesData.sources : sourcesData.sources.filter((source) => source.addonId === addonId)
    return {
      status: 'ready',
      rules: listData.rules,
      sources: mergeSources(listData.sources, offered),
      targetOptions: sourcesData.targetOptions,
      // An entry without an addon says nothing about the one asked for.
      unplaced: listData.unplaced + (addonId === undefined ? sourcesData.unplaced : 0),
      refreshFailed,
    }
  }, [listData, sourcesData, addonId, cannotAnswer, refreshFailed])

  const reread = useCallback(() => queryClient.invalidateQueries({ queryKey: RULES_KEY }), [queryClient])
  // The reads of the rules start by themselves once it is known who is asking.
  const retry = useCallback(() => void (personId === null ? rereadMe() : reread()), [personId, rereadMe, reread])

  /**
   * Puts what a change confirmed into every list THIS person holds; a read already on its way may be older, so it is
   * dropped. Never another person's: the hub may hide from them what it answered here (destinations, settings).
   */
  const confirm = useCallback(
    async (update: (held: AppRuleList) => AppRuleList): Promise<void> => {
      const queryKey = [...LIST_KEY, personId]
      await queryClient.cancelQueries({ queryKey })
      queryClient.setQueriesData<AppRuleList | null>({ queryKey }, (held) => (held === undefined || held === null ? held : update(held)))
    },
    [personId, queryClient],
  )

  const { mutateAsync } = useMutation({
    mutationKey: RULES_KEY,
    mutationFn: ({ method, input }: RuleCommand) => client.mutate(CAP, method, input),
  })

  const send = useCallback(
    async (method: RuleCommand['method'], input: RuleCommand['input']): Promise<RuleOutcome> => {
      try {
        // Without a network the query library would hold the change and send it on the next connection, long after "no answer".
        if (!enabled || !onlineManager.isOnline()) throw new Error('not connected')
        return changeOutcome(await mutateAsync({ method, input: { ...input, locale } }))
      } catch (error) {
        log.warn('plugin', 'app rules: a change got no answer', { addonId: input['addonId'], method, error: error instanceof Error ? error.message : String(error) })
        return NO_ANSWER
      }
    },
    [enabled, locale, mutateAsync],
  )

  /** Shows what the outcome confirmed, and reads the hub again when it may hold something else than what is shown. */
  const settle = useCallback(
    async (changedAddonId: string, outcome: RuleOutcome): Promise<RuleOutcome> => {
      if (outcome.kind === 'saved' || outcome.kind === 'conflict') await confirm((held) => withRule(held, changedAddonId, outcome.rule))
      if (outcome.kind !== 'invalid' && outcome.kind !== 'refused') void reread()
      return outcome
    },
    [confirm, reread],
  )

  const save = useCallback(
    async ({ addonId: ruleAddonId, kind, rule, name, enabled: on, config }: SaveAppRule): Promise<RuleOutcome> => {
      // A stored rule keeps its owner; naming one matters only for a personal rule that is new, or that its owner never saved.
      const takesOwner = owner !== undefined && (rule === null ? kind.level === 'personal' : rule.ownerUserId === owner)
      const outcome = await send('save', {
        addonId: ruleAddonId,
        kindId: kind.kindId,
        ...(rule !== null ? { id: rule.id, ifRev: rule.rev } : {}),
        ...(takesOwner ? { ownerUserId: owner } : {}),
        name,
        enabled: on,
        config: withoutNotShown(config),
      })
      return settle(ruleAddonId, outcome)
    },
    [owner, send, settle],
  )

  const setEnabled = useCallback(
    async (rule: AppRule, on: boolean): Promise<RuleOutcome> => settle(rule.addonId, await send('setEnabled', { addonId: rule.addonId, id: rule.id, enabled: on })),
    [send, settle],
  )

  const remove = useCallback(
    async (rule: AppRule): Promise<RuleOutcome> => {
      const outcome = await send('delete', { addonId: rule.addonId, id: rule.id })
      if (outcome.kind === 'done') await confirm((held) => withoutRule(held, rule))
      return settle(rule.addonId, outcome)
    },
    [confirm, send, settle],
  )

  const test = useCallback(
    ({ addonId: ruleAddonId, kind, config }: TestAppRule): Promise<RuleOutcome> =>
      send('test', {
        addonId: ruleAddonId,
        kindId: kind.kindId,
        ...(owner !== undefined && kind.level === 'personal' ? { ownerUserId: owner } : {}),
        config: withoutNotShown(config),
      }),
    [owner, send],
  )

  return useMemo(() => ({ state, retry, save, setEnabled, remove, test }), [state, retry, save, setEnabled, remove, test])
}
