/** The Viewer reopens on the page the person left (`viewer-section.ts`), once per launch, and it is followed from there. */
import { useEffect, useMemo, useRef, useState } from 'react'
import { usePathname, useRouter, type Href } from 'expo-router'

import { watchOpening } from '../plugins/restore-guard.js'
import { isAdminFrame } from '../shell/admin-frame.js'
import { viewerDetailAt } from '../navigation/nav-items.js'
import { camerasAsked, forgetCamerasAsked, launchActs, listenForWheelAndKeys } from './launch-acts.js'
import { VIEWER_HOME_ROUTE } from './native-route.js'
import type { PlaceSession } from './place-memory.js'
import { usePlaceSession } from './use-place-session.js'
import { setViewerTrial } from './viewer-trial.js'
import { isFrontDoor, launchSection, viewerHome, viewerPlaceAt } from './viewer-section.js'

export interface ViewerSectionInput {
  /** It is known that no app with a route of its own opens in this launch. */
  readonly noNativeApp: boolean
  /** A framed app covers the Viewer. */
  readonly covered: boolean
}

/** Answers whether the move of the launch is over: made and on screen, or none to make. */
export function useViewerSection({ noNativeApp, covered }: ViewerSectionInput): boolean {
  const router = useRouter()
  const pathname = usePathname()
  const places = usePlaceSession()
  const memory = useMemo(() => places?.viewer(), [places])
  const [read, setRead] = useState<PlaceSession | null>(null)
  const [decided, setDecided] = useState(false)
  /** Where the section was opened from; `null` = none was opened. */
  const [restoredFrom, setRestoredFrom] = useState<string | null>(null)
  /** Where the decision was made: until the route has moved from there nothing was chosen, and nothing is written. */
  const decidedAt = useRef<string | null>(null)
  const [linksBefore] = useState(() => launchActs().links)
  const touchesBefore = useRef(0)
  // The admin UI frames the cameras alone, in the browser storage of the full viewer: it neither reads nor writes there.
  const on = !isAdminFrame()

  useEffect(() => {
    let current = true
    void places?.ready().then(() => {
      if (current) setRead(places)
    })
    return () => {
      current = false
    }
  }, [places])

  // A touch in the app that covered the Viewer says nothing about the Viewer.
  useEffect(() => {
    touchesBefore.current = launchActs().touches
  }, [covered])
  useEffect(() => (on && !decided ? listenForWheelAndKeys() : undefined), [on, decided])

  useEffect(() => {
    if (!on || decided || memory === undefined) return undefined
    // Not in this commit: another effect of it may be opening a link, and `pathname` does not say so yet.
    const timer = setTimeout(() => {
      const { touches, links } = launchActs()
      const taken = camerasAsked() || links !== linksBefore || touches !== touchesBefore.current
      const plan = launchSection({ pathname, taken, ready: read === places, noNativeApp, covered, home: () => viewerHome(memory.recall()) })
      if (plan.kind === 'wait') return
      forgetCamerasAsked()
      decidedAt.current = pathname
      setDecided(true)
      if (plan.kind === 'stay') return
      setRestoredFrom(pathname)
      const above = viewerDetailAt(plan.route) !== null
      // Counted before the section is drawn: one that throws in its first render leaves no effect to do it.
      memory.opening()
      setViewerTrial(() => {
        memory.forget()
        if (above) router.dismissTo(VIEWER_HOME_ROUTE)
        else router.replace(VIEWER_HOME_ROUTE)
      })
      // Documented type boundary: `viewerHome` answers a route of this app; expo-router's Href is a template-literal
      // union no runtime string can satisfy structurally.
      const href = plan.route as Href
      // A camera or a grid goes OVER the bar, as from a tap: Back finds the list under it.
      if (above) router.push(href)
      else router.replace(href)
    }, 0)
    return () => clearTimeout(timer)
  }, [on, decided, memory, read, places, pathname, noNativeApp, covered, router, linksBefore])

  useEffect(() => {
    if (!on || !decided) return
    // What is under an app is no choice of the person: it may have been closed there (`use-viewer-aside.ts`).
    if (covered) {
      decidedAt.current = pathname
      return
    }
    const from = decidedAt.current
    if (from !== null && (pathname === from || (isFrontDoor(pathname) && isFrontDoor(from)))) return
    decidedAt.current = null
    forgetCamerasAsked()
    const place = viewerPlaceAt(pathname)
    if (place !== null) memory?.remember(place)
  }, [on, decided, covered, pathname, memory])

  // This hook unmounts with the whole app, also when the section it opened took it down: an unmount settles nothing.
  useEffect(() => {
    if (memory === undefined) return undefined
    return watchOpening(() => {
      setViewerTrial(null)
      memory.opened()
    })
  }, [memory, restoredFrom])

  return !on || (decided && restoredFrom !== pathname)
}
