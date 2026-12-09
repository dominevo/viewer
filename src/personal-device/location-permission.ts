/**
 * Location permission, read and asked through the optional location module.
 *
 * Asking is always the operator's tap on a screen that explained it first; nothing here prompts on its own.
 */
import { Linking } from 'react-native'
import { log } from '../lib/logger.js'
import { loadLocation } from './native.js'
import { snapshotFromResponses, type LocationPermissionSnapshot } from './permission-state.js'

/** `null` when the module is not in this binary. */
export async function readLocationSnapshot(): Promise<LocationPermissionSnapshot | null> {
  const Location = loadLocation()
  if (Location === null) return null
  try {
    const [foreground, background, services] = await Promise.all([
      Location.getForegroundPermissionsAsync(),
      Location.getBackgroundPermissionsAsync().catch(() => null),
      Location.hasServicesEnabledAsync().catch(() => true),
    ])
    return snapshotFromResponses(foreground, background, services)
  } catch (error: unknown) {
    log.warn('personal-device', 'location permission could not be read', { error: error instanceof Error ? error.message : String(error) })
    return null
  }
}

/** The OS prompt for "while using"; then, when granted, the step up to "always" (the OS decides when to show it). */
export async function requestLocationAccess(wantAlways: boolean): Promise<LocationPermissionSnapshot | null> {
  const Location = loadLocation()
  if (Location === null) return null
  try {
    const foreground = await Location.requestForegroundPermissionsAsync()
    if (foreground.granted && wantAlways) await Location.requestBackgroundPermissionsAsync()
  } catch (error: unknown) {
    log.warn('personal-device', 'location permission request failed', { error: error instanceof Error ? error.message : String(error) })
  }
  return readLocationSnapshot()
}

export function openPhoneSettings(): void {
  void Linking.openSettings().catch((error: unknown) => {
    log.warn('personal-device', 'phone settings could not be opened', { error: error instanceof Error ? error.message : String(error) })
  })
}
