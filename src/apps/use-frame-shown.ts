/**
 * use-frame-shown — is the framed app the focused screen, or is a page of the shell pushed over it (planning#1267)?
 * The frame stays mounted and drawn under that page; it only stops answering Back, which the page on top owns.
 */
import { usePathname } from 'expo-router'

import { isShellScreenPath } from './native-route.js'

export function useFrameShown(): boolean {
  return !isShellScreenPath(usePathname())
}
