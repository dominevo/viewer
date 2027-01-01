/**
 * use-doorbell-ring — the signed-in person's phones against one camera's doorbell (`doorbellCall.getMine` / `setMine`).
 *
 * Asked only of a camera that has a doorbell. `null` data = a hub older than the methods, an error = not known: never
 * "no phones", and rows already read stay. A camera whose bindings are not known is asked too (`supported: false` answers
 * for a non-doorbell), but only a known doorbell draws the failed line. A write's answer is the new truth, and a read still on its way is dropped so it cannot put the old one
 * back. Writes of one doorbell run one after another, so their answers arrive in the order they were made.
 *
 * A write that did not go through is said until the person opens that phone again, or until a read answers after the
 * panel was reopened.
 */
import { useMutation, useMutationState, useQuery, useQueryClient, type Mutation, type QueryClient } from '@tanstack/react-query'
import { useEffect, useState } from 'react'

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
  /** The phone's name, to say which one when it has left the list. */
  readonly label: string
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

/** A change that did not go through, of a phone the list no longer holds. */
export interface RingLostWrite extends RingWrite {
  readonly phoneId: number
  readonly label: string
}

export interface DoorbellRing {
  /** `hidden` = nothing to draw: not a doorbell, an older hub, no phone, or not answered yet. */
  readonly state: 'hidden' | 'failed' | 'listed'
  readonly phones: RingList['phones']
  /** The rows are from before a read that failed. */
  readonly stale: boolean
  readonly writes: ReadonlyMap<number, RingWrite>
  readonly lost: readonly RingLostWrite[]
  /** The person is back on this phone: what was said about its last change is over. */
  readonly dismiss: (phoneId: number) => void
  readonly choose: (change: RingChange) => void
}

export async function keepRingAnswer(client: QueryClient, queryKey: readonly unknown[], list: RingList): Promise<void> {
  await client.cancelQueries({ queryKey })
  client.setQueryData(queryKey, list)
}

export function doorbellRingKey(serverUrl: string | null, sessionToken: string | null, deviceId: number) {
  return ['v2', 'doorbell-ring', serverUrl, sessionDiscriminator(sessionToken), deviceId] as const
}

const isSettled = (mutation: Mutation): boolean => mutation.state.status !== 'pending'

export function useDoorbellRing(deviceId: number): DoorbellRing {
  const { controller, state: connection } = useConnection()
  const { server, sessionToken } = useServer()
  const queryClient = useQueryClient()
  const caps = useDeviceCapNames(deviceId, true)
  const bound = caps.isPlaceholderData ? undefined : caps.data
  const doorbell = bound?.includes('doorbell') ?? false
  // The shared read answers a failure with an empty list, so empty is "not known" and the hub is asked itself.
  const ask = doorbell || caps.isError || bound?.length === 0
  const queryKey = doorbellRingKey(server?.serverUrl ?? null, sessionToken, deviceId)
  const mutationKey = [...queryKey, 'set'] as const

  const trpc = (): Record<string, unknown> => {
    const system = controller.getSystem()
    if (!system) throw new Error('not connected')
    // The cap helpers walk the tRPC proxy by path (see cap-query.ts).
    return system.trpcClient as unknown as Record<string, unknown>
  }

  const query = useQuery<RingList | null>({
    queryKey,
    enabled: ask && connection === 'connected',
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
    // A refusal means the list on screen may be out of date.
    onSuccess: (answer) =>
      answer.refused ? queryClient.invalidateQueries({ queryKey }) : keepRingAnswer(queryClient, queryKey, answer.list),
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
  const writes = new Map<number, RingWrite & { readonly label: string }>(
    made.flatMap(({ write, pending, error }) =>
      write === null ? [] : [[write.phoneId, { label: write.label, pending, refusal: write.refusal, error }]],
    ),
  )

  // What had already settled when the panel opened goes once a read answers here.
  const mutations = queryClient.getMutationCache()
  const [settledBefore] = useState(() => mutations.findAll({ mutationKey }).filter(isSettled))
  const answeredHere = query.isFetchedAfterMount && !query.isError
  useEffect(() => {
    if (answeredHere) for (const mutation of settledBefore) mutations.remove(mutation)
  }, [answeredHere, mutations, settledBefore])

  const dismiss = (phoneId: number): void => {
    for (const mutation of mutations.findAll({ mutationKey }).filter(isSettled)) {
      if (ringWriteOf(mutation.state.variables, mutation.state.data)?.phoneId === phoneId) mutations.remove(mutation)
    }
  }

  const list = query.data
  const phones = list?.phones ?? []
  const listed = list !== undefined && list !== null && list.supported && list.phones.length > 0
  const answered = list !== undefined || query.isError
  const lost = [...writes].flatMap(([phoneId, write]) =>
    !answered || write.pending || (write.refusal === null && write.error === null) || (listed && phones.some((phone) => phone.deviceId === phoneId))
      ? []
      : [{ phoneId, ...write }],
  )
  return {
    state: !ask ? 'hidden' : listed ? 'listed' : query.isError && doorbell ? 'failed' : 'hidden',
    stale: listed && query.isError,
    phones,
    writes,
    lost,
    dismiss,
    choose: mutate,
  }
}
