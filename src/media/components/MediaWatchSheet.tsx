/**
 * MediaWatchSheet — the watched menu of a series, season, movie or episode: the
 * one or two marks the level offers (`watchActions`), then the My list entry. Opened by a long press, so it has no button.
 */
import React from 'react'
import { useTranslation } from 'react-i18next'
import { RowsMenu, type RowsMenuItem } from '../../components/ui/RowsMenu.js'
import { Check, EyeOff, Minus, Plus } from '../../lib/icons.js'
import type { WatchAction } from '../media-watched.js'
import type { WatchlistMenuEntry } from '../media-watchlist.js'

export interface MediaWatchTarget {
  readonly title: string
  readonly actions: readonly WatchAction[]
  readonly onPick: (action: WatchAction) => void
  /** The My list entry (series and movies only), after the watched marks. */
  readonly watchlist?: { readonly entry: WatchlistMenuEntry; readonly onPick: () => void }
}

export interface MediaWatchSheetProps {
  /** `null` closes the sheet. */
  readonly target: MediaWatchTarget | null
  readonly onClose: () => void
}

export function MediaWatchSheet({ target, onClose }: MediaWatchSheetProps): React.JSX.Element {
  const { t } = useTranslation()
  const marks = (target?.actions ?? []).map((action): RowsMenuItem => ({
    id: action,
    testID: `media-watch-${action}`,
    icon: action === 'watched' ? Check : EyeOff,
    label: t(action === 'watched' ? 'media.watch.markWatched' : 'media.watch.markUnwatched'),
    onPress: () => target?.onPick(action),
  }))
  const list = target?.watchlist
  const rows: readonly RowsMenuItem[] =
    list === undefined
      ? marks
      : [
          ...marks,
          {
            id: 'watchlist',
            testID: `media-watchlist-${list.entry}`,
            icon: list.entry === 'add' ? Plus : Minus,
            label: t(list.entry === 'add' ? 'media.watchlist.menuAdd' : 'media.watchlist.menuRemove'),
            onPress: list.onPick,
          },
        ]
  return <RowsMenu visible={target !== null} onClose={onClose} label={target?.title ?? ''} rows={rows} anchor={null} testID="media-watch" />
}
