/**
 * ptz-autotrack — the PURE half of the PTZ panel's Autotrack switch (planning#1370).
 *
 * The hub's `ptz-autotrack` cap answers `getStatus`; the viewer never calls it
 * for a camera that has no such provider, and a failed or unanswered read is
 * NOT "off": it is nothing to show (D315). The write is optimistic with a real
 * rollback, written against a `QueryClient` and an injected `write` so a spec
 * can drive it without React.
 */
import { isCommandOutcomeUnknownError } from '@dominevo/sdk'
import type { QueryClient } from '@tanstack/react-query'

import { isRecord } from './cap-query.js'

/**
 * The part of `ptz-autotrack.getStatus` the panel reads. Parsed, not cast: the cap declares
 * `getStatus` AND a `status` block, so the generated output type collapses to `never`
 * (`cap-types.ts` intersects the two), and the viewer talks to hubs of other versions anyway.
 */
export interface AutotrackStatus {
  readonly enabled: boolean
}

/** Narrow the wire answer; anything that is not a status with a boolean `enabled` is no answer. */
export function parseAutotrackStatus(raw: unknown): AutotrackStatus | null {
  if (!isRecord(raw) || typeof raw.enabled !== 'boolean') return null
  return { enabled: raw.enabled }
}

/** Query key of one camera's autotrack status. */
export function ptzAutotrackKey(deviceId: number): readonly unknown[] {
  return ['v2', 'ptz', 'autotrack', deviceId]
}

/**
 * What the switch row draws: `null` = draw nothing (the camera did not answer,
 * or has no autotrack), otherwise the value the switch reads.
 */
export function autotrackSwitchValue(status: AutotrackStatus | null | undefined): boolean | null {
  return status === null || status === undefined ? null : status.enabled
}

/**
 * Flip the cached status at once, call `write`, and on failure put the previous
 * status back and rethrow so the caller can tell the operator.
 */
export async function setAutotrackOptimistic(input: {
  readonly queryClient: QueryClient
  readonly key: readonly unknown[]
  readonly enabled: boolean
  readonly write: (enabled: boolean) => Promise<unknown>
}): Promise<void> {
  const { queryClient, key, enabled, write } = input
  await queryClient.cancelQueries({ queryKey: key })
  const previous = queryClient.getQueryData<AutotrackStatus | null>(key)
  if (previous !== undefined && previous !== null) {
    const next: AutotrackStatus = { ...previous, enabled }
    queryClient.setQueryData<AutotrackStatus | null>(key, next)
  }
  try {
    await write(enabled)
  } catch (error) {
    if (previous !== undefined) queryClient.setQueryData<AutotrackStatus | null>(key, previous)
    // The answer was lost, so the write may have run: read again. Not awaited, the caller has an error to show.
    if (isCommandOutcomeUnknownError(error)) void queryClient.invalidateQueries({ queryKey: key })
    throw error
  }
  await queryClient.invalidateQueries({ queryKey: key })
}
