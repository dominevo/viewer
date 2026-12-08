/**
 * Admin frame — the viewer embedded in the admin UI (planning#1055). The admin UI frames the web
 * viewer, same origin, at `/viewer/dominevo/cameras?frame=admin` and wants ONLY the camera viewer:
 * no drawer, no app rail, no web-app strip, no hub switch, no sign-out (the admin owns the session).
 *
 * The mode holds only while the page is actually FRAMED and was opened with `?frame=admin`. It is
 * decided once at module load (boot) and kept in memory (in-app navigation is client-side, so memory survives it
 * while the query does not). Nothing is stored: the frame is same-origin with the admin tab, so any
 * storage would leak the mode into a plain viewer opened later in that tab. Any other value of the
 * param is ignored. Native never frames: always false.
 */
import { Platform } from 'react-native'

export const ADMIN_FRAME_PARAM = 'frame'
export const ADMIN_FRAME_VALUE = 'admin'

export interface AdminFrameEnv {
  /** `window.location.search`, or '' */
  readonly search: string
  /** The page lives inside another window's frame. */
  readonly framed: boolean
}

/** Pure core: framed AND asked for by the URL. Never throws. */
export function resolveAdminFrame(env: AdminFrameEnv): boolean {
  if (!env.framed) return false
  try {
    return new URLSearchParams(env.search).get(ADMIN_FRAME_PARAM) === ADMIN_FRAME_VALUE
  } catch {
    return false
  }
}

/** Framed = this window is not the top one; a top window that refuses access is another origin's, so framed. */
function isFramed(): boolean {
  try {
    return window.self !== window.top
  } catch {
    return true
  }
}

function readNow(): boolean {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return false
  let search = ''
  try {
    search = window.location.search
  } catch {
    search = ''
  }
  return resolveAdminFrame({ search, framed: isFramed() })
}

/**
 * Decided when this module is first imported — the root layout imports it before any route renders —
 * because the first redirect (`<Redirect href="/" />` of an unauthenticated cold load) drops the query.
 */
let decided: boolean = readNow()

/** Whether this page is the viewer framed by the admin UI. Web only; decided at boot, held in memory. */
export function isAdminFrame(): boolean {
  return decided
}

/** Test seam: force the decision (`null` re-reads the page, as a fresh boot would). */
export function setAdminFrameForTest(value: boolean | null): void {
  decided = value ?? readNow()
}
