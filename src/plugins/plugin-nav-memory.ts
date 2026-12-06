/**
 * plugin-nav-memory — where an rn-plugin app was, kept in memory for the session.
 *
 * The shell mounts ONE plugin frame in one slot (#915); switching app unmounts it, and the plugin's
 * NavigationContainer is built from the entry path at mount, so coming back landed on the app's home.
 * The host hands the plugin its `@react-navigation/native` (`host-modules.ts`), so the container the
 * plugin renders is the one in `remembering-navigation.tsx`: it stores every state change here and
 * starts from the stored state on the next mount. Nothing stays mounted while another app is open.
 */
import type { InitialState, NavigationState } from '@react-navigation/native'

/** What a container accepts as `initialState`. */
export type PluginNavState = InitialState

/**
 * A full state from `onStateChange` is a valid `initialState` at runtime; the typings only disagree on
 * the `stale` flag. The one boundary where the host stores it.
 */
export function asInitialState(state: NavigationState): PluginNavState {
  return state as unknown as PluginNavState
}

/** Routes that start something on mount: coming back to the app must not resume them by itself. */
const TRANSIENT_ROUTES: ReadonlySet<string> = new Set(['Play'])

const memory = new Map<string, PluginNavState>()

export function pluginNavKey(hubId: string, appId: string): string {
  return `${hubId}|${appId}`
}

/** The state to reopen on: the stored one without trailing routes that would start playback. */
export function restorableNavState(state: PluginNavState): PluginNavState | undefined {
  const routes = state.routes.filter((route) => !TRANSIENT_ROUTES.has(route.name))
  if (routes.length === 0) return undefined
  if (routes.length === state.routes.length) return state
  return { ...state, routes, index: routes.length - 1 }
}

export function rememberNavState(key: string, state: PluginNavState | undefined): void {
  if (state === undefined) memory.delete(key)
  else memory.set(key, state)
}

export function recalledNavState(key: string): PluginNavState | undefined {
  const stored = memory.get(key)
  return stored === undefined ? undefined : restorableNavState(stored)
}

export function forgetNavState(key: string): void {
  memory.delete(key)
}
