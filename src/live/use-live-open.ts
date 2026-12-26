/**
 * use-live-open — measures each opening of a live player and writes one `live:open` line (planning#1652).
 *
 * The React half of `live-open.ts`, shared by the native and the web host. An opening begins when the player takes a
 * camera (mount, or a switch inside a mounted player) and ends once: at the first drawn picture, when the viewer
 * leaves, or when the app goes to the background. After that the calls below do nothing until the next one.
 *
 * It keeps no timer, asks the network nothing and renders nothing.
 */
import { useCallback, useEffect, useMemo, useRef } from 'react'
import { AppState } from 'react-native'

import { networkPathOf, type RouteDescription } from '../connection/route-channel.js'
import { log } from '../lib/logger.js'
import { takeLiveOpen } from './live-open-intent.js'
import { liveProfileOf, type LiveOpenReport } from './live-open-report.js'
import {
  beginLiveOpen,
  hasPicture,
  liveOpenLine,
  openFailed,
  pageLoaded,
  pageLoadFailed,
  pageReported,
  pageRetried,
  pageStarted,
  pageWasReady,
  playingWithoutReport,
  type CameraPower,
  type LiveOpenContext,
  type LiveOpening,
  type PageLoad,
} from './live-open.js'
import type { PlayerConnectionState } from './live-view-types.js'
import type { WebrtcTarget } from './signaling-types.js'

/** Shipped to the hub at `info` (`ALWAYS_SHIP_SCOPES`): one line per opening. */
export const LIVE_OPEN_SCOPE = 'live:open'

export interface LiveOpenInput {
  readonly deviceId: number
  readonly state: PlayerConnectionState
  readonly target: WebrtcTarget
  /** The page opens on a recorded moment or a clip instead of the live edge. */
  readonly recorded: boolean
  readonly power: CameraPower | undefined
  readonly getRoute: () => RouteDescription
}

export interface LiveOpenMarks {
  /** A document started loading in the player's surface. */
  readonly pageStarted: () => void
  /** The surface finished loading; `unsure` when it cannot tell a page from an error page. */
  readonly pageLoaded: (pageLoad: PageLoad) => void
  /** No load: the app's ready page has taken the camera. */
  readonly pageWasReady: () => void
  readonly pageLoadFailed: () => void
  /** The host is rebuilding the page to recover. */
  readonly pageRetried: () => void
  readonly pageReported: (report: LiveOpenReport) => void
}

/** What the app knows about the player's path and camera; `live:timeline` writes the same fields. */
export function liveOpenContextOf(input: Pick<LiveOpenInput, 'getRoute' | 'target' | 'power'>): LiveOpenContext {
  return {
    path: networkPathOf(input.getRoute()),
    requested: input.target.kind === 'adaptive' ? 'auto' : liveProfileOf(input.target.profile),
    power: input.power ?? null,
  }
}

export function useLiveOpen(input: LiveOpenInput): LiveOpenMarks {
  const { deviceId, state } = input
  const openingRef = useRef<LiveOpening | null>(null)
  const inputRef = useRef(input)
  // An effect and not a render-time write: on a switch the cleanup below must still see the OLD camera's values.
  useEffect(() => {
    inputRef.current = input
  })

  const end = useCallback((ending: 'closed' | 'backgrounded'): void => {
    const opening = openingRef.current
    if (opening === null) return
    openingRef.current = null
    log.info(LIVE_OPEN_SCOPE, 'live opening', liveOpenLine(opening, ending, liveOpenContextOf(inputRef.current), Date.now()))
  }, [])

  const update = useCallback(
    (change: (opening: LiveOpening) => LiveOpening): void => {
      if (openingRef.current === null) return
      openingRef.current = change(openingRef.current)
      if (hasPicture(openingRef.current)) end('closed')
    },
    [end],
  )

  useEffect(() => {
    const nowMs = Date.now()
    openingRef.current = beginLiveOpen({
      deviceId,
      intent: takeLiveOpen(deviceId, nowMs),
      view: inputRef.current.recorded ? 'recorded' : 'live',
      nowMs,
    })
    return () => end('closed')
  }, [deviceId, end])

  // On a change of state only: at a switch the state is still the previous camera's.
  useEffect(() => {
    if (state === 'error') update(openFailed)
    else if (state === 'playing') update(playingWithoutReport)
  }, [state, update])

  useEffect(() => {
    const sub = AppState.addEventListener('change', (next) => {
      if (next === 'background') end('backgrounded')
    })
    return () => sub.remove()
  }, [end])

  return useMemo(
    () => ({
      pageStarted: () => update(pageStarted),
      pageLoaded: (pageLoad) => update((opening) => pageLoaded(opening, Date.now(), pageLoad)),
      pageWasReady: () => update((opening) => pageWasReady(opening, Date.now())),
      pageLoadFailed: () => update(pageLoadFailed),
      pageRetried: () => update(pageRetried),
      pageReported: (report) => update((opening) => pageReported(opening, report, Date.now())),
    }),
    [update],
  )
}
