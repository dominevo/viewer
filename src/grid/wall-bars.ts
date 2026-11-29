/**
 * wall-bars — what the wall does about the system bars, and what it then no
 * longer subtracts from its box (planning#797).
 *
 * The wall is immersive: the system status bar is HIDDEN while the page is the
 * visible screen, on Android and iOS alike. A hidden bar takes no room, so its
 * safe-area inset must not shrink the wall either — the old seed subtracted
 * `insets.top` / `insets.bottom` from a root that is full-bleed anyway, which
 * made the first paint a size the layout then corrected.
 *
 * Hiding the Android NAVIGATION bar is native (`expo-navigation-bar`, phase 2)
 * and is not part of this change: until then it is VISIBLE on Android and its
 * inset must still be subtracted (`wallBottomBarHidden`). `onLayout` stays
 * authoritative for whatever the system leaves.
 *
 * Pure — no React, no I/O.
 */

/** What the status bar should be: hidden while the wall is the visible screen. */
export function wallStatusBarHidden(input: { readonly screenActive: boolean }): boolean {
  return input.screenActive
}

/** Whether the bottom system bar is out of the wall's way. Android draws a
 *  navigation bar nothing hides yet; iOS and the web have none (the home
 *  indicator floats over a full-bleed root). */
export function wallBottomBarHidden(os: string): boolean {
  return os !== 'android'
}

export interface SystemBarsHidden {
  readonly top: boolean
  readonly bottom: boolean
}

export interface WallSeedInput {
  readonly width: number
  readonly height: number
  readonly insets: { readonly top: number; readonly bottom: number }
  /** An edge whose bar is hidden gives no room back to subtract. */
  readonly hidden: SystemBarsHidden
}

/** The first-paint box of the wall, before `onLayout` refines it. */
export function wallSeedBox(input: WallSeedInput): { readonly width: number; readonly height: number } {
  const top = input.hidden.top ? 0 : input.insets.top
  const bottom = input.hidden.bottom ? 0 : input.insets.bottom
  return { width: input.width, height: Math.max(0, input.height - top - bottom) }
}

/** The slice of `react-native`'s `StatusBar` the wall drives. */
export interface StatusBarApi {
  readonly setHidden: (hidden: boolean, animation?: 'none' | 'fade' | 'slide') => void
}

/**
 * Hide the bar now and hand back the undo. The restore is unconditional: the
 * wall is a pushed screen, and what is under it (the tabs) draws its bar.
 */
export function hideStatusBar(api: StatusBarApi): () => void {
  api.setHidden(true, 'none')
  return () => api.setHidden(false, 'none')
}
