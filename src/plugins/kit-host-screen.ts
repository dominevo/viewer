/**
 * useKitOpenHostScreen — opens a screen the viewer itself owns, by NAME (host API 24, planning#1475). A closed set: an
 * app never names a route, so it cannot send the viewer anywhere that is not listed here.
 */
import { useCallback } from 'react'

import { PERSONAL_DEVICE_SETUP_ROUTE } from '../screens/settings/PersonalDeviceSection.js'
import { useOpenViewerPage } from './kit-viewer-page.js'

const HOST_SCREENS = ['personal-device-setup'] as const

/** `personal-device-setup`: where this phone is registered as a personal device on the hub. */
export type KitHostScreen = (typeof HOST_SCREENS)[number]

function isHostScreen(name: string): name is KitHostScreen {
  return HOST_SCREENS.some((known) => known === name)
}

const HOST_ROUTES: Readonly<Record<KitHostScreen, string>> = {
  'personal-device-setup': PERSONAL_DEVICE_SETUP_ROUTE,
}

/** The route of a host screen name; `null` for a name this build does not know (an app built for a newer host). */
export function hostScreenRoute(screen: string): string | null {
  return isHostScreen(screen) ? HOST_ROUTES[screen] : null
}

/** Returns `false` and does nothing for a name it does not know, and for an app that is not on screen. */
export function useKitOpenHostScreen(): (screen: string) => boolean {
  const open = useOpenViewerPage()
  return useCallback(
    (screen) => {
      const route = hostScreenRoute(screen)
      return route !== null && open(route)
    },
    [open],
  )
}
