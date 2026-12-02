/**
 * use-shell — the shell's shared reads and the one place its actions live, so the rail,
 * the sheet and the strip never draw a second copy of "which apps", "is the rail shown" or
 * "what a tap on General settings does".
 */
import { useCallback, useId, useLayoutEffect, useMemo } from 'react'
import { useIsFocused, useRouter } from 'expo-router'
import { useTranslation } from 'react-i18next'
import type { AppLabel } from '@dominevo/types'

import type { AppCatalog } from './app-catalog.js'
import type { AppId } from './app-launch.js'
import { useAppCatalog } from '../data/use-apps.js'
import { hapticTap } from '../lib/haptics.js'
import { useShellRail } from '../hooks/use-responsive.js'
import { ACCOUNT_PATH } from '../screens/account/AccountScreen.js'
import { VIEWER_NATIVE_HOME, findApp, hostedAppOf, nativeRouteOf } from './app-catalog.js'
import { useAppStore } from './app-store.js'
import { GENERAL_SETTINGS_PATH, buildShellApps, isShellRailShown, type ShellApps } from './shell-model.js'

/** Is the shell rail drawn right now: the window fits it and no screen owns the whole window. */
export function useShellRailShown(): boolean {
  const fits = useShellRail()
  const immersive = useAppStore((s) => s.immersiveOwners.length > 0)
  return isShellRailShown({ fits, immersive })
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
  const activeAppId = useAppStore((s) => s.active.appId)
  const translate = useMemo(() => (label: AppLabel): string => t(label.key, { defaultValue: label.fallback }), [t])
  return useMemo(() => buildShellApps({ catalog, activeAppId, translate }), [catalog, activeAppId, translate])
}

export interface ShellActions {
  /** Switch app; the hosted one is the shell's own (`appId: null`). */
  readonly goApp: (id: string) => void
  /** The shell's own General settings screen, over whatever is framed. */
  readonly goGeneralSettings: () => void
  /** The account screen, over whatever is framed. */
  readonly goAccount: () => void
}

function activeInfoIsNative(catalog: AppCatalog, appId: AppId): boolean {
  const info = appId === null ? null : findApp(catalog, appId)
  return info !== null && nativeRouteOf(info.app.entry) !== null
}

export function useShellActions(): ShellActions {
  const router = useRouter()
  const { catalog } = useAppCatalog()
  const activeAppId = useAppStore((s) => s.active.appId)
  const openApp = useAppStore((s) => s.open)
  const closeShellSheet = useAppStore((s) => s.closeShellSheet)
  const hostedId = hostedAppOf(catalog)?.app.id ?? null

  const goApp = useCallback(
    (id: string): void => {
      hapticTap()
      closeShellSheet()
      const isHosted = hostedId === id
      if (isHosted && activeAppId === null) return
      if (!isHosted && activeAppId === id) return
      openApp({ appId: isHosted ? null : id })
      // A native app lives at its own route; leaving it for the Viewer returns to the cameras tabs.
      const route = isHosted ? null : nativeRouteOf(findApp(catalog, id)?.app.entry ?? { kind: 'addon-page', pageId: id })
      if (route !== null) router.push(route)
      else if (isHosted && activeInfoIsNative(catalog, activeAppId)) router.replace(VIEWER_NATIVE_HOME)
    },
    [hostedId, activeAppId, catalog, router, openApp, closeShellSheet],
  )
  const goShellScreen = useCallback(
    (path: string): void => {
      hapticTap()
      closeShellSheet()
      openApp({ appId: null })
      router.push(path)
    },
    [openApp, closeShellSheet, router],
  )
  const goGeneralSettings = useCallback((): void => goShellScreen(GENERAL_SETTINGS_PATH), [goShellScreen])
  const goAccount = useCallback((): void => goShellScreen(ACCOUNT_PATH), [goShellScreen])
  return { goApp, goGeneralSettings, goAccount }
}
