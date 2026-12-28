/**
 * use-viewer-visit — a framed app opened a page of the Viewer (planning#1691).
 *
 * The frame is drawn over the Viewer's screens, so it steps aside, still mounted, while that page is up. Back, by whatever
 * gesture, pops the page and the app is on screen again. A tab chosen from there leaves the app; a page opened
 * from there belongs to the visit.
 */
import { useEffect, useId, useLayoutEffect } from 'react'

import { useAppStore } from './app-store.js'

/** Called by a page an app may open; without a visit it does nothing. */
export function useViewerVisitPage(): void {
  const page = useId()
  useLayoutEffect(() => {
    useAppStore.getState().joinViewerVisit(page)
    return () => useAppStore.getState().quitViewerVisit(page)
  }, [page])
}

/** Is a page the active app opened on screen in its place? */
export function useViewerVisited(): boolean {
  return useAppStore((s) => s.viewerVisit !== null && s.viewerVisit.pages.length > 0 && s.viewerVisit.appId === s.active.appId)
}

/**
 * Ends a visit whose last page is gone. A replaced page and the one that takes its place change in ONE commit, the old one
 * first: this effect belongs to the render after it, so it sees both.
 */
export function useViewerVisitEnd(): void {
  const visit = useAppStore((s) => s.viewerVisit)
  useEffect(() => useAppStore.getState().settleViewerVisit(), [visit])
}
