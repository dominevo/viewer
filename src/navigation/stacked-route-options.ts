/**
 * The native options of the Viewer's routes that are shown OVER the tabs, in one table the stack itself declares.
 *
 * They were set from inside each page (`<Stack.Screen options>`), which reaches the stack only AFTER the page's first
 * render. Until then the route has no presentation, and the native stack gives such a route the presentation `modal`
 * whenever the route below it is a modal of any kind. So a camera opened while another one was up (a link, a
 * notification, a camera restored at launch and then a link) was first a sheet of the SYSTEM, presented by the root
 * controller and not by the stack: its player was mounted again when the real options arrived, and on leaving the stack
 * dismissed only what it had presented itself. The sheet stayed on the screen as a picture of the page, over an app
 * that no longer had that page: nothing answered a touch (planning#1777).
 *
 * Declared on the stack, the options are there on the first render. A page of this stack never sets `presentation`
 * itself; a spec keeps that.
 */
export interface StackedRouteOptions {
  /** In the stack's own context, the screen below still drawn. */
  readonly presentation: 'containedTransparentModal'
  readonly animation: 'slide_from_right' | 'none'
  /** The page has its own ways out; the system's pull would leave the stack and the screen disagreeing. */
  readonly gestureEnabled: false
  readonly fullScreenGestureEnabled: false
  readonly contentStyle: { readonly backgroundColor: 'transparent' }
}

export type StackedRouteName = 'camera/[id]' | 'device/[id]' | 'grid/adhoc'

const OVER_THE_TABS = {
  presentation: 'containedTransparentModal',
  gestureEnabled: false,
  fullScreenGestureEnabled: false,
  contentStyle: { backgroundColor: 'transparent' },
} as const

export const STACKED_ROUTE_OPTIONS: Readonly<Record<StackedRouteName, StackedRouteOptions>> = {
  'camera/[id]': { ...OVER_THE_TABS, animation: 'slide_from_right' },
  // A device's card appears in place, over whatever is up.
  'device/[id]': { ...OVER_THE_TABS, animation: 'none' },
  'grid/adhoc': { ...OVER_THE_TABS, animation: 'slide_from_right' },
}

export function stackedRouteNames(): readonly StackedRouteName[] {
  return ['camera/[id]', 'device/[id]', 'grid/adhoc']
}

/** What the rule below reads of a stack: its routes, lowest first. */
export interface StackOfRoutes {
  readonly routes: readonly { readonly key: string; readonly name: string }[]
}

export interface PageOverStackedOptions extends Omit<StackedRouteOptions, 'contentStyle'> {
  /** The page is opaque: only the routes of the table let the one below show. */
  readonly contentStyle: { readonly backgroundColor: string }
}

const isStacked = (name: string): boolean => stackedRouteNames().some((stacked) => stacked === name)

/**
 * Is a route of the table under this one? Such a page would be given the system's `modal`, whatever page it is. On the
 * page's FIRST render the stack still answers with the state before it was opened: a route it does not name yet is the
 * one being put on top of all the others.
 */
export function isOverStackedRoute(state: StackOfRoutes, key: string): boolean {
  const at = state.routes.findIndex((route) => route.key === key)
  return (at === -1 ? state.routes : state.routes.slice(0, at)).some((route) => isStacked(route.name))
}

/**
 * The options of every OTHER page of the stack (an alert, the notification settings, an app, a rule): none, so it is
 * pushed as always, unless it was opened over a route of the table. Then it stays in the stack too, for the same
 * reason. What a page got is kept for as long as it lives: a new presentation on a page that is up mounts it again.
 */
export function createPageOptions(): (state: StackOfRoutes, key: string | undefined, background: string) => PageOverStackedOptions | null {
  const over = new Map<string, boolean>()
  return (state, key, background) => {
    if (key === undefined) return null
    const isOver = over.get(key) ?? isOverStackedRoute(state, key)
    over.set(key, isOver)
    return isOver ? { ...OVER_THE_TABS, animation: 'slide_from_right', contentStyle: { backgroundColor: background } } : null
  }
}
