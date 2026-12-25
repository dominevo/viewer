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
import { rereadWhenUnknown } from './reread-when-unknown.js'
import { trackByIdQueryKey } from './use-track-by-id.js'
import type { DiscardedRead } from './use-discarded-tracks.js'

interface Answer {
  readonly key: string
  readonly label: DiscardLabelValue | null
}

interface Failure {
  readonly key: string
  readonly error: Error
}

const DISCARDED_TRACKS_KEY = ['v2', 'analytics', 'discarded-tracks'] as const
const DISCARDED_FEED_KEY = ['v2', 'events-discarded'] as const

export interface LabelDiscardedResult {
  /** What the hub last said for THIS track, else the label the row carried. */
  readonly label: DiscardLabelValue | undefined
  readonly pending: boolean
  /** What the last write failed with; `null` when it did not. */
  readonly error: Error | null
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
  qc.setQueriesData<DiscardedRead>({ queryKey: DISCARDED_TRACKS_KEY }, (old) =>
    old === undefined || old.kind !== 'rows'
      ? old
      : { kind: 'rows', events: old.events.map((e) => relabel(e, deviceId, trackId, label)) })
  qc.setQueriesData<{ pages: { rows: readonly Labelled[] }[]; pageParams: unknown[] }>(
    { queryKey: DISCARDED_FEED_KEY },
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
  const [failure, setFailure] = useState<Failure | null>(null)

  const current = answer !== null && answer.key === key ? (answer.label ?? undefined) : initial

  const toggle = useCallback((value: DiscardLabelValue): void => {
    const system = controller.getSystem()
    if (!system || pending) return
    const next = current === value ? null : value
    setPending(true)
    setFailure(null)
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
        const error = e instanceof Error ? e : new Error(String(e))
        setFailure({ key, error })
        // It may have been saved: the rows this app holds are read again.
        rereadWhenUnknown(queryClient, trackByIdQueryKey(deviceId, trackId), DISCARDED_TRACKS_KEY, DISCARDED_FEED_KEY)(error)
      })
      .finally(() => setPending(false))
  }, [controller, queryClient, pending, current, deviceId, trackId, key])

  return { label: current, pending, error: failure !== null && failure.key === key ? failure.error : null, toggle }
}
