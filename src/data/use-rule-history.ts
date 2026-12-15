/**
 * use-rule-history — the admin read behind a rule's "last run" line, on the
 * `notificationRules` cap: `getRuleLastRuns({})`, every rule's newest delivery
 * in ONE answer. The Rules tab asks it once for the whole list
 * ({@link useRuleLastRuns}); never a per-card read.
 *
 * `auth: 'admin'`: asked ONLY once the hub has confirmed the session is an
 * admin (`useAdminVerdict`): a non-admin's FORBIDDEN would otherwise land as a
 * failure on every card, and a pending verdict must not guess.
 *
 * The call rides {@link capQuery} with `rethrow`, so a failed or unanswered
 * read is an ERROR (D315) and never an empty answer; a hub without the method
 * answers `null`, which here is a failure to read too.
 */
import { useQuery, type UseQueryResult } from '@tanstack/react-query'
import { NcRuleLastRunsSchema } from '@dominevo/types/client'
import type { NcRuleLastRuns } from '@dominevo/types'
import { useConnection } from '../connection/ConnectionProvider.js'
import { BULK_QUERY_DEADLINE_MS, capQuery } from './cap-query.js'
import { ncNotConnectedError } from './nc-errors.js'
import { useAdminVerdict, type AdminVerdict } from './use-me.js'
import type { RuleLastRunsRead } from '../components/notifications/rule-last-run.js'

const CAP = 'notificationRules'

const LAST_RUNS_KEY = ['v2', 'nc', 'rule-last-runs'] as const

/** Pure: the answer of `getRuleLastRuns`, or a throw — never a guessed empty. */
export function parseRuleLastRuns(raw: unknown): NcRuleLastRuns {
  if (raw === null) throw new Error(`${CAP}.getRuleLastRuns is not available on this hub`)
  const parsed = NcRuleLastRunsSchema.safeParse(raw)
  if (!parsed.success) throw new Error(`${CAP}.getRuleLastRuns answered an unreadable shape`)
  return parsed.data
}

/** Cache tuning for one admin read. */
interface AdminCapQueryOptions {
  readonly staleTime?: number
  readonly gcTime?: number
}

/**
 * An admin read, and WHY it may not have been asked. `asked` is the enable
 * gate (a confirmed admin, connected); `verdict` and `connected` are its two
 * halves, kept apart because they mean different things to a screen: only
 * `verdict === 'not-admin'` is a claim about the viewer's role. A reconnect
 * (`connected: false`) or a failed `auth.me` (`verdict: 'unknown'`) is not.
 */
export interface AdminCapRead<T> {
  readonly asked: boolean
  readonly verdict: AdminVerdict
  readonly connected: boolean
  readonly query: UseQueryResult<T>
}

/** The tRPC proxy, read by path (the documented `cap-query.ts` boundary). */
type CapClient = Record<string, unknown>

/** Every call bounded as a page read, and a failure is an ERROR, never `null`. */
const ADMIN_READ_OPTIONS = { deadlineMs: BULK_QUERY_DEADLINE_MS, rethrow: true } as const

/**
 * One admin query on the cap. `fetch` makes the `capQuery` call itself, with
 * the cap and method as LITERALS so `check-cap-query-names` can resolve them.
 */
function useAdminCapQuery<T>(
  key: readonly unknown[],
  fetch: (client: CapClient) => Promise<unknown>,
  parse: (raw: unknown) => T,
  options: AdminCapQueryOptions = {},
): AdminCapRead<T> {
  const { controller, state } = useConnection()
  const verdict = useAdminVerdict()
  const connected = state === 'connected'
  const asked = verdict === 'admin' && connected
  const query = useQuery<T>({
    queryKey: key,
    enabled: asked,
    staleTime: options.staleTime ?? 30_000,
    ...(options.gcTime !== undefined ? { gcTime: options.gcTime } : {}),
    queryFn: async (): Promise<T> => {
      const system = controller.getSystem()
      if (!system) throw ncNotConnectedError()
      // The documented tRPC boundary (`cap-query.ts`): the proxy is read by
      // path, and the answer is validated right here by `parse`.
      const raw: unknown = await fetch(system.trpcClient as unknown as CapClient)
      return parse(raw)
    },
  })
  return { asked, verdict, connected, query }
}

/**
 * Every rule's last run, for the WHOLE list — call it once, in the list.
 * `hidden` for a viewer the hub has not confirmed as an admin. For a confirmed
 * admin a dropped connection changes nothing that was answered: the cached
 * answer keeps showing (no line blinks on a reconnect), and with no answer yet
 * the line waits, blank.
 */
export function useRuleLastRuns(): RuleLastRunsRead {
  const { verdict, query } = useAdminCapQuery(
    LAST_RUNS_KEY,
    (client) => capQuery(client, 'notificationRules', 'getRuleLastRuns', {}, ADMIN_READ_OPTIONS),
    parseRuleLastRuns,
  )
  if (verdict !== 'admin') return { state: 'hidden' }
  if (query.data !== undefined) return { state: 'answered', data: query.data }
  if (query.isError) return { state: 'failed' }
  return { state: 'pending' }
}
