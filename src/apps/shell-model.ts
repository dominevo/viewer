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
import { homeBarHeight, homeBarVariant } from '../navigation/bar-kind.js'

export type Translate = (label: AppLabel) => string

/** The shell's own screen for what every app shares: theme, language, updates, network, diagnostics, data. */
export const GENERAL_SETTINGS_PATH = '/general-settings'

/** The shell's own screen for the signed-in user's access: tokens, sessions, passkeys. */
export const ACCOUNT_PATH = '/account'

/** The Admin page where a user manages their own access (tokens, sessions, passkeys). */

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

/** Is the shell rail drawn? It fits the window and no screen owns the whole of it. */
export function isShellRailShown({ fits, immersive }: { readonly fits: boolean; readonly immersive: boolean }): boolean {
  return fits && !immersive
}

/**
 * The web strip's full height, top inset included: it is the shell bar (planning#956), so the
 * height is the bar's. The frame draws it at every width and on every platform, and the app host
 * starts its overlay right below it.
 */
export function webStripHeight({
  topInset,
  railShown,
}: {
  readonly topInset: number
  readonly railShown: boolean
}): number {
  return homeBarHeight(homeBarVariant({ railShown })) + topInset
}

/** The avatar is in the strip only where the rail does not already carry it. */
export function stripHasAvatar({ railShown }: { readonly railShown: boolean }): boolean {
  return !railShown
}

export type ShellRowId =
  | 'general-settings'
  | 'account'
  | 'switch-server'
  | 'open-at-launch'
  | 'sign-out'

/** The account rows, top to bottom. The same in the rail's menu and the phone's sheet. */
export function shellRows(opts: { readonly adminFrame?: boolean } = {}): readonly ShellRowId[] {
  const rows: readonly ShellRowId[] = [
    'general-settings',
    'account',
    'switch-server',
    'open-at-launch',
    'sign-out',
  ]
  // Framed by the admin UI the admin owns the session: no hub switch, no sign-out (planning#1055).
  return opts.adminFrame === true ? rows.filter((id) => id !== 'switch-server' && id !== 'sign-out') : rows
}

/** Only the phone's sheet holds the Activity centre: on a wide window it is the rail's own button. */
export function sheetHasActivity(kind: ShellSheetKind): boolean {
  return kind === 'full'
}

/** Only the phone's sheet holds the apps: on a wide window they are in the rail. */
export function sheetHasApps(kind: ShellSheetKind): boolean {
  return kind === 'full'
}
