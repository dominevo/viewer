/**
 * use-consumables — a device's consumables with what the hero model does not carry (the verdict in words, the time left,
 * whether an item can be marked as replaced), and that one command. The hub takes the command from an administrator only.
 */
import { useMutation, useQueryClient, type UseMutationResult, type UseQueryResult } from '@tanstack/react-query'

import { useConnection } from '../connection/ConnectionProvider.js'
import { capMutateOrThrow, isRecord } from '../data/cap-query.js'
import { useCapStatusParsed } from '../data/use-cap-status.js'

const STATUSES = ['ok', 'low', 'empty', 'full', 'replace'] as const
export type ConsumableStatus = (typeof STATUSES)[number]

export interface ConsumableDetail {
  readonly key: string
  readonly status: ConsumableStatus | null
  readonly resettable: boolean
  readonly lastResetAt: number | null
  /** `value` null = not known. Seconds, a plain count or metres. */
  readonly remaining: { readonly value: number | null; readonly kind: 'duration' | 'count' | 'distance' } | null
}

function remainingOf(raw: unknown): ConsumableDetail['remaining'] {
  if (!isRecord(raw)) return null
  const { kind, value } = raw
  if (kind !== 'duration' && kind !== 'count' && kind !== 'distance') return null
  return { kind, value: typeof value === 'number' && Number.isFinite(value) ? value : null }
}

export function parseConsumables(raw: unknown): readonly ConsumableDetail[] | null {
  if (!isRecord(raw) || !Array.isArray(raw.items)) return null
  return raw.items.flatMap((item: unknown): readonly ConsumableDetail[] => {
    if (!isRecord(item) || typeof item.key !== 'string') return []
    return [
      {
        key: item.key,
        status: STATUSES.find((s) => s === item.status) ?? null,
        resettable: item.resettable === true,
        lastResetAt: typeof item.lastResetAt === 'number' ? item.lastResetAt : null,
        remaining: remainingOf(item.remaining),
      },
    ]
  })
}

export function useConsumableDetails(deviceId: number): UseQueryResult<readonly ConsumableDetail[] | null> {
  return useCapStatusParsed('consumables', deviceId, parseConsumables, true)
}

export function useConsumableReset(deviceId: number): UseMutationResult<unknown, Error, string> {
  const { controller } = useConnection()
  const queryClient = useQueryClient()
  return useMutation<unknown, Error, string>({
    mutationFn: async (key) => {
      const system = controller.getSystem()
      if (!system) throw new Error('not connected')
      return capMutateOrThrow(system.trpcClient as unknown as Record<string, unknown>, 'consumables', 'reset', { deviceId, key })
    },
    onSettled: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['v2', 'cap-status', 'consumables', deviceId] }),
        queryClient.invalidateQueries({ queryKey: ['v2', 'hero', 'model', String(deviceId)] }),
      ])
    },
  })
}
