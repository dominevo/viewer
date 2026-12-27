/**
 * plugin-nav-memory — the shape of where an rn-plugin app was, and what of it may come back.
 *
 * The shell mounts ONE plugin frame in one slot (#915); switching app unmounts it, and the plugin's
 * NavigationContainer is built from the entry path at mount, so coming back landed on the app's home.
 * The host hands the plugin its `@react-navigation/native` (`host-modules.ts`), so the container the
 * plugin renders is the one in `remembering-navigation.tsx`: it hands every state change to the shell's
 * memory (`apps/place-memory.ts`, on this device, per hub and person) and starts from the remembered state
 * on the next mount. Nothing stays mounted while another app is open, except ONE frame an app asked to keep
 * (`useKitKeepFrame`, `apps/kept-frame-model.ts`): that one keeps its whole state and only falls back to
 * the memory once it is released.
 *
 * A route can say "do not bring me back" (`useNonRestorableRoute`, or a `Video` mounted in it): the
 * screen that starts playback on its own must not restart when the operator returns. Those routes
 * are cut out of the state, at any depth, when it is recalled and before it is written. One that comes back all the same,
 * because the app was ended before the screen could say so, is closed before it plays.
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

/** Every route of `state`, at any depth. */
export function routesOf(state: StoredState): readonly StoredRoute[] {
  return state.routes.flatMap((route) => [route, ...(route.state === undefined ? [] : routesOf(route.state))])
}

/** `state` with `key` on its routes of this name that have none: what a link opened is stored before the router names its routes. */
export function withRouteKey(state: StoredState, name: string, key: string): StoredState {
  return {
    ...state,
    routes: state.routes.map((route) => ({
      ...route,
      ...(route.key === undefined && route.name === name ? { key } : {}),
      ...(route.state === undefined ? {} : { state: withRouteKey(route.state, name, key) }),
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
