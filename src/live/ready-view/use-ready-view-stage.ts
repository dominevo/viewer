/**
 * use-ready-view-stage — the camera page's half of the ready live view (planning#1368).
 *
 * The view is behind the page (`ready-view.ts`), so where the picture is the page must be see-through, and only there
 * and only then: `open` tells it to take its own background away and draw `ReadyViewBackdrop` instead.
 *
 * ## While the page slides
 *
 * The view does not move with the page. So it is let through only once the page has come to rest, and before the page
 * leaves the player's cover (the last frame the hub has) is put back: the way out is held for two frames, the time to
 * draw it, and then replayed.
 *
 * ## When it is not offered
 *
 * Only a camera page pushed straight over the tabs can use it: with anything in between (a grid, a page opened from a
 * link) that would show through instead.
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { Platform, type ViewInstance, type ViewStyle } from 'react-native'
import { useNavigation } from 'expo-router'
import { usePreventRemove } from 'expo-router/react-navigation'

import { useDeviceSettingsStore } from '../../store/device-settings-store.js'
import type { ReadyViewLease } from './ready-view.js'
import { samePlace, type AnimatedViewStyle, type ReadyViewPlacement } from './ready-view-placement.js'
import type { ReadyViewPort } from './use-ready-view.js'

/** The route the host lives in. */
export const TABS_ROUTE = '(tabs)'
/** The page counts as at rest after this long, also if the navigator never said so. */
export const PAGE_SETTLE_FALLBACK_MS = 700
/** How long the picture's place may stay unknown after that; past it the player opens a page of its own. */
export const PLACE_GIVE_UP_MS = 500
/** A way out that was replayed and led nowhere: the picture is let through again. */
export const LEAVING_GIVE_UP_MS = 1_500

type HeldAction = Parameters<NonNullable<Parameters<typeof usePreventRemove>[1]>>[0]['data']['action']

/** Is the screen under the last one the tabs? */
export function isOverTabs(state: { readonly routes: readonly { readonly name: string }[] } | undefined): boolean {
  return state?.routes.at(-2)?.name === TABS_ROUTE
}

export interface ReadyViewStageInput {
  readonly root: RefObject<ViewInstance | null>
  readonly boxStyle: AnimatedViewStyle
  /** The box's style says where it is, too. */
  readonly boxFillsWindow: boolean
  readonly cover: ViewStyle
  readonly zoom: AnimatedViewStyle
}

export interface ReadyViewStage {
  /** For the player; `undefined` leaves everything as without the switch. */
  readonly port: ReadyViewPort | undefined
  /** The picture's box is see-through now. */
  readonly open: boolean
  readonly at: ReadyViewPlacement['at']
  readonly boxRef: RefObject<ViewInstance | null>
  /** Something above the box moved it. */
  readonly onMoved: (() => void) | undefined
}

export function useReadyViewStage(input: ReadyViewStageInput): ReadyViewStage {
  const { root, boxStyle, boxFillsWindow, cover, zoom } = input
  const on = useDeviceSettingsStore((s) => s.settings.readyLiveView)
  const navigation = useNavigation()
  // Once per page: what lies under it does not change while it is there.
  const [offered] = useState(() => Platform.OS !== 'web' && on && isOverTabs(navigation.getState()))
  const [lease, setLease] = useState<ReadyViewLease | null>(null)
  const open = lease !== null

  // ── Where the box is ──────────────────────────────────────────────────────
  const boxRef = useRef<ViewInstance | null>(null)
  const [corner, setCorner] = useState<ReadyViewPlacement['at']>(null)
  const measure = useCallback((): void => {
    if (root.current === null || boxRef.current === null) return
    boxRef.current.measureLayout(root.current, (left, top) =>
      setCorner((known) => (samePlace(known, { left, top }) ? known : { left, top })),
    )
  }, [root])
  // After every render of the page, as the box may be anywhere in the next one. A position that did not change costs
  // one read.
  useLayoutEffect(() => {
    if (open && !boxFillsWindow) measure()
  })
  const at = boxFillsWindow ? null : corner
  const placed = open && (boxFillsWindow || corner !== null)
  useLayoutEffect(() => {
    if (lease !== null && placed) lease.place({ box: boxStyle, at, cover, zoom })
  }, [lease, placed, boxStyle, at, cover, zoom])

  // ── At rest, or on the way out ────────────────────────────────────────────
  const [arrived, setArrived] = useState(false)
  useEffect(() => {
    if (!offered) return undefined
    const settle = (): void => setArrived(true)
    // The native stack says it; the generic navigation type does not know its events.
    const off = Reflect.apply(navigation.addListener, navigation, ['transitionEnd', settle])
    const timer = setTimeout(settle, PAGE_SETTLE_FALLBACK_MS)
    return () => {
      clearTimeout(timer)
      if (typeof off === 'function') off()
    }
  }, [offered, navigation])

  const [leaving, setLeaving] = useState(false)
  const held = useRef<HeldAction | null>(null)
  usePreventRemove(open && !leaving, ({ data }: { data: { action: HeldAction } }) => {
    held.current = data.action
    setLeaving(true)
  })
  useEffect(() => {
    if (!leaving) return undefined
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => {
        const action = held.current
        held.current = null
        if (action !== null) navigation.dispatch(action)
      })
    })
    const timer = setTimeout(() => setLeaving(false), LEAVING_GIVE_UP_MS)
    return () => {
      cancelAnimationFrame(frame)
      clearTimeout(timer)
    }
  }, [leaving, navigation])

  // The cover stays until the view is behind the box, too. Never known, it is lifted all the same, and the player sees
  // through `placed` that this page cannot serve.
  const [placeUnknown, setPlaceUnknown] = useState(false)
  useEffect(() => {
    if (!open || !arrived || placed) return undefined
    const timer = setTimeout(() => setPlaceUnknown(true), PLACE_GIVE_UP_MS)
    return () => clearTimeout(timer)
  }, [open, arrived, placed])

  const settled = arrived && !leaving && (placed || placeUnknown)
  const port = useMemo<ReadyViewPort | undefined>(
    () => (offered ? { settled, onBorrowed: setLease, placed } : undefined),
    [offered, settled, placed],
  )
  return { port, open, at, boxRef, onMoved: open ? measure : undefined }
}
