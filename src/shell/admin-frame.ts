/**
 * Admin frame — the viewer embedded in the admin UI (planning#1055). The admin UI frames the web
 * viewer, same origin, at `/viewer/dominevo/cameras?frame=admin` and wants ONLY the camera viewer:
 * no drawer, no app rail, no web-app strip, no hub switch, no sign-out (the admin owns the session).
 *
 * The flag is read from the URL once and kept in `sessionStorage`, so in-app navigation (which drops
 * the query) keeps the mode. Any value other than `admin` is ignored — it neither sets nor clears
 * the flag. Native never frames: always false.
 */
import { Platform } from 'react-native'

export const ADMIN_FRAME_PARAM = 'frame'
export const ADMIN_FRAME_VALUE = 'admin'
export const ADMIN_FRAME_STORAGE_KEY = 'v2.adminFrame'

export interface AdminFrameStorage {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

export interface AdminFrameEnv {
  /** `window.location.search`, or '' */
  readonly search: string
  /** `window.sessionStorage`, or null when the browser refuses it. */
  readonly storage: AdminFrameStorage | null
}

/** Pure core: the URL asks for the mode, or storage remembers it. Never throws. */
export function resolveAdminFrame(env: AdminFrameEnv): boolean {
  let asked = false
  try {
    asked = new URLSearchParams(env.search).get(ADMIN_FRAME_PARAM) === ADMIN_FRAME_VALUE
  } catch {
    asked = false
  }
  if (asked) {
    try {
      env.storage?.setItem(ADMIN_FRAME_STORAGE_KEY, '1')
    } catch {
      /* storage blocked — the URL alone carries this page load */
    }
    return true
  }
  try {
    return env.storage?.getItem(ADMIN_FRAME_STORAGE_KEY) === '1'
  } catch {
    return false
  }
}

function browserStorage(): AdminFrameStorage | null {
  try {
    return window.sessionStorage
  } catch {
    return null
  }
}

/** Whether this page is the viewer framed by the admin UI. Web only; native is never framed. */
export function isAdminFrame(): boolean {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return false
  let search = ''
  try {
    search = window.location.search
  } catch {
    search = ''
  }
  return resolveAdminFrame({ search, storage: browserStorage() })
}
