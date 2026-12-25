/**
 * use-ptz-autotrack — the camera's Autotrack switch over the hub's `ptz-autotrack` cap
 * (planning#1370). Model and rollback: `ptz-autotrack.ts`.
 *
 * `value` is `null` until the camera ANSWERED `getStatus`; before that a failure, a hub without
 * the cap or a camera without a provider all stay `null`, so the panel draws no switch rather
 * than an "off" nobody read. A later read that fails keeps the last answer.
 */
import { useCallback } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'

import { isMissingProcedureError } from '../auth/missing-procedure.js'
import { useConnection } from '../connection/ConnectionProvider.js'
import { capMutateOrThrow, capQuery } from './cap-query.js'
import { RECONCILE_MS } from './reconcile.js'
import {
  autotrackSwitchValue,
  parseAutotrackStatus,
  ptzAutotrackKey,
  setAutotrackOptimistic,
  type AutotrackStatus,
} from './ptz-autotrack.js'

export interface PtzAutotrackController {
  /** `null` = draw nothing. */
  readonly value: boolean | null
  /** Resolves once the camera acknowledged; rejects (value rolled back) otherwise. */
  readonly setEnabled: (enabled: boolean) => Promise<void>
}

export function usePtzAutotrack(deviceId: number, enabled: boolean): PtzAutotrackController {
  const { controller, state } = useConnection()
  const queryClient = useQueryClient()
  const key = ptzAutotrackKey(deviceId)

  const query = useQuery<AutotrackStatus | null>({
    queryKey: key,
    enabled: enabled && state === 'connected',
    staleTime: RECONCILE_MS,
    queryFn: async () => {
      const system = controller.getSystem()
      if (!system) return null
      const raw: unknown = await capQuery(
        system.trpcClient as unknown as Record<string, unknown>,
        'ptzAutotrack',
        'getStatus',
        { deviceId },
        // A failed read stays an error: it keeps the last answer and is asked again when the connection is back.
        { rethrow: true },
      ).catch((error: unknown) => {
        // A hub without the procedure is an answer: kept as `null`. A camera without a provider is refused with a code a
        // hub that is still starting uses too, so that one stays a failure and is asked again.
        if (isMissingProcedureError(error)) return null
        throw error
      })
      return parseAutotrackStatus(raw)
    },
  })

  const setEnabled = useCallback(
    (next: boolean): Promise<void> =>
      setAutotrackOptimistic({
        queryClient,
        key: ptzAutotrackKey(deviceId),
        enabled: next,
        write: (value) => {
          const system = controller.getSystem()
          if (!system) return Promise.reject(new Error('not connected'))
          return capMutateOrThrow(system.trpcClient as unknown as Record<string, unknown>, 'ptzAutotrack', 'setEnabled', {
            deviceId,
            enabled: value,
          })
        },
      }),
    [queryClient, controller, deviceId],
  )

  return { value: autotrackSwitchValue(query.data), setEnabled }
}
