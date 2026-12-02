/**
 * useAddonEventKinds — the event kinds addons declared, as a notification rule's
 * `addon-event` picker lists them (planning#855): `nodes.listAddonEventKinds`,
 * the method the admin UI's event views read.
 *
 * Read only while `enabled`. An answer that does not parse THROWS — never an
 * empty list, which would call every stored kind "no longer declared" (D315).
 */
import { useQuery, type UseQueryResult } from '@tanstack/react-query'
import { z } from 'zod'
import { useConnection } from '../connection/ConnectionProvider.js'
import { capQuery } from './cap-query.js'

const ADDON_EVENT_KINDS_STALE_MS = 60_000

/** Only what the picker reads; the payload schema and the rest are ignored. */
const ListedAddonEventKindsWireSchema = z.array(
  z.object({
    /** `<addonId>/<kind>` — what a rule stores. */
    id: z.string().min(1),
    addonId: z.string().min(1),
    label: z.object({ en: z.string() }),
  }),
)

/** One declared kind as the picker draws it. */
export interface ListedAddonEventKindLike {
  readonly id: string
  readonly addonId: string
  /** The declared English label; the viewer carries no addon catalog. */
  readonly label: string
}

export function addonEventKindsKey(): readonly unknown[] {
  return ['v2', 'nc-pickers', 'addon-event-kinds']
}

/** The declared kinds, or `null` when the answer is not a kind list. */
export function parseAddonEventKinds(raw: unknown): readonly ListedAddonEventKindLike[] | null {
  const parsed = ListedAddonEventKindsWireSchema.safeParse(raw)
  if (!parsed.success) return null
  return parsed.data.map((row) => ({ id: row.id, addonId: row.addonId, label: row.label.en }))
}

export function useAddonEventKinds(
  enabled: boolean,
): UseQueryResult<readonly ListedAddonEventKindLike[]> {
  const { controller, state } = useConnection()
  return useQuery<readonly ListedAddonEventKindLike[]>({
    queryKey: addonEventKindsKey(),
    enabled: enabled && state === 'connected',
    staleTime: ADDON_EVENT_KINDS_STALE_MS,
    queryFn: async () => {
      const system = controller.getSystem()
      if (!system) throw new Error('not connected')
      const raw: unknown = await capQuery(
        system.trpcClient as unknown as Record<string, unknown>,
        'nodes',
        'listAddonEventKinds',
        undefined,
        { rethrow: true },
      )
      const kinds = parseAddonEventKinds(raw)
      if (kinds === null) throw new Error('addon event kinds unreadable')
      return kinds
    },
  })
}
