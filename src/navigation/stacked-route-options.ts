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
