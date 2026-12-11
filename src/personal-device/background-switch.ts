/**
 * The "Position with the app closed" switch (planning#1120): the only place the app asks the OS for "Always".
 *
 * Turning it on asks; turning it off never touches the OS grant (the operator can revoke it in the phone's
 * Settings), it only stops the work. The choice is stored even when the OS answers less than "Always": the
 * explanation card sends the operator to the phone's Settings and the delivery starts the moment the grant is there.
 */
import type { LocationPermissionState } from './permission-state.js'

export interface BackgroundSwitchDeps {
  readonly request: (wantAlways: boolean) => Promise<LocationPermissionState>
  readonly patch: (patch: { readonly backgroundLocation: boolean }) => Promise<unknown>
  readonly sync: () => Promise<unknown>
}

export async function setBackgroundLocation(deps: BackgroundSwitchDeps, on: boolean): Promise<LocationPermissionState | null> {
  const state = on ? await deps.request(true) : null
  await deps.patch({ backgroundLocation: on })
  await deps.sync()
  return state
}
