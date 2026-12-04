/**
 * haptics-support — does THIS device have a haptic engine at all (planning#936).
 *
 * An iPad has no Taptic Engine: `expo-haptics` resolves and does nothing, so a
 * "Vibration" action ticked there is a silent no-op. The web build has none
 * either. Phones (iOS and Android) and Android tablets do vibrate.
 */
import { Platform } from 'react-native'
import { optionalModule } from '../device-cert/optional-module.js'

/** Pure decision, kept apart so it is testable without the native module. */
export function hapticsSupported(os: string, isIosTablet: boolean): boolean {
  if (os === 'web') return false
  return !(os === 'ios' && isIosTablet)
}

export function hapticsAvailable(): boolean {
  if (Platform.OS !== 'ios') return hapticsSupported(Platform.OS, false)
  // Native-backed and possibly absent from an older binary: loaded on demand.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const Device = optionalModule<typeof import('expo-device')>(() => require('expo-device'))
  return hapticsSupported(Platform.OS, Device?.deviceType === Device?.DeviceType.TABLET)
}
