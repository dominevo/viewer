/**
 * app-store — which app is on screen, the last one used and what to open at
 * launch.
 *
 * The last app and the launch preference are DEVICE settings (they describe
 * this install's habits, not the account), written under one key. What is on
 * screen right now lives in memory only.
 */
import { create } from 'zustand'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { noteLinkOpened } from './launch-acts.js'
import { framedAppAfterIncomingLink, opensViewerRoute } from './incoming-link.js'
import { log } from '../lib/logger.js'
import {
  DEFAULT_APP,
  DEFAULT_LAUNCH_PREFERENCE,
  parseAppId,
  parseLaunchPreference,
  type AppId,
  type LastAppByServer,
  type LaunchPreference,
} from './app-launch.js'

export const APP_SWITCHER_STORAGE_KEY = '@dominevo/v2/app-switcher'

/** What fills the screen: one app (`null` = the app the shell hosts itself). */
export interface ActiveApp {
  readonly appId: AppId
}

/**
 * Which shell sheet is open. `account` (the rail's avatar): who is signed in and the account rows.
 * `full` (the phone's avatar): the same, preceded by the apps and General settings.
 */
export type ShellSheetKind = 'account' | 'full'

/**
 * Where the shell sheet sent the user (planning#1223): the sheet it came from, and the Settings screen that took it over
 * (`owner`, `null` until one claims it). Popping that screen reopens the sheet; any other navigation clears it.
 */
export interface ShellReturn {
  readonly kind: ShellSheetKind
  readonly owner: string | null
}

/**
 * A framed app opened a page of the Viewer (planning#1691): it stays the active app and steps aside while such a page is up.
 * The visit outlives a page: another camera REPLACES it, and the old page goes just before the new one says it is there.
 */
export interface ViewerVisit {
  readonly appId: string
  /** The pages that are mounted, opened since the visit began. */
  readonly pages: readonly string[]
  /** One of them was up: with none left the visit is over. Before, the first one is still on its way. */
  readonly opened: boolean
}

export interface PersistedAppSwitcher {
  readonly lastApp: AppId
  readonly launchPreference: LaunchPreference
  /** The last app used on each server, by server id (a switch reopens it). */
  readonly lastAppByServer: LastAppByServer
}

export const APP_SWITCHER_DEFAULTS: PersistedAppSwitcher = Object.freeze({
  lastApp: DEFAULT_APP,
  launchPreference: DEFAULT_LAUNCH_PREFERENCE,
  lastAppByServer: Object.freeze({}),
})

function parseLastAppByServer(raw: unknown): LastAppByServer {
  if (typeof raw !== 'object' || raw === null) return APP_SWITCHER_DEFAULTS.lastAppByServer
  const out: Record<string, AppId> = {}
  for (const [serverId, value] of Object.entries(raw)) out[serverId] = parseAppId(value)
  return out
}

/** Parse the persisted JSON field by field. Never throws. */
export function parseAppSwitcher(raw: string | null): PersistedAppSwitcher {
  if (!raw) return APP_SWITCHER_DEFAULTS
  try {
    const data: unknown = JSON.parse(raw)
    if (typeof data !== 'object' || data === null) return APP_SWITCHER_DEFAULTS
    return {
      lastApp: parseAppId('lastApp' in data ? data.lastApp : undefined),
      launchPreference: parseLaunchPreference('launchPreference' in data ? data.launchPreference : undefined),
      lastAppByServer: parseLastAppByServer('lastAppByServer' in data ? data.lastAppByServer : undefined),
    }
  } catch {
    return APP_SWITCHER_DEFAULTS
  }
}

function persist(doc: PersistedAppSwitcher): void {
  void AsyncStorage.setItem(APP_SWITCHER_STORAGE_KEY, JSON.stringify(doc)).catch((e: unknown) => {
    log.error('apps', 'app-switcher persist failed', { error: e instanceof Error ? e.message : String(e) })
  })
}

interface AppSwitcherState extends PersistedAppSwitcher {
  readonly hydrated: boolean
  /** The app on screen. The hosted one until the launch resolution is spent. */
  readonly active: ActiveApp
  /** A path the next embedded app should open on (a search result), spent once it says `ready`. */
  readonly entryPath: string | null
  /** Counts every `open`: two opens with the same entry path are two navigations, which the entry path alone cannot tell. */
  readonly launchSeq: number
  /** True once the launch resolution decided what opens first. */
  readonly launchSettled: boolean
  /** True once the launch has also made its own navigation (the route of an app, the section of the Viewer), or has none to make. */
  readonly launchRouted: boolean
  /** The saved server this session talks to; `open` files the app under it. */
  readonly serverId: string | null
  /** Set by a server switch: the app that was on screen, which the new server keeps when it offers it. */
  readonly carried: { readonly appId: AppId } | null
  /** The shell sheet on screen, or `null`. */
  readonly shellSheet: ShellSheetKind | null
  /** Where a sheet row's navigation came from, so popping Settings reopens that sheet. */
  readonly shellReturn: ShellReturn | null
  /** The Viewer page the framed app opened, or `null`. */
  readonly viewerVisit: ViewerVisit | null
  /** The server being switched to, while `switchServer` runs: a full-page loader names it. */
  readonly serverSwitch: { readonly name: string } | null
  /** A screen owns the whole window (fullscreen camera, grid wall): the shell rail steps aside. */
  /** Ids of the FOCUSED screens that own the whole window; the rail steps aside while any exists. */
  readonly immersiveOwners: readonly string[]
  /** The path the embedded app last reported, to tick its nav item. */
  readonly framePath: string | null
  /** The app whose failure screen is up; `switchServer` neither files nor carries it. */
  readonly failedApp: AppId
  hydrate: () => Promise<void>
  /** Show an app; it becomes the one remembered. */
  open: (app: ActiveApp, entryPath?: string) => void
  /** Remember an app as the last used without putting it on screen (a native-route app is on screen by its route). */
  remember: (appId: AppId) => void
  /** Spend the launch resolution once (does not touch the remembered app). */
  settleLaunch: (app: AppId) => void
  /** The navigation of the launch is on screen: from here a page can be opened over it. */
  markLaunchRouted: () => void
  /** A link opened the app at `path`: a Viewer route takes the screen from a framed app (and from the launch restore). */
  applyIncomingLink: (path: string) => void
  /** The Viewer route a replayed (stashed) link opened; the next session reset keeps the launch settled on it. */
  readonly replayedLink: string | null
  /** The auth gate replayed a stashed link after sign-in: apply it now AND across the first-connect reset. */
  replayIncomingLink: (path: string) => void
  setLaunchPreference: (preference: LaunchPreference) => void
  /** The session's server became known (first connect). Not a switch. */
  setServerId: (serverId: string | null) => void
  /**
   * The session moved to another server: remember the app that was on screen under
   * the old one, carry it to the new one, and let the launch resolution pick.
   */
  switchServer: (toServerId: string) => void
  /** The app on screen is showing its failure screen (or recovered): a failed app is never filed or carried. */
  setFailedApp: (appId: AppId | null) => void
  openShellSheet: (kind: ShellSheetKind) => void
  closeShellSheet: () => void
  /** A sheet row navigates away: remember which sheet it was. */
  recordShellReturn: (kind: ShellSheetKind) => void
  /** The Settings screen that opened from the sheet takes the return; a second screen finds it taken. */
  claimShellReturn: (owner: string) => void
  /** `owner` was popped: the sheet to reopen when it held the return (the return is spent either way), else `null`. */
  popShellReturn: (owner: string) => ShellSheetKind | null
  /** Any other navigation: nothing to return to. */
  clearShellReturn: () => void
  /** A framed app is about to open a page of the Viewer. */
  beginViewerVisit: (appId: string) => void
  /** A page an app may open is up; without a visit it does nothing. */
  joinViewerVisit: (page: string) => void
  /** That page is gone. The visit stays until {@link settleViewerVisit}: another page may be taking its place. */
  quitViewerVisit: (page: string) => void
  /** Called once a change of pages is complete: with no page left the app is on screen again. */
  settleViewerVisit: () => void
  /** The person chose a place of the Viewer from the page an app opened: the Viewer is the app now, and only Back would have returned. */
  leaveVisitForViewer: () => void
  setServerSwitch: (target: { readonly name: string } | null) => void
  claimImmersive: (owner: string) => void
  releaseImmersive: (owner: string) => void
  setFramePath: (path: string | null) => void
  /** The embedded app took the path it was asked to open on. */
  clearEntryPath: () => void
  /**
   * Sign-out / server switch: leave the embedded app, close the shell sheet and
   * let the next session resolve its own launch app. The remembered app and the
   * launch preference are this device's and stay.
   */
  resetSession: () => void
}

export const useAppStore = create<AppSwitcherState>((set, get) => ({
  ...APP_SWITCHER_DEFAULTS,
  hydrated: false,
  active: { appId: DEFAULT_APP },
  entryPath: null,
  launchSeq: 0,
  launchSettled: false,
  launchRouted: false,
  serverId: null,
  carried: null,
  shellSheet: null,
  shellReturn: null,
  viewerVisit: null,
  serverSwitch: null,
  immersiveOwners: [],
  framePath: null,
  failedApp: null,
  hydrate: async () => {
    if (get().hydrated) return
    let raw: string | null = null
    try {
      raw = await AsyncStorage.getItem(APP_SWITCHER_STORAGE_KEY)
    } catch (e) {
      log.error('apps', 'app-switcher read failed', { error: e instanceof Error ? e.message : String(e) })
    }
    set({ ...parseAppSwitcher(raw), hydrated: true })
  },
  open: (app, entryPath) => {
    const { serverId, lastAppByServer, launchPreference } = get()
    const byServer = serverId === null ? lastAppByServer : { ...lastAppByServer, [serverId]: app.appId }
    set({ active: app, lastApp: app.appId, lastAppByServer: byServer, failedApp: null, shellSheet: null, shellReturn: null, viewerVisit: null, entryPath: entryPath ?? null, launchSeq: get().launchSeq + 1, framePath: null })
    persist({ lastApp: app.appId, launchPreference, lastAppByServer: byServer })
  },
  remember: (appId) => {
    const { serverId, lastAppByServer, launchPreference, lastApp } = get()
    if (lastApp === appId) return
    const byServer = serverId === null ? lastAppByServer : { ...lastAppByServer, [serverId]: appId }
    set({ lastApp: appId, lastAppByServer: byServer })
    persist({ lastApp: appId, launchPreference, lastAppByServer: byServer })
  },
  settleLaunch: (app) => {
    if (get().launchSettled) return
    set({ active: { appId: app }, launchSettled: true, carried: null })
  },
  markLaunchRouted: () => set({ launchRouted: true }),
  applyIncomingLink: (path) => {
    if (!opensViewerRoute(path)) return
    noteLinkOpened()
    const { launchSettled, active, open } = get()
    if (!launchSettled) get().settleLaunch(null)
    else if (framedAppAfterIncomingLink({ storeAppId: active.appId, path }) !== active.appId) open({ appId: null })
  },
  replayedLink: null,
  replayIncomingLink: (path) => {
    get().applyIncomingLink(path)
    if (opensViewerRoute(path)) set({ replayedLink: path })
  },
  setLaunchPreference: (launchPreference) => {
    set({ launchPreference })
    persist({ lastApp: get().lastApp, launchPreference, lastAppByServer: get().lastAppByServer })
  },
  setServerId: (serverId) => set({ serverId }),
  setFailedApp: (failedApp) => set({ failedApp }),
  switchServer: (toServerId) => {
    const { serverId, active, lastApp, launchPreference, lastAppByServer, failedApp } = get()
    const shown = active.appId === failedApp ? null : active.appId
    const byServer = serverId === null ? lastAppByServer : { ...lastAppByServer, [serverId]: shown }
    set({
      serverId: toServerId,
      lastAppByServer: byServer,
      failedApp: null,
      carried: { appId: shown },
      active: { appId: DEFAULT_APP },
      entryPath: null,
      framePath: null,
      launchSettled: false,
      launchRouted: false,
      shellSheet: null,
      shellReturn: null,
      viewerVisit: null,
    })
    persist({ lastApp, launchPreference, lastAppByServer: byServer })
  },
  openShellSheet: (shellSheet) => set({ shellSheet }),
  closeShellSheet: () => set({ shellSheet: null }),
  recordShellReturn: (kind) => set({ shellReturn: { kind, owner: null } }),
  claimShellReturn: (owner) => set((s) => (s.shellReturn === null || s.shellReturn.owner !== null ? s : { shellReturn: { ...s.shellReturn, owner } })),
  popShellReturn: (owner) => {
    const held = get().shellReturn
    if (held === null || held.owner !== owner) return null
    set({ shellReturn: null })
    return held.kind
  },
  clearShellReturn: () => set((s) => (s.shellReturn === null ? s : { shellReturn: null })),
  beginViewerVisit: (appId) => set((s) => (s.viewerVisit?.appId === appId ? s : { viewerVisit: { appId, pages: [], opened: false } })),
  joinViewerVisit: (page) => set((s) => (s.viewerVisit === null ? s : { viewerVisit: { ...s.viewerVisit, pages: [...s.viewerVisit.pages, page], opened: true } })),
  quitViewerVisit: (page) => set((s) => (s.viewerVisit?.pages.includes(page) === true ? { viewerVisit: { ...s.viewerVisit, pages: s.viewerVisit.pages.filter((p) => p !== page) } } : s)),
  settleViewerVisit: () => set((s) => (s.viewerVisit?.opened === true && s.viewerVisit.pages.length === 0 ? { viewerVisit: null } : s)),
  leaveVisitForViewer: () => {
    if (get().viewerVisit !== null) get().open({ appId: null })
  },
  setServerSwitch: (serverSwitch) => set({ serverSwitch }),
  claimImmersive: (owner) =>
    set((s) => (s.immersiveOwners.includes(owner) ? s : { immersiveOwners: [...s.immersiveOwners, owner] })),
  releaseImmersive: (owner) => set((s) => ({ immersiveOwners: s.immersiveOwners.filter((o) => o !== owner) })),
  setFramePath: (framePath) => set({ framePath }),
  clearEntryPath: () => set({ entryPath: null }),
  resetSession: () => {
    // A link replayed after sign-in is the launch's answer: the Viewer, not the last framed app.
    const replayed = get().replayedLink !== null
    set({
      active: { appId: replayed ? null : DEFAULT_APP },
      failedApp: null,
      entryPath: null,
      framePath: null,
      launchSettled: replayed,
      launchRouted: false,
      carried: null,
      shellSheet: null,
      shellReturn: null,
      viewerVisit: null,
      replayedLink: null,
    })
  },
}))
