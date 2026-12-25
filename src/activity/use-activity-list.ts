/**
 * use-activity-list — the Activity list and everything a row can do, shared by the
 * popover (rail) and the shell sheet's Activity section (phone): the merged device
 * and hub items, the clear / remove / cancel / download / share / open-result
 * actions, and "seen" — while the list is on screen, everything in it is marked
 * seen (the "ready" dot clears) and keeps being marked as it changes, so an export
 * that finishes under the operator's eyes leaves no dot behind it.
 */
import { useCallback, useEffect, useMemo } from 'react'
import { Linking, Platform } from 'react-native'
import { useTranslation } from 'react-i18next'

import { useNotice } from '../components/ui/confirm.js'
import { useHubJobActions } from '../data/use-hub-jobs.js'
import { commandErrorText, commandErrorTitle } from '../lib/command-error-text.js'
import { log } from '../lib/logger.js'
import { useActivityStore } from './activity-instance.js'
import { hasFinishedJobs } from './activity-jobs.js'
import {
  acknowledgeOnOpen,
  clearFinishedAll,
  cancelRefusalKey,
  hubJobClear,
  isFinishedHubJob,
  mergeActivity,
  type DisplayItem,
  type HubJobItem,
} from './hub-jobs-model.js'
import { presentAfterDismiss, waitMs } from './present-after-dismiss.js'
import { useActivityCollect } from './use-activity-collect.js'
import { useHubActivity } from './use-hub-activity.js'

export interface ActivityListState {
  readonly listed: readonly DisplayItem[]
  /** The hub was asked for its list and the call failed. */
  readonly listFailed: boolean
  readonly canClearFinished: boolean
  readonly nowMs: number
  readonly clearFinished: () => void
  readonly clearItem: (id: string) => void
  readonly onDownload: (item: DisplayItem) => Promise<void>
  readonly onShare: (item: DisplayItem) => Promise<void>
  readonly onOpenResult: (job: HubJobItem) => Promise<void>
}

/**
 * `visible`: the list is on screen (marks seen, asks the hub for its full list).
 * `dismissSurface`: closes the popover or sheet the list is drawn in; a download or
 * share runs after it has closed.
 */
export function useActivityList(visible: boolean, dismissSurface: () => void): ActivityListState {
  const { t } = useTranslation()
  const notice = useNotice()
  const items = useActivityStore((s) => s.items)
  const remove = useActivityStore((s) => s.remove)
  const dismiss = useActivityStore((s) => s.dismiss)
  const dismissFinished = useActivityStore((s) => s.dismissFinished)
  const markSeen = useActivityStore((s) => s.markSeen)
  const ackHub = useActivityStore((s) => s.ackHub)
  const forgetHubJobs = useActivityStore((s) => s.forgetHubJobs)
  const collect = useActivityCollect()
  const { hub, listFailed } = useHubActivity(visible)
  const hubActions = useHubJobActions()

  // Seen while open: on open, and again whenever the list changes under it.
  useEffect(() => {
    if (visible) markSeen()
  }, [visible, items, markSeen])

  // The hub has no "seen" call: what was shown is remembered on this device, at
  // the moment the device list clears its own badge — and again as it updates.
  useEffect(() => {
    acknowledgeOnOpen(visible, hub, ackHub)
  }, [visible, hub, ackHub])

  const listed = useMemo(() => mergeActivity(items, hub), [items, hub])
  const finishedHub = useMemo(() => (hub ?? []).filter(isFinishedHubJob), [hub])
  const canClearFinished = useMemo(
    () => hasFinishedJobs(items) || finishedHub.length > 0,
    [items, finishedHub],
  )
  // A hub job is cancelled (the producer may refuse, and the refusal is named)
  // or, once finished, hidden from this user's list.
  const clearHubJob = useCallback(
    async (job: HubJobItem): Promise<void> => {
      const action = hubJobClear(job)
      if (action === 'dismiss') {
        // The device's twin of an export goes with it, or its row would come back.
        forgetHubJobs([job])
        await hubActions.dismiss(job.jobId)
        return
      }
      if (action === 'cancel') {
        try {
          const answer = await hubActions.cancel(job.jobId)
          if (!answer.accepted) {
            notice({ title: t('v2.activity.cancelRefused.title'), message: t(cancelRefusalKey(answer.reason)) })
          }
        } catch (error: unknown) {
          log.warn('activity', 'job cancel failed', { jobId: job.jobId, error: error instanceof Error ? error.message : String(error) })
          notice({
            title: commandErrorTitle(t, error, t('v2.activity.cancelRefused.title')),
            message: commandErrorText(t, error, t(cancelRefusalKey(null))),
          })
        }
      }
    },
    [hubActions, forgetHubJobs, notice, t],
  )
  // "Clear finished": the device's finished jobs and the hub's.
  const clearFinished = useCallback((): void => {
    void clearFinishedAll(hub, {
      dismissLocal: dismissFinished,
      forgetHubJobs,
      dismissHub: hubActions.dismiss,
      ackHub,
    })
  }, [hub, dismissFinished, forgetHubJobs, hubActions, ackHub])
  const onOpenResult = useCallback(
    async (job: HubJobItem): Promise<void> => {
      const url = await hubActions.resultUrl(job.jobId)
      if (url === null) {
        notice({ title: t('v2.activity.openResult'), message: t('v2.activity.noResult') })
        return
      }
      await Linking.openURL(url)
    },
    [hubActions, notice, t],
  )

  // A job is cleared (finished: hidden, queued: cancelled); a file is removed.
  const clearItem = useCallback(
    (id: string): void => {
      const hubJob = listed.find((entry): entry is HubJobItem => entry.kind === 'hub-job' && entry.id === id)
      if (hubJob !== undefined) {
        void clearHubJob(hubJob)
        return
      }
      if (items.some((item) => item.id === id && (item.kind === 'job' || item.kind === 'app-update'))) dismiss(id)
      else remove(id)
    },
    [items, listed, dismiss, remove, clearHubJob],
  )

  // One timestamp per render of the list: "today" must not flip row by row.
  const nowMs = useMemo(() => Date.now(), [items, visible]) // eslint-disable-line react-hooks/exhaustive-deps

  const failed = useCallback(
    (): void => notice({ title: t('v2.activity.title'), message: t('v2.activity.collectFailed') }),
    [notice, t],
  )
  // A file handed to the OS share sheet is handed over from the ROOT, after the
  // surface this list lives in has finished closing (`present-after-dismiss.ts`).
  const present = useCallback(
    (run: () => Promise<boolean>): Promise<boolean> =>
      presentAfterDismiss(run, { dismiss: dismissSurface, native: Platform.OS !== 'web', wait: waitMs }),
    [dismissSurface],
  )
  const onDownload = useCallback(
    async (item: DisplayItem): Promise<void> => {
      if (!(await present(() => collect.download(item)))) failed()
    },
    [collect, failed, present],
  )
  const onShare = useCallback(
    async (item: DisplayItem): Promise<void> => {
      if (!(await present(() => collect.share(item)))) failed()
    },
    [collect, failed, present],
  )

  return { listed, listFailed, canClearFinished, nowMs, clearFinished, clearItem, onDownload, onShare, onOpenResult }
}
