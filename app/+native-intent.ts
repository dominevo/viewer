// A link that opens the app (universal link, app link, notification tap, a design widget's tap), cold or warm. A link
// into the Viewer's own routes takes the screen from the framed app the operator used last (#1013).
import { incomingLinkPath, systemLinkRoute } from '../src/apps/incoming-link'
import { useAppStore } from '../src/apps/app-store'

export function redirectSystemPath({ path }: { path: string; initial: boolean }): string {
  const route = systemLinkRoute(path)
  useAppStore.getState().applyIncomingLink(incomingLinkPath(route))
  return route
}
