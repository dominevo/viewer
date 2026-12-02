/**
 * useWatchMenu — the state of the watched menu: `open` shows the sheet for one
 * level and, on a pick, runs the mark and re-asks every shelf and series page.
 */
import React, { useCallback, useMemo, useState } from 'react'
import { hapticTap } from '../lib/haptics.js'
import { MediaWatchSheet, type MediaWatchTarget } from './components/MediaWatchSheet.js'
import type { WatchAction } from './media-watched.js'
import { useMediaProgressWriter, useRefreshMedia } from './use-media.js'

export interface WatchMenuRequest {
  readonly title: string
  readonly actions: readonly WatchAction[]
  /** Runs the mark; the shelves are refreshed after it settles. */
  readonly run: (watched: boolean) => Promise<unknown>
}

export interface WatchMenu {
  readonly open: (request: WatchMenuRequest) => void
  readonly sheet: React.JSX.Element
  /** Marks one item (an episode, a movie or a whole series) through the hub. */
  readonly markItem: (itemId: string, watched: boolean) => Promise<unknown>
}

export function useWatchMenu(): WatchMenu {
  const writer = useMediaProgressWriter()
  const refresh = useRefreshMedia()
  const [target, setTarget] = useState<MediaWatchTarget | null>(null)
  const markItem = writer.markWatched
  const open = useCallback(
    (request: WatchMenuRequest): void => {
      if (request.actions.length === 0) return
      hapticTap()
      setTarget({
        title: request.title,
        actions: request.actions,
        onPick: (action) => {
          void request.run(action === 'watched').finally(refresh)
        },
      })
    },
    [refresh],
  )
  const sheet = useMemo(() => <MediaWatchSheet target={target} onClose={() => setTarget(null)} />, [target])
  return { open, sheet, markItem }
}
