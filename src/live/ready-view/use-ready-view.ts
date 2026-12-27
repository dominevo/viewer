/**
 * use-ready-view — the player's half of the ready live view (planning#1368): borrow the page, or say to open an own one.
 *
 * The answer is there at the first render, so a player that opens its own page does so exactly as if this did not
 * exist. Once it has its own page it keeps it until it unmounts. It can lose the borrowed one at any time, and then the
 * opening goes on with a page of its own.
 */
import { useLayoutEffect, useRef, useState, type RefObject } from 'react'

import { log } from '../../lib/logger.js'
import {
  READY_VIEW_SCOPE,
  readyView,
  type ReadyViewLease,
  type ReadyViewLoss,
  type ReadyViewSurface,
  type ReadyViewTake,
} from './ready-view.js'

/** What the camera page gives its player; without it the player always has its own page. */
export interface ReadyViewPort {
  /** The page has come to rest on screen, knows where the picture is, and is not leaving. Until then the picture stays behind the cover. */
  readonly settled: boolean
  /** The player draws in the ready live view (`lease`), or no longer does (`null`). */
  readonly onBorrowed: (lease: ReadyViewLease | null) => void
  /** Whether the ready live view has been put behind the picture box. */
  readonly placed: boolean
}

/** What the player needs of either page. */
export interface PlayerSurface extends ReadyViewSurface {
  readonly reload: () => void
}

export interface ReadyViewInput {
  readonly port: ReadyViewPort | undefined
  readonly deviceId: number
  /** What the page is to open on; `null` when nothing can be opened. */
  readonly takeNow: () => ReadyViewTake | null
  readonly surface: RefObject<PlayerSurface | null>
  readonly onAnswered: () => void
  readonly onMessage: (raw: string) => void
  readonly onLost: (why: ReadyViewLoss) => void
  /** The page goes back now: end what is still being waited for from it. */
  readonly onGiveBack: () => void
}

export interface ReadyViewUse {
  /** The player draws no web view. */
  readonly borrowed: boolean
  readonly lease: RefObject<ReadyViewLease | null>
  /** Open an own page from here on. */
  readonly openOwn: () => void
}

export function useReadyView(input: ReadyViewInput): ReadyViewUse {
  const { port, surface } = input
  const offered = port !== undefined
  const [borrowed, setBorrowed] = useState(() => offered && readyView.isFree())
  const lease = useRef<ReadyViewLease | null>(null)
  const now = useRef(input)
  useLayoutEffect(() => {
    now.current = input
  })

  useLayoutEffect(() => {
    if (!offered) return readyView.otherPlayer()
    if (!borrowed) return readyView.ownPage()
    const take = now.current.takeNow()
    const taken =
      take === null
        ? null
        : readyView.take(take, {
            onAnswered: () => now.current.onAnswered(),
            onMessage: (raw) => now.current.onMessage(raw),
            onLost: (why) => {
              log.warn(READY_VIEW_SCOPE, 'the player opens a page of its own', {
                tags: { deviceId: now.current.deviceId },
                why,
              })
              now.current.onLost(why)
              setBorrowed(false)
            },
          })
    if (taken === null) {
      setBorrowed(false)
      return undefined
    }
    lease.current = taken
    surface.current = { injectJavaScript: taken.injectJavaScript, reload: taken.abandon }
    now.current.port?.onBorrowed(taken)
    return () => {
      now.current.onGiveBack()
      lease.current = null
      surface.current = null
      now.current.port?.onBorrowed(null)
      taken.giveBack()
    }
  }, [offered, borrowed, surface])

  return { borrowed, lease, openOwn: () => setBorrowed(false) }
}
