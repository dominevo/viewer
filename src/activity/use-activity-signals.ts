/**
 * use-activity-signals — what the Activity centre has to say, as the few facts every
 * carrier of it draws: the merged progress (device and hub work together), how many
 * run, how many finished and were not opened yet, whether anything is listed, and
 * whether a new activity just started. The Activity button, the avatar and the
 * inner header's menu button all read this one hook, so they never disagree.
 */
import { useEffect, useMemo } from 'react'
import { useTranslation } from 'react-i18next'

import { useActivityStore } from './activity-instance.js'
import { hasUndismissedItems, unseenFinishedCount, type OverallProgress } from './activity-model.js'
import { useActivityStartPulse } from './activity-start-pulse.js'
import { hubUnseenFinished, mergedProgress, rebaseAck, runningCount } from './hub-jobs-model.js'
import { useHubActivity } from './use-hub-activity.js'

export interface ActivitySignals {
  readonly progress: OverallProgress
  readonly running: number
  readonly unseen: number
  /** Something is queued, running or finished and not cleared. */
  readonly present: boolean
  /** A new running activity appeared a moment ago. */
  readonly pulsing: boolean
  /** The accessible name of an entry point carrying these signals. */
  readonly label: string
}

/** `open`: the list is on screen, so the hub's full list is wanted (see `useHubActivity`). */
export function useActivitySignals(open: boolean): ActivitySignals {
  const { t } = useTranslation()
  const items = useActivityStore((s) => s.items)
  const { hub, summary } = useHubActivity(open)
  const progress = useMemo(() => mergedProgress(items, hub, summary), [items, hub, summary])
  const running = useMemo(() => runningCount(items, hub, summary), [items, hub, summary])
  // An unmeasured hub count (`null`) adds nothing; it is never a crash or a zero claim.
  const hubAck = useActivityStore((s) => s.hubAck)
  const ackHub = useActivityStore((s) => s.ackHub)
  // Jobs dismissed elsewhere lower the hub's total: the acknowledged count follows it down.
  useEffect(() => {
    const rebased = rebaseAck(summary, hubAck)
    if (rebased !== hubAck) ackHub(rebased)
  }, [summary, hubAck, ackHub])
  const hubUnseen = hubUnseenFinished(summary, hubAck, hub)
  const unseen = unseenFinishedCount(items) + hubUnseen
  const present = useMemo(
    () => hasUndismissedItems(items) || running > 0 || hubUnseen > 0,
    [items, running, hubUnseen],
  )
  const pulsing = useActivityStartPulse(items)
  const label =
    running > 0
      ? t('v2.activity.openRunning', { count: running })
      : unseen > 0
        ? t('v2.activity.openReady', { count: unseen })
        : t('v2.activity.open')
  return { progress, running, unseen, present, pulsing, label }
}
