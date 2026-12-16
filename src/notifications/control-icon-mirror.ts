/**
 * Mirrors the phone's own device icon picks into the app group for the notification's control chips (planning#1297).
 *
 * The chip draws the hub's `ik`, unless the phone chose another icon for that device in the camera's linked-devices
 * panel (`CameraAccessoryPrefs.byId[deviceId].icon`): the same precedence as `resolveAccessoryIconKey`, where the
 * local pick wins. The extension cannot read the app's camera-prefs store, so the picks are written whole
 * (camera id -> device id -> key) each time they change. The store is scoped to the connected hub; a hub switch
 * rewrites the snapshot.
 */
import type { ControlIconPicks } from 'dominevo-push-kit'
import type { AppCameraPrefs } from '../store/camera-prefs-store.js'
import { useCameraPrefsStore } from '../store/camera-prefs-store.js'

/** Camera id -> device id -> icon key, only where a pick exists. */
export function controlIconPicks(prefs: AppCameraPrefs): ControlIconPicks {
  const out: Record<string, Record<string, string>> = {}
  for (const [cameraId, pref] of Object.entries(prefs.byId)) {
    const devices: Record<string, string> = {}
    for (const [deviceId, custom] of Object.entries(pref.accessories?.byId ?? {})) {
      if (custom.icon !== undefined && custom.icon !== '') devices[deviceId] = custom.icon
    }
    if (Object.keys(devices).length > 0) out[cameraId] = devices
  }
  return out
}

export interface ControlIconMirrorDeps {
  readonly write: (picks: ControlIconPicks) => Promise<void>
}

/** Writes the picks now and on every change of them; returns the unsubscribe. */
export function startControlIconMirror(deps: ControlIconMirrorDeps): () => void {
  let written: string | null = null
  const sync = (): void => {
    const state = useCameraPrefsStore.getState()
    if (!state.hydrated) return
    const picks = controlIconPicks(state.prefs)
    const signature = JSON.stringify(picks)
    if (signature === written) return
    written = signature
    void deps.write(picks).catch(() => {
      // a binary without the module, or the web: nothing to mirror for
      written = null
    })
  }
  sync()
  return useCameraPrefsStore.subscribe(sync)
}
