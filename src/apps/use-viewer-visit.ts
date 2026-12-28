/**
 * use-viewer-visit — a framed app opened a page of the Viewer (planning#1691).
 *
 * The frame is drawn over the Viewer's screens, so it steps aside, still mounted, while that page is up. The page takes
 * the visit when it mounts and ends it when it is popped, by whatever gesture: then the app is on screen again.
 */
import { useId, useLayoutEffect } from 'react'

import { useAppStore } from './app-store.js'

/** Called by a page an app may open; without a visit waiting it does nothing. */
export function useViewerVisitPage(): void {
  const owner = useId()
  useLayoutEffect(() => {
    useAppStore.getState().claimViewerVisit(owner)
    return () => useAppStore.getState().endViewerVisit(owner)
  }, [owner])
}

/** Is a page the active app opened on screen in its place? */
export function useViewerVisited(): boolean {
  return useAppStore((s) => s.viewerVisit !== null && s.viewerVisit.owner !== null && s.viewerVisit.appId === s.active.appId)
}
