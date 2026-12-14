/**
 * shell-return — when does "back" reopen the sheet it left (planning#1223), pure.
 *
 * A sheet row closes the sheet and pushes Settings. The shell remembers which sheet (`app-store` `shellReturn`) and the
 * Settings screen that took the push owns that memory; popping THAT screen — toolbar back, Android back, an iOS swipe —
 * reopens the sheet. Screens Settings pushes itself (a page on the phone) share the route but never owned the return, and
 * going somewhere else entirely forgets it.
 */
import { SETTINGS_PATH } from '../screens/settings/settings-pages.js'

/** A Settings screen lost focus: the return survives only while the route still is Settings (a page pushed over it). */
export function blurForgetsShellReturn(pathname: string): boolean {
  return pathname !== SETTINGS_PATH && !pathname.startsWith(`${SETTINGS_PATH}/`)
}
