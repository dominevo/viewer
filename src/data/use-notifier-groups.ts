/**
 * use-notifier-groups — the hub's groups of destinations and who is in each. A rule that names a group
 * reaches its members, so a destination that is not the person's own may still arrive on their phone.
 *
 * For an administrator only: the hub answers anybody else with their own rows, and an empty answer
 * would read as "there is no group".
 */
import { useQuery, type UseQueryResult } from '@tanstack/react-query'
import { z } from 'zod'

import type { NotifierGroups } from '../components/notifications/target-ownership.js'
import { useConnection } from '../connection/ConnectionProvider.js'
import { ncNotConnectedError } from './nc-errors.js'
import { trpcLeafCall } from './trpc-leaf-call.js'

const GROUPS_KEY = ['v2', 'nc', 'notifier-groups'] as const
const GROUPS_ADDON = 'core-notifier'
const GROUPS_STALE_MS = 30_000

const GroupRowsSchema = z.array(
  z.object({
    id: z.string(),
    formValues: z.looseObject({ members: z.array(z.object({ targetId: z.string() })).optional() }),
  }),
)

/** Throws on a row that cannot be read: a group with a member left out would say "not sent to you" wrongly. */
export function parseNotifierGroups(raw: unknown): NotifierGroups {
  return new Map(GroupRowsSchema.parse(raw).map((row) => [row.id, (row.formValues.members ?? []).map((member) => member.targetId)]))
}

export function useNotifierGroups(enabled: boolean): UseQueryResult<NotifierGroups> {
  const { controller, state } = useConnection()
  return useQuery<NotifierGroups>({
    queryKey: GROUPS_KEY,
    enabled: enabled && state === 'connected',
    staleTime: GROUPS_STALE_MS,
    queryFn: async () => {
      const system = controller.getSystem()
      if (!system) throw ncNotConnectedError()
      return parseNotifierGroups(await trpcLeafCall(system.trpcClient, ['integrationInstances', 'listInstances'], 'query', { addonId: GROUPS_ADDON }))
    },
  })
}
