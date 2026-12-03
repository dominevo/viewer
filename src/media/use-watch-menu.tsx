/**
 * useWatchMenu — the state of the watched menu: `open` shows the sheet for one
 * level and, on a pick, runs the mark and re-asks every shelf and series page.
 */
import React, { useCallback, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNotice } from '../components/ui/confirm.js'
import { hapticTap } from '../lib/haptics.js'
import { MediaWatchSheet, type MediaWatchTarget } from './components/MediaWatchSheet.js'
import { markFailureNotice, type MarkOutcome, type WatchAction } from './media-watched.js'
import { useMediaProgressWriter, useRefreshMedia, useSeriesWatchActions } from './use-media.js'

const BOTH: readonly WatchAction[] = ['watched', 'unwatched']

export interface WatchMenuRequest {
  readonly title: string
  /** The marks on offer, or how to find them when they are not at hand (opened once the answer is in; unknown keeps both). */
  readonly actions: readonly WatchAction[] | (() => Promise<readonly WatchAction[]>)
  /** Runs the mark and says what it did; a failure is shown, and the shelves are refreshed after it settles. */
  readonly run: (watched: boolean) => Promise<MarkOutcome>
}

export interface WatchMenu {
  readonly open: (request: WatchMenuRequest) => void
  /** Runs one mark straight away (a pill button), with the same failure notice and refresh as the menu. */
  readonly apply: (run: WatchMenuRequest['run'], watched: boolean) => void
  readonly sheet: React.JSX.Element
  /** Marks one item (an episode, a movie or a whole series) through the hub. */
  readonly markItem: (itemId: string, watched: boolean) => Promise<unknown>
  /** The marks a series offers, from its seasons' counts (fetched, cached). */
  readonly seriesActions: (seriesId: string) => () => Promise<readonly WatchAction[]>
}

export function useWatchMenu(): WatchMenu {
  const writer = useMediaProgressWriter()
  const refresh = useRefreshMedia()
  const notice = useNotice()
  const { t } = useTranslation()
  const [target, setTarget] = useState<MediaWatchTarget | null>(null)
  const markItem = writer.markWatched
  const seriesActions = useSeriesWatchActions()
  const apply = useCallback(
    (run: WatchMenuRequest['run'], watched: boolean): void => {
      void run(watched)
        .catch((): MarkOutcome => ({ failed: 1, total: 1 }))
        .then((outcome) => {
          const failure = markFailureNotice(outcome)
          if (failure !== null) notice({ title: t(failure.key, failure.values) })
        })
        .finally(refresh)
    },
    [refresh, notice, t],
  )
  const open = useCallback(
    (request: WatchMenuRequest): void => {
      hapticTap()
      const show = (actions: readonly WatchAction[]): void => {
        if (actions.length === 0) return
        setTarget({
          title: request.title,
          actions,
          onPick: (action) => apply(request.run, action === 'watched'),
        })
      }
      if (typeof request.actions !== 'function') show(request.actions)
      else void request.actions().then(show, () => show(BOTH))
    },
    [apply],
  )
  const sheet = useMemo(() => <MediaWatchSheet target={target} onClose={() => setTarget(null)} />, [target])
  return { open, apply, sheet, markItem, seriesActions }
}
