/**
 * stream-nav-bar — whether the Viewer's bottom bar stays on screen while a
 * single camera is open, and what that costs the column underneath.
 *
 * The camera detail is a STACK route pushed OVER the tabs, and it paints
 * opaque, so the tab navigator's bar is simply covered. `stream.navBarOnStream`
 * mounts the SAME bottom bar the tab navigator would have drawn, at every
 * width: the shell rail is the app switcher, not the Viewer's navigation, so a
 * wide window needs the bar here exactly as a phone does.
 *
 * `fill` keeps its meaning untouched: an explicit fullscreen, and a phone in
 * landscape, own the whole window.
 *
 * Pure — no React. The bar itself is `navigation/BottomNavBar.tsx` and its
 * height is `navigation/bottom-nav-metrics.ts`.
 */

export interface StreamNavBarInput {
  /** `settings.stream.navBarOnStream`. OFF by default — today's behaviour. */
  readonly enabled: boolean
  /** The picture owns the window (explicit fullscreen, or a phone in landscape). */
  readonly fill: boolean
}

/** Does the single-stream screen draw the bottom navigation bar? */
export function shouldShowStreamNavBar({ enabled, fill }: StreamNavBarInput): boolean {
  return enabled && !fill
}

export interface StreamColumnHeightInput {
  /** `useViewportSize().height`. */
  readonly windowHeight: number
  /** `bottomNavFootprint(...)` — 0 whenever the bar is not drawn. */
  readonly navBarFootprint: number
}

/**
 * The vertical space the camera-detail COLUMN actually has.
 *
 * This exists because `computeWideDetailSizes` caps the picture at
 * `STREAM_MAX_HEIGHT_FRACTION` of a viewport height, and everything below the
 * picture — today the camera shelf — lives on the remainder. Handing it the raw
 * window height ASSUMES the column owns the whole window; the moment anything
 * else is drawn under it, the shelf is squeezed by exactly the amount nobody
 * subtracted.
 *
 * With today's breakpoints the bar and the shelf cannot appear together (proved
 * by value in `stream-nav-bar.spec.ts`), so this subtracts zero in every shipped
 * state. It is written anyway because "they cannot coexist" is a property of two
 * breakpoint tables that are tuned by the operator, not a law — and the
 * failure it prevents is silent: a shelf that is short by 64pt looks like a
 * shelf.
 *
 * A degenerate result falls back to the window rather than to nothing, the same
 * way `resolveContainerWidth` does: sizing a picture against 0 is worse than
 * sizing it against a slightly generous number.
 */
export function streamColumnHeight({
  windowHeight,
  navBarFootprint,
}: StreamColumnHeightInput): number {
  const left = windowHeight - navBarFootprint
  return left > 0 ? left : Math.max(0, windowHeight)
}
