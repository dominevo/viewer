/**
 * use-doorbell-ring — the signed-in person's phones against one camera's doorbell (`doorbellCall.getMine` / `setMine`).
 *
 * Asked only of a camera that has a doorbell. `null` data = a hub older than the methods, an error = not known: never
 * "no phones". A write's answer is the new truth, and a read still on its way is dropped so it cannot put the old one
 * back. Writes of one doorbell run one after another, so their answers arrive in the order they were made.
 */
import { useMutation, useMutationState, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'

import { useServer } from '../app/ServerProvider.js'
import { sessionDiscriminator } from '../app/session-key.js'
import { isMissingProcedureError } from '../auth/missing-procedure.js'
import { useConnection } from '../connection/ConnectionProvider.js'
import { CommandAnswerUnreadableError } from '../lib/command-error-text.js'
import { capMutateOrThrow, capQuery } from './cap-query.js'
import { parseRingList, parseRingSetAnswer, ringWriteOf, type RingChoice, type RingList, type RingSetAnswer } from './doorbell-ring.js'
import { useDeviceCapNames } from './use-device-cap-names.js'

export interface RingChange {
  readonly phoneId: number
  readonly mode: RingChoice
}

/** What is known of the last change of one phone. */
export interface RingWrite {
  readonly pending: boolean
  /** The hub's reason for not taking it. */
  readonly refusal: string | null
  /** The call failed. */
  readonly error: Error | null
}

export interface DoorbellRing {
  /** `hidden` = nothing to draw: not a doorbell, an older hub, no phone, or not answered yet. */
  readonly state: 'hidden' | 'failed' | 'listed'
  readonly phones: RingList['phones']
  readonly writes: ReadonlyMap<number, RingWrite>
  readonly choose: (change: RingChange) => void
}

export async function keepRingAnswer(client: QueryClient, queryKey: readonly unknown[], list: RingList): Promise<void> {
  await client.cancelQueries({ queryKey })
  client.setQueryData(queryKey, list)
}

export function useDoorbellRing(deviceId: number): DoorbellRing {
  const { controller, state: connection } = useConnection()
  const { server, sessionToken } = useServer()
  const queryClient = useQueryClient()
  const caps = useDeviceCapNames(deviceId, true)
  const doorbell = !caps.isPlaceholderData && (caps.data?.includes('doorbell') ?? false)
  const queryKey = ['v2', 'doorbell-ring', server?.serverUrl ?? null, sessionDiscriminator(sessionToken), deviceId] as const
  const mutationKey = [...queryKey, 'set'] as const

  const trpc = (): Record<string, unknown> => {
    const system = controller.getSystem()
    if (!system) throw new Error('not connected')
    // The cap helpers walk the tRPC proxy by path (see cap-query.ts).
    return system.trpcClient as unknown as Record<string, unknown>
  }

  const query = useQuery<RingList | null>({
    queryKey,
    enabled: doorbell && connection === 'connected',
    staleTime: 0,
    queryFn: async () => {
      const client = trpc()
      let raw: unknown
      try {
        raw = await capQuery(client, 'doorbellCall', 'getMine', { deviceId }, { rethrow: true })
      } catch (error) {
        if (isMissingProcedureError(error)) return null
        throw error
      }
      if (raw === null) return null
      const list = parseRingList(raw)
      if (list === null) throw new Error('doorbell choices unreadable')
      return list
    },
  })

  const { mutate } = useMutation<RingSetAnswer, Error, RingChange>({
    mutationKey,
    scope: { id: mutationKey.join('|') },
    mutationFn: async ({ phoneId, mode }) => {
      const client = trpc()
      const answer = parseRingSetAnswer(await capMutateOrThrow(client, 'doorbellCall', 'setMine', { deviceId, phoneId, mode }))
      if (answer === null) throw new CommandAnswerUnreadableError('doorbellCall.setMine answered something else')
      return answer
    },
    onMutate: () => queryClient.cancelQueries({ queryKey }),
    onSuccess: async (answer) => {
      if (!answer.refused) await keepRingAnswer(queryClient, queryKey, answer.list)
    },
    // The command may have run: what the hub holds is read again.
    onError: () => queryClient.invalidateQueries({ queryKey }),
  })

  const made = useMutationState({
    filters: { mutationKey },
    select: ({ state }) => ({
      write: ringWriteOf(state.variables, state.data),
      pending: state.status === 'pending',
      error: state.error,
    }),
  })
  // Oldest first, so the last change of a phone is the one that stands.
  const writes = new Map<number, RingWrite>(
    made.flatMap(({ write, pending, error }) =>
      write === null ? [] : [[write.phoneId, { pending, refusal: write.refusal, error }]],
    ),
  )

  const list = query.data
  const listed = list !== undefined && list !== null && list.supported && list.phones.length > 0
  return {
    state: !doorbell ? 'hidden' : query.isError ? 'failed' : listed ? 'listed' : 'hidden',
    phones: list?.phones ?? [],
    writes,
    choose: mutate,
  }
}
