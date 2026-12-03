/**
 * shell-model — what the app shell draws, as pure rules.
 *
 * The shell is: one thin rail on a tablet / desktop window (apps at the top,
 * General settings and the avatar at the foot), ONE sheet on the avatar (the
 * phone's carries the apps and General settings too), and a slim strip over a
 * framed app. Which apps exist is the hub's answer (`apps.listApps`); no app is
 * named here. A claim of absence is made only from a list that answered (D315):
 * pending and a failed read draw no app rows at all rather than a wrong one.
 */
import type { AppLabel } from '@dominevo/types'

import { hostedAppOf, orderApps, type AppCatalog, type AppIcon, type AppInfo } from './app-catalog.js'
import type { AppId } from './app-launch.js'
import type { ShellSheetKind } from './app-store.js'

export type Translate = (label: AppLabel) => string

/** The shell's own screen for what every app shares: theme, language, updates, network, diagnostics, data. */
export const GENERAL_SETTINGS_PATH = '/general-settings'

/** The Admin page where a user manages their own access (tokens, sessions, passkeys). */
export const MY_ACCESS_PATH = '/system/my-access'

/** The height of the shell strip over a framed app on a phone or a native tablet. */
export const SHELL_STRIP_HEIGHT = 40

export interface ShellApp {
  readonly id: string
  /** The addon that ships the app: an image icon is served from its package. */
  readonly addonId: string
  readonly label: string
  readonly icon: AppIcon
  readonly selected: boolean
}

/**
 * What the app selector shows. `pending` and `unknown` (a failed read) draw ONE inert
 * placeholder, never "no apps": only an answered list may say what is offered (D315).
 */
export type SelectorState = 'pending' | 'unknown' | 'ready'

export interface ShellApps {
  readonly selectorState: SelectorState
  /** Every offered app, in order, the active one selected. */
  readonly apps: readonly ShellApp[]
  /** The active app's id once the list answered; `null` while it is not known. */
  readonly activeId: string | null
}

export interface ShellAppsInput {
  readonly catalog: AppCatalog
  /** The app on screen; `null` is the app the shell hosts itself. */
  readonly activeAppId: AppId
  readonly translate: Translate
}

function activeOf(catalog: AppCatalog, activeAppId: AppId): AppInfo | null {
  if (catalog.status !== 'answered') return null
  if (activeAppId !== null) {
    const found = catalog.apps.find((info) => info.app.id === activeAppId)
    if (found !== undefined) return found
  }
  return hostedAppOf(catalog)
}

export function buildShellApps({ catalog, activeAppId, translate }: ShellAppsInput): ShellApps {
  const activeId = activeOf(catalog, activeAppId)?.app.id ?? null
  const apps: readonly ShellApp[] =
    catalog.status === 'answered'
      ? orderApps(catalog.apps).map((info) => ({
          id: info.app.id,
          addonId: info.addonId,
          label: translate(info.app.label),
          icon: info.app.icon,
          selected: info.app.id === activeId,
        }))
      : []
  return {
    selectorState: catalog.status === 'answered' ? 'ready' : catalog.status,
    apps,
    activeId,
  }
}

/** A selector with one app has nothing to choose: it is not drawn. A list that has not answered draws its placeholder. */
export function showsAppSelector(shell: ShellApps): boolean {
  return shell.selectorState !== 'ready' || shell.apps.length > 1
}

/**
 * The Admin app, found by WHERE it is served (the hub root), not by an id: it is
 * the one framed web app at `/`. `null` while the list has not answered or holds none.
 */
export function adminAppOf(catalog: AppCatalog): AppInfo | null {
  if (catalog.status !== 'answered') return null
  return (
    catalog.apps.find((info) => info.app.entry.kind === 'web' && info.app.entry.path.replace(/\/+$/, '') === '') ?? null
  )
}

/** Is the shell rail drawn? It fits the window and no screen owns the whole of it. */
export function isShellRailShown({ fits, immersive }: { readonly fits: boolean; readonly immersive: boolean }): boolean {
  return fits && !immersive
}

/**
 * The strip over a framed app. A phone and a native tablet get it (they have no
 * back key and no browser chrome); a desktop web window does not: the rail is
 * the shell there, back is the browser's, reload lives in the account menu.
 */
export function shellStripHeight({ isWeb, railShown }: { readonly isWeb: boolean; readonly railShown: boolean }): number {
  return isWeb && railShown ? 0 : SHELL_STRIP_HEIGHT
}

/** The avatar is in the strip only where the rail does not already carry it. */
export function stripHasAvatar({ railShown }: { readonly railShown: boolean }): boolean {
  return !railShown
}

export type ShellRowId =
  | 'general-settings'
  | 'account'
  | 'my-access'
  | 'switch-server'
  | 'open-at-launch'
  | 'reload-app'
  | 'sign-out'

export interface ShellRowsInput {
  readonly isAdmin: boolean
  /** The hub offers the Admin app: "My access" opens it. */
  readonly hasAdminApp: boolean
  /** An app is framed on screen: it can be reloaded. */
  readonly framed: boolean
}

/** The account rows, top to bottom. The same in the rail's menu and the phone's sheet. */
export function shellRows({ isAdmin, hasAdminApp, framed }: ShellRowsInput): readonly ShellRowId[] {
  return [
    'general-settings',
    'account',
    ...(isAdmin && hasAdminApp ? (['my-access'] as const) : []),
    'switch-server',
    'open-at-launch',
    ...(framed ? (['reload-app'] as const) : []),
    'sign-out',
  ]
}

/** Only the phone's sheet holds the Activity centre: on a wide window it is the rail's own button. */
export function sheetHasActivity(kind: ShellSheetKind): boolean {
  return kind === 'full'
}

/** Only the phone's sheet holds the apps: on a wide window they are in the rail. */
export function sheetHasApps(kind: ShellSheetKind): boolean {
  return kind === 'full'
}
