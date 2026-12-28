/**
 * kit-viewer-page — how a hook of the kit opens a page of the Viewer (planning#1691). A framed app is drawn over the
 * Viewer's screens, so it steps aside for the page and is back when the page is popped; an app that is not the one on screen
 * opens nothing.
 */
import { router } from 'expo-router'
import { useCallback, useContext, useLayoutEffect, useRef, type RefObject } from 'react'

import { useAppStore } from '../apps/app-store.js'
import { log } from '../lib/logger.js'
import { KitFrameContext } from './kit-frame.js'

/** Whether the app is the one on screen, read when it is called: an app may hold a function of an earlier render. */
export function useFrameShown(): Readonly<RefObject<boolean>> {
  const { visible } = useContext(KitFrameContext)
  const shown = useRef(visible)
  useLayoutEffect(() => {
    shown.current = visible
  }, [visible])
  return shown
}

function pushOver(appId: string | null, route: string): void {
  if (appId !== null) useAppStore.getState().beginViewerVisit(appId)
  router.push(route)
}

/** For the shell itself: the page is seen whatever app is on screen. The route must call `useViewerVisitPage`. */
export const openPageOverApps = (route: string): void => pushOver(useAppStore.getState().active.appId, route)

/** The route must call `useViewerVisitPage`. `false`: the app is not on screen, and nothing moved. */
export function useOpenViewerPage(): (route: string) => boolean {
  const { appId } = useContext(KitFrameContext)
  const shownRef = useFrameShown()
  return useCallback(
    (route) => {
      if (!shownRef.current) {
        log.info('plugin', 'a hidden app asked for a page of the Viewer: not opened', { route, app: appId })
        return false
      }
      pushOver(appId, route)
      return true
    },
    [appId, shownRef],
  )
}
