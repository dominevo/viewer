/**
 * plugin-nav-memory — where an rn-plugin app was, kept in memory for the session.
 *
 * The shell mounts ONE plugin frame in one slot (#915); switching app unmounts it, and the plugin's
 * NavigationContainer is built from the entry path at mount, so coming back landed on the app's home.
 * The host hands the plugin its `@react-navigation/native` (`host-modules.ts`), so the container the
 * plugin renders is the one in `remembering-navigation.tsx`: it stores every state change here and
 * starts from the stored state on the next mount. Nothing stays mounted while another app is open,
 * except ONE frame an app asked to keep (`useKitKeepFrame`, `apps/kept-frame-model.ts`): that one keeps its
 * whole state and only falls back to this memory once it is released.
 *
 * A route can say "do not bring me back" (`useNonRestorableRoute`, or a `Video` mounted in it): the
 * screen that starts playback on its own must not restart when the operator returns. Those routes
 * are cut out of the stored state, at any depth, when it is recalled.
 */

export interface StoredRoute {
  readonly name: string
  readonly key?: string
  readonly params?: Readonly<object | undefined>
  readonly state?: StoredState
}

/** The plain shape the memory keeps; every `StoredState` is a valid `initialState` for a container. */
export interface StoredState {
  readonly index?: number
  readonly routes: StoredRoute[]
}

/** What every navigation state shape (full, partial, initial) has in common. */
export interface NavigationStateLike {
  readonly index?: number
  readonly routes: ReadonlyArray<{
    readonly name: string
    readonly key?: string
    readonly params?: Readonly<object | undefined>
    readonly state?: NavigationStateLike
  }>
}

/** Copy a state a container reported (full or partial) into the stored shape, nested states included. */
export function toStoredState(state: NavigationStateLike): StoredState {
  return {
    ...(state.index === undefined ? {} : { index: state.index }),
    routes: state.routes.map((route) => ({
      name: route.name,
      ...(route.key === undefined ? {} : { key: route.key }),
      ...(route.params === undefined ? {} : { params: route.params }),
      ...(route.state === undefined ? {} : { state: toStoredState(route.state) }),
    })),
  }
}

/**
 * `state` without the routes whose key is in `marked`, at any depth. The focus stays on the last kept
 * route of the original order up to the old focus (the first kept one when none precedes it). A state
 * left with no route is `undefined`; a route whose nested state empties keeps its place without it.
 */
export function pruneRoutes(state: StoredState, marked: ReadonlySet<string>): StoredState | undefined {
  const focus = state.index ?? state.routes.length - 1
  const kept: StoredRoute[] = []
  let newFocus = -1
  state.routes.forEach((route, at) => {
    if (route.key !== undefined && marked.has(route.key)) return
    const nested = route.state === undefined ? undefined : pruneRoutes(route.state, marked)
    const { state: _dropped, ...bare } = route
    kept.push(nested === undefined ? bare : { ...bare, state: nested })
    if (at <= focus) newFocus = kept.length - 1
  })
  if (kept.length === 0) return undefined
  return { ...state, routes: kept, index: Math.max(newFocus, 0) }
}

interface Remembered {
  state: StoredState | undefined
  readonly nonRestorable: Set<string>
}

const memory = new Map<string, Remembered>()

function entry(key: string): Remembered {
  const found = memory.get(key)
  if (found !== undefined) return found
  const created: Remembered = { state: undefined, nonRestorable: new Set() }
  memory.set(key, created)
  return created
}

/** A hub, an addon, an app and the entry's version: a new plugin version never reads an older one's routes. */
export function pluginNavKey(hubId: string, addonId: string, appId: string, version: string): string {
  return `${hubId}|${addonId}|${appId}|${version}`
}

export function rememberNavState(key: string, state: StoredState | undefined): void {
  entry(key).state = state
}

/** The route with `routeKey` must not be reopened: it is cut out of the state recalled later. */
export function markNonRestorable(key: string, routeKey: string): void {
  entry(key).nonRestorable.add(routeKey)
}

export function recalledNavState(key: string): StoredState | undefined {
  const found = memory.get(key)
  return found?.state === undefined ? undefined : pruneRoutes(found.state, found.nonRestorable)
}

export function forgetNavState(key: string): void {
  memory.delete(key)
}

/** Sign-out and a hub switch: nothing of the old session is kept. */
export function forgetAllNavState(): void {
  memory.clear()
}
