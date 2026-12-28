/**
 * use-shell — the shell's shared reads and the one place its actions live, so the rail,
 * the sheet and the strip never draw a second copy of "which apps", "is the rail shown" or
 * "what a tap on General settings does".
 */
import { useCallback, useId, useLayoutEffect, useMemo } from 'react'
import { useIsFocused, usePathname, useRouter } from 'expo-router'
import { useTranslation } from 'react-i18next'
import type { AppLabel } from '@dominevo/types'

import { isAdminFrame } from '../shell/admin-frame.js'
import { effectiveAppId, isShellScreenPath, planGoApp } from './native-route.js'
import { usePlaceSession } from './use-place-session.js'
import { viewerHome } from './viewer-section.js'
import { useViewerVisited } from './use-viewer-visit.js'
import { useAppCatalog } from '../data/use-apps.js'
import { hapticTap } from '../lib/haptics.js'
import { useShellRail } from '../hooks/use-responsive.js'
import { findApp, hostedAppOf, isWebApp } from './app-catalog.js'
import { useAppPrefsStore } from '../store/app-prefs-store.js'
import { useAppStore } from './app-store.js'
import { pageHref } from '../screens/settings/settings-pages.js'
import { GENERAL_SETTINGS_PATH, buildShellApps, isShellRailShown, type ShellApps } from './shell-model.js'

/** Is the shell rail drawn right now: the window fits it and no screen owns the whole window. */
export function useShellRailShown(): boolean {
  const fits = useShellRail()
  const immersive = useAppStore((s) => s.immersiveOwners.length > 0)
  // The admin UI frames the viewer alone: no rail (planning#1055).
  return !isAdminFrame() && isShellRailShown({ fits, immersive })
}

/**
 * The web app on screen (a framed page or a plugin) with its translated name, `null` when the
 * Viewer or a native-route app is. The frame asks it to decide whether it draws the web strip.
 */
export function useActiveWebApp(): { readonly title: string; readonly plugin: boolean } | null {
  const { t } = useTranslation()
  const { catalog } = useAppCatalog()
  const appId = useAppStore((s) => s.active.appId)
  const pathname = usePathname()
  const visited = useViewerVisited()
  // The admin UI frames the viewer alone: no web-app strip (planning#1055).
  if (isAdminFrame()) return null
  // A shell page over the app wears the shell's own bar, not the app's strip (planning#1267).
  if (isShellScreenPath(pathname)) return null
  // Nor does a page of the Viewer the app opened (planning#1691).
  if (visited) return null
  const info = appId === null ? null : findApp(catalog, appId)
  if (!isWebApp(info)) return null
  return { title: t(info.app.label.key, { defaultValue: info.app.label.fallback }), plugin: info.app.entry.kind === 'rn-plugin' }
}

/**
 * A screen that owns the whole window (a grid wall, the camera in fill mode) hides the rail while
 * `on`. Only a FOCUSED screen owns it: a stack screen stays mounted under the one pushed over it,
 * and owners are tracked per screen so one screen's cleanup never clears another's claim. The
 * claim is made in a layout effect, so the first painted frame already has no rail.
 */
export function useShellImmersive(on: boolean): void {
  const owner = useId()
  const focused = useIsFocused()
  const claim = useAppStore((s) => s.claimImmersive)
  const release = useAppStore((s) => s.releaseImmersive)
  useLayoutEffect(() => {
    if (!on || !focused) return undefined
    claim(owner)
    return () => release(owner)
  }, [on, focused, owner, claim, release])
}

/** The hub's apps, the active one selected. */
export function useShellApps(): ShellApps {
  const { t } = useTranslation()
  const { catalog } = useAppCatalog()
  const storeAppId = useAppStore((s) => s.active.appId)
  const pathname = usePathname()
  const activeAppId = effectiveAppId(catalog, storeAppId, pathname)
  const translate = useMemo(() => (label: AppLabel): string => t(label.key, { defaultValue: label.fallback }), [t])
  const prefs = useAppPrefsStore((s) => s.prefs)
  return useMemo(() => buildShellApps({ catalog, activeAppId, translate, prefs }), [catalog, activeAppId, translate, prefs])
}

export interface ShellActions {
  /** Switch app; the hosted one is the shell's own (`appId: null`). */
  readonly goApp: (id: string) => void
  /** The shell's own General settings screen, over whatever is framed. */
  readonly goGeneralSettings: () => void
  /** Opens one saved server's own Settings page. */
  readonly goServer: (serverId: string) => void
}

function hostedIdOf(catalog: ReturnType<typeof useAppCatalog>['catalog']): string | null {
  return hostedAppOf(catalog)?.app.id ?? null
}

type ShellDestination = string | ReturnType<typeof pageHref>

export function useShellActions(): ShellActions {
  const router = useRouter()
  const pathname = usePathname()
  const { catalog } = useAppCatalog()
  const storeAppId = useAppStore((s) => s.active.appId)
  const visited = useViewerVisited()
  const openApp = useAppStore((s) => s.open)
  const remember = useAppStore((s) => s.remember)
  const closeShellSheet = useAppStore((s) => s.closeShellSheet)
  const clearShellReturn = useAppStore((s) => s.clearShellReturn)
  const recordShellReturn = useAppStore((s) => s.recordShellReturn)
  const places = usePlaceSession()

  const goApp = useCallback(
    (id: string): void => {
      hapticTap()
      closeShellSheet()
      const plan = planGoApp({ catalog, target: id, storeAppId, pathname, visited, home: viewerHome(places?.viewer().recall() ?? null) })
      if (plan === null) return
      // The route says which native app is on screen; the store holds only a framed app.
      if (plan.appId !== null) openApp({ appId: plan.appId })
      else {
        if (storeAppId !== null) openApp({ appId: null })
        remember(id === hostedIdOf(catalog) ? null : id)
      }
      if (plan.move?.kind === 'navigate') router.navigate(plan.move.route)
      else if (plan.move?.kind === 'replace') router.replace(plan.move.route)
      else if (plan.move?.kind === 'dismissTo') router.dismissTo(plan.move.route)
    },
    [catalog, storeAppId, pathname, visited, places, openApp, remember, closeShellSheet, router],
  )
  const goShellScreen = useCallback(
    (path: ShellDestination): void => {
      hapticTap()
      // A row of an open sheet: popping Settings reopens that sheet. Any earlier return is dropped first.
      // The page opens OVER the app on screen: `active.appId` is left alone, so closing returns to it (planning#1267).
      const from = useAppStore.getState().shellSheet
      closeShellSheet()
      clearShellReturn()
      if (from !== null) recordShellReturn(from)
      router.push(path)
    },
    [closeShellSheet, clearShellReturn, recordShellReturn, router],
  )
  const goGeneralSettings = useCallback((): void => goShellScreen(GENERAL_SETTINGS_PATH), [goShellScreen])
  const goServer = useCallback((serverId: string): void => goShellScreen(pageHref({ kind: 'server', serverId })), [goShellScreen])
  return { goApp, goGeneralSettings, goServer }
}
