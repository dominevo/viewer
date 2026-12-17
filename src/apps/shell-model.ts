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

import { HOST_API } from '../plugins/host-registry.js'
import { appCompat } from './app-versions.js'
import { hostedAppOf, isHostedEntry, orderApps, type AppCatalog, type AppIcon, type AppInfo } from './app-catalog.js'
import type { AppId } from './app-launch.js'
import type { ShellSheetKind } from './app-store.js'
import { APP_PREFS_DEFAULTS, isAppHidden, orderAllApps, orderVisibleApps, type AppPrefs } from './app-prefs.js'
import { homeBarHeight, homeBarVariant } from '../navigation/bar-kind.js'

export type Translate = (label: AppLabel) => string

/** The shell's own screen for what every app shares: theme, language, updates, network, diagnostics, data. */
export const GENERAL_SETTINGS_PATH = '/general-settings'

/**
 * `/account` is only a redirect to the active server's page in Settings (the account lives there); no shell row opens it
 * any more, but a deep link or an older notification still can, so the route stays.
 */
export const ACCOUNT_PATH = '/account'

/**
 * The answered doorbell call (`/call/<camera>`): a page of the shell, pushed over whichever app is active so a ring answered
 * from a framed app is seen there, never behind it (planning#972).
 */
export const CALL_PATH = '/call'

/** The Admin page where a user manages their own access (tokens, sessions, passkeys). */

export interface ShellApp {
  readonly id: string
  /** The addon that ships the app: an image icon is served from its package. */
  readonly addonId: string
  readonly label: string
  readonly icon: AppIcon
  readonly selected: boolean
  /** The app the shell hosts itself (the Viewer): its tile in the bar wears the Dominevo mark. */
  readonly hosted: boolean
  /** The plugin was built for a newer host API than this app implements: it cannot run until the app is updated. */
  readonly needsAppUpdate: boolean
  /** The operator hid it from the rail and the strip (the hosted app never is). */
  readonly hidden: boolean
}

/**
 * What the app selector shows. `pending` and `unknown` (a failed read) draw ONE inert
 * placeholder, never "no apps": only an answered list may say what is offered (D315).
 */
export type SelectorState = 'pending' | 'unknown' | 'ready'

export interface ShellApps {
  readonly selectorState: SelectorState
  /** The apps the rail and the strip draw: the operator's order, hidden ones left out, the active one selected. */
  readonly apps: readonly ShellApp[]
  /** Every offered app in the same order, hidden ones included (Settings, the edit sheet, the bar's tile). */
  readonly allApps: readonly ShellApp[]
  /** The active app's id once the list answered; `null` while it is not known. */
  readonly activeId: string | null
}

export interface ShellAppsInput {
  readonly catalog: AppCatalog
  /** The app on screen; `null` is the app the shell hosts itself. */
  readonly activeAppId: AppId
  readonly translate: Translate
  /** The operator's order and hidden set (planning#1238); absent = the hub's order, nothing hidden. */
  readonly prefs?: AppPrefs
}

function activeOf(catalog: AppCatalog, activeAppId: AppId): AppInfo | null {
  if (catalog.status !== 'answered') return null
  if (activeAppId !== null) {
    const found = catalog.apps.find((info) => info.app.id === activeAppId)
    if (found !== undefined) return found
  }
  return hostedAppOf(catalog)
}

export function buildShellApps({ catalog, activeAppId, translate, prefs = APP_PREFS_DEFAULTS }: ShellAppsInput): ShellApps {
  const activeId = activeOf(catalog, activeAppId)?.app.id ?? null
  const hubApps: readonly ShellApp[] =
    catalog.status === 'answered'
      ? orderApps(catalog.apps).map((info) => ({
          id: info.app.id,
          addonId: info.addonId,
          label: translate(info.app.label),
          icon: info.app.icon,
          selected: info.app.id === activeId,
          hosted: isHostedEntry(info.app.entry),
          needsAppUpdate: appCompat(info.app.entry, HOST_API) === 'needs-app-update',
          hidden: false,
        }))
      : []
  // The one ordering both the rail and the strip draw (planning#1238): hidden apps drop out of `apps` only.
  const allApps = orderAllApps(hubApps, prefs).map((app) => ({ ...app, hidden: isAppHidden(app, prefs) }))
  return {
    selectorState: catalog.status === 'answered' ? 'ready' : catalog.status,
    apps: orderVisibleApps(allApps, prefs),
    allApps,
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

/**
 * What the bar's leading tile shows (planning#1201): the Dominevo mark on the Viewer's own screens (and
 * while the list has not answered, so nothing is claimed), the open app's icon on any other app.
 */
export type TileFace = { readonly kind: 'mark' } | { readonly kind: 'app'; readonly app: ShellApp }

export function shellTileFace(shell: ShellApps): TileFace {
  const open = shell.allApps.find((app) => app.selected)
  return open === undefined || open.hosted ? { kind: 'mark' } : { kind: 'app', app: open }
}

export type ShellRowId = 'me' | 'general-settings'

/**
 * The sheet's rows, top to bottom (planning#1223). The user and the server are ONE row (`me`: avatar, "user · role", the
 * server's name, the route; it opens that server's page in Settings, where the account lives): the phone's sheet follows it
 * with General settings, the rail's account menu holds the merged row alone because the rail already has the General settings
 * button. Settings holds the account, the servers (switch, add, sign out, remove) and the launch choice (planning#1118):
 * these rows only lead there.
 */
export function shellRows(kind: ShellSheetKind = 'account'): readonly ShellRowId[] {
  return kind === 'full' ? ['me', 'general-settings'] : ['me']
}

/** Only the phone's sheet holds the Activity centre: on a wide window it is the rail's own button. */
export function sheetHasActivity(kind: ShellSheetKind): boolean {
  return kind === 'full'
}

/** Only the phone's sheet holds the apps: on a wide window they are in the rail. */
export function sheetHasApps(kind: ShellSheetKind): boolean {
  return kind === 'full'
}
