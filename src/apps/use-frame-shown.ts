/**
 * use-frame-shown — is the framed app the focused screen? Not while a page of the shell is pushed over it (planning#1267),
 * nor while it stands aside for a page of the Viewer (planning#1691): the frame stays mounted and stops answering Back, which
 * that page owns.
 */
import { usePathname } from 'expo-router'

import { isShellScreenPath } from './native-route.js'
import { useViewerVisited } from './use-viewer-visit.js'

export function useFrameShown(): boolean {
  const visited = useViewerVisited()
  return !isShellScreenPath(usePathname()) && !visited
}
