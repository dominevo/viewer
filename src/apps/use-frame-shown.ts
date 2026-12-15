/**
 * use-frame-shown — is the framed web app on screen, or hidden under a shell page (planning#1267).
 * A hidden frame stays mounted but answers no Back: the shell page on top does.
 */
import { usePathname } from 'expo-router'

import { isShellScreenPath } from './native-route.js'

export function useFrameShown(): boolean {
  return !isShellScreenPath(usePathname())
}
