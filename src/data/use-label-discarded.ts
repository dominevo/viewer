/**
 * useLabelDiscarded — the operator's answer to "was it right to discard it?".
 *
 * The state shown is the HUB's answer to the write, never the tapped value:
 * a refused or failed write leaves the previous label on screen and surfaces
 * the failure. Pressing the active label sends `null`, which clears it.
 */
import { useCallback, useState } from 'react'
import { useQueryClient, type QueryClient } from '@tanstack/react-query'
import { useConnection } from '../connection/ConnectionProvider.js'
import { capMutateOrThrow } from './cap-query.js'
import { log } from '../lib/logger.js'
import { parseDiscard, type DiscardLabelValue, type DiscardView } from '../../shared/events/events-discard.js'
import { trackByIdQueryKey } from './use-track-by-id.js'
import type { DiscardedRead } from './use-discarded-tracks.js'

interface Answer {
  readonly key: string
  readonly label: DiscardLabelValue | null
}

export interface LabelDiscardedResult {
  /** What the hub last said for THIS track, else the label the row carried. */
  readonly label: DiscardLabelValue | undefined
  readonly pending: boolean
  readonly failed: boolean
  readonly toggle: (value: DiscardLabelValue) => void
}

interface Labelled {
  readonly deviceId: number
  readonly trackId?: string
  readonly id?: string
  readonly discard?: DiscardView
}

/** The row with the hub's label written onto its discard record; any other row is returned untouched. */
function relabel<T extends Labelled>(row: T, deviceId: number, trackId: string, label: DiscardLabelValue | undefined): T {
  if (row.deviceId !== deviceId || row.discard === undefined) return row
  if ((row.trackId ?? row.id) !== trackId) return row
  const { label: _old, ...rest } = row.discard
  return { ...row, discard: { ...rest, ...(label !== undefined ? { label } : {}) } }
}

/**
 * Publish the hub's answer into every cached copy of the row, so a reopened
 * detail, the timeline and the Library all read the label that was saved.
 * `setQueryData` and not a refetch: the Library feed is a walk of many pages.
 */
export function publishDiscardLabel(
  qc: QueryClient,
  deviceId: number,
  trackId: string,
  label: DiscardLabelValue | undefined,
): void {
  qc.setQueryData<Labelled | null>(trackByIdQueryKey(deviceId, trackId), (old) =>
    old === undefined || old === null ? old : relabel(old, deviceId, trackId, label))
  qc.setQueriesData<DiscardedRead>({ queryKey: ['v2', 'analytics', 'discarded-tracks'] }, (old) =>
    old === undefined || old.kind !== 'rows'
      ? old
      : { kind: 'rows', events: old.events.map((e) => relabel(e, deviceId, trackId, label)) })
  qc.setQueriesData<{ pages: { rows: readonly Labelled[] }[]; pageParams: unknown[] }>(
    { queryKey: ['v2', 'events-discarded'] },
    (old) => old === undefined
      ? old
      : { ...old, pages: old.pages.map((p) => ({ ...p, rows: p.rows.map((r) => relabel(r, deviceId, trackId, label)) })) },
  )
}

export function useLabelDiscarded(
  deviceId: number,
  trackId: string,
  initial: DiscardLabelValue | undefined,
): LabelDiscardedResult {
  const { controller } = useConnection()
  const queryClient = useQueryClient()
  const key = `${deviceId}:${trackId}`
  const [answer, setAnswer] = useState<Answer | null>(null)
  const [pending, setPending] = useState(false)
  const [failedKey, setFailedKey] = useState<string | null>(null)

  const current = answer !== null && answer.key === key ? (answer.label ?? undefined) : initial

  const toggle = useCallback((value: DiscardLabelValue): void => {
    const system = controller.getSystem()
    if (!system || pending) return
    const next = current === value ? null : value
    setPending(true)
    setFailedKey(null)
    void capMutateOrThrow(
      system.trpcClient as Record<string, unknown>,
      'pipelineAnalytics',
      'labelDiscardedTrack',
      { deviceId, trackId, label: next },
    )
      .then((record) => {
        const saved = parseDiscard(record)
        if (saved === undefined) throw new Error('the hub returned no discarded detection')
        setAnswer({ key, label: saved.label ?? null })
        publishDiscardLabel(queryClient, deviceId, trackId, saved.label)
      })
      .catch((e: unknown) => {
        log.warn('discarded-tracks', `label write failed: ${e instanceof Error ? e.message : String(e)}`, { deviceId })
        setFailedKey(key)
      })
      .finally(() => setPending(false))
  }, [controller, queryClient, pending, current, deviceId, trackId, key])

  return { label: current, pending, failed: failedKey === key, toggle }
}
