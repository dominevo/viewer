/**
 * useLabelDiscarded — the operator's answer to "was it right to discard it?".
 *
 * The state shown is the HUB's answer to the write, never the tapped value:
 * a refused or failed write leaves the previous label on screen and surfaces
 * the failure. Pressing the active label sends `null`, which clears it.
 */
import { useCallback, useState } from 'react'
import { useConnection } from '../connection/ConnectionProvider.js'
import { capMutateOrThrow } from './cap-query.js'
import { log } from '../lib/logger.js'
import { parseDiscard, type DiscardLabelValue } from '../../shared/events/events-discard.js'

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

export function useLabelDiscarded(
  deviceId: number,
  trackId: string,
  initial: DiscardLabelValue | undefined,
): LabelDiscardedResult {
  const { controller } = useConnection()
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
      })
      .catch((e: unknown) => {
        log.warn('discarded-tracks', `label write failed: ${e instanceof Error ? e.message : String(e)}`, { deviceId })
        setFailedKey(key)
      })
      .finally(() => setPending(false))
  }, [controller, pending, current, deviceId, trackId, key])

  return { label: current, pending, failed: failedKey === key, toggle }
}
