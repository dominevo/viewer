/**
 * What each screen asks of the status bar, as native-stack screen options.
 *
 * Apps built with the iOS 27 SDK get NO-OP app-level status-bar setters
 * (`UIApplication setStatusBarHidden/Style`, see `RCTStatusBarManager.mm`), and
 * those are what React Native's `<StatusBar>` calls while Info.plist says
 * `UIViewControllerBasedStatusBarAppearance = NO`. The app now opts into
 * view-controller-based appearance (`app.config.ts`), where the
 * react-native-screens screen controller decides: `statusBarHidden`,
 * `statusBarStyle` and `statusBarAnimation` on the screen options. The
 * `<StatusBar>` component stays for Android, which still honours it.
 *
 * `statusBarStyle` is the FOREGROUND (`'light'` = white text), like expo's.
 *
 * Pure — no React, no I/O.
 */

export type StatusBarForeground = 'light' | 'dark'

export interface StatusBarScreenOptions {
  readonly statusBarHidden: boolean
  readonly statusBarStyle: StatusBarForeground
  readonly statusBarAnimation: 'none'
}

/** Foreground that stays legible over the themed background: the inverse of it. */
export function themeStatusBarStyle(mode: 'light' | 'dark'): StatusBarForeground {
  return mode === 'dark' ? 'light' : 'dark'
}

/** The video wall: full-bleed black, bar hidden. */
export const WALL_STATUS_BAR: StatusBarScreenOptions = {
  statusBarHidden: true,
  statusBarStyle: 'light',
  statusBarAnimation: 'none',
}

/** Camera detail: hidden in fill mode (over black video, light text), else the theme. */
export function detailStatusBar(input: { readonly fill: boolean; readonly mode: 'light' | 'dark' }): StatusBarScreenOptions {
  return {
    statusBarHidden: input.fill,
    statusBarStyle: input.fill ? 'light' : themeStatusBarStyle(input.mode),
    statusBarAnimation: 'none',
  }
}
