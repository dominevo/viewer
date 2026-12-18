/**
 * use-tablet-idiom — is this DEVICE a tablet by its own hardware class (planning#1356).
 *
 * `isTabletViewport` keys off the shortest screen side (>= 768 pt), which calls an iPad mini
 * (744 pt) a phone. The device class is the other answer: `expo-device` reports TABLET from the
 * screen diagonal, regardless of the point size. Native-backed and possibly absent from an older
 * binary, so it is loaded on demand; absent or on web, the answer is `false` and the viewport
 * rule alone decides.
 */
import { Platform } from 'react-native'
import { optionalModule } from '../device-cert/optional-module.js'

let cached: boolean | undefined

export function deviceIsTabletIdiom(): boolean {
  if (cached !== undefined) return cached
  if (Platform.OS === 'web') {
    cached = false
    return cached
  }
  // Native-backed and possibly absent from an older binary: loaded on demand (see optional-module.ts).
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const Device = optionalModule<typeof import('expo-device')>(() => require('expo-device'))
  cached = Device !== null && Device.deviceType === Device.DeviceType.TABLET
  return cached
}
