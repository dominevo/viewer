/**
 * use-viewer-aside — a framed app is drawn over the Viewer, which stays mounted: a camera or a grid under it would go on
 * playing, unseen (planning#1821). Its page is closed when the app comes up, as when a tab is chosen over it, and opened
 * again when the app is left.
 */
import { useEffect, useRef } from 'react'
import { usePathname, useRouter, type Href } from 'expo-router'

import { viewerDetailAt } from '../navigation/nav-items.js'
import { useAppStore } from './app-store.js'
import { launchActs } from './launch-acts.js'
import { VIEWER_HOME_ROUTE } from './native-route.js'

interface ClosedPage {
  readonly route: string
  /** The links opened by then: one opened since asks for a page of its own. */
  readonly links: number
}

export function useViewerAside(): void {
  const router = useRouter()
  const pathname = usePathname()
  const activeId = useAppStore((s) => s.active.appId)
  const closed = useRef<ClosedPage | null>(null)

  useEffect(() => {
    if (activeId !== null) {
      const route = viewerDetailAt(pathname)
      // A page the app itself opened is the one on screen.
      if (route === null || useAppStore.getState().viewerVisit !== null) return undefined
      closed.current = { route, links: launchActs().links }
      router.dismissTo(VIEWER_HOME_ROUTE)
      return undefined
    }
    if (closed.current === null) return undefined
    // Not in this commit: whoever closed the app may be opening a page, and `pathname` does not say so yet.
    const timer = setTimeout(() => {
      const page = closed.current
      closed.current = null
      if (page === null || pathname !== VIEWER_HOME_ROUTE || page.links !== launchActs().links) return
      // Documented type boundary: a route of this app; expo-router's Href is a template-literal union no runtime string
      // can satisfy structurally. `navigate`: the same camera opened by a tap on the Viewer is not opened twice.
      router.navigate(page.route as Href)
    }, 0)
    return () => clearTimeout(timer)
  }, [activeId, pathname, router])
}
