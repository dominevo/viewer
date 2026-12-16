/**
 * Mirrors the phone's own device icon picks into the app group for the notification's control chips (planning#1297).
 *
 * The chip draws the hub's `ik`, unless the phone chose another icon for that device in the camera's linked-devices
 * panel (`CameraAccessoryPrefs.byId[deviceId].icon`): the same precedence as `resolveAccessoryIconKey`, where the
 * local pick wins. The extension cannot read the app's camera-prefs store, so the picks are written whole
 * (camera id -> device id -> key) each time they change. Camera and device ids are per hub, so the picks are written
 * under the hub key the registration slots use and the extension reads the slice of the hub that sent the push. The
 * store is scoped to the connected hub; a hub switch writes the new hub's slice.
 */
import type { ControlIconPicks } from 'dominevo-push-kit'
import type { AppCameraPrefs } from '../store/camera-prefs-store.js'
import { log } from '../lib/logger.js'
import { useCameraPrefsStore } from '../store/camera-prefs-store.js'

/** Camera id -> device id -> icon key, only where a pick exists. */
export function controlIconPicks(prefs: AppCameraPrefs): ControlIconPicks {
  const out: Record<string, Record<string, string>> = {}
  for (const [cameraId, pref] of Object.entries(prefs.byId)) {
    const devices: Record<string, string> = {}
    for (const [deviceId, custom] of Object.entries(pref.accessories?.byId ?? {})) {
      if (custom.icon !== undefined) devices[deviceId] = custom.icon
    }
    if (Object.keys(devices).length > 0) out[cameraId] = devices
  }
  return out
}

export interface ControlIconMirrorDeps {
  readonly write: (hubKey: string, picks: ControlIconPicks) => Promise<void>
}

/** What was last written (hub + picks), so an unchanged state writes nothing. Null: nothing is known to be written. */
let written: string | null = null

/** The native side dropped the picks (sign-out, hub removal): the next change of the prefs writes them again. */
export function forgetWrittenControlIcons(): void {
  written = null
}

/** Writes the picks now and on every change of them; returns the unsubscribe. */
export function startControlIconMirror(deps: ControlIconMirrorDeps): () => void {
  written = null
  const sync = (): void => {
    const state = useCameraPrefsStore.getState()
    if (!state.hydrated || state.serverId === null) return
    const hubKey = state.serverId
    const picks = controlIconPicks(state.prefs)
    const signature = JSON.stringify([hubKey, picks])
    if (signature === written) return
    written = signature
    void deps.write(hubKey, picks).catch((error: unknown) => {
      // Forgotten, so the next hydrate or change of the prefs tries again.
      if (written === signature) written = null
      log.warn('notifications', 'control icon picks not written for the notification', { // i18n-ok: log detail
        error: error instanceof Error ? error.message : String(error),
      })
    })
  }
  sync()
  return useCameraPrefsStore.subscribe(sync)
}
