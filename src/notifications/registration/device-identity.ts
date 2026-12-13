/**
 * Who this phone is to the hub's personal-device registry: a random installation id made once (a reinstall
 * makes a new one) and the description the hub shows. Nothing here is secret.
 */
import AsyncStorage from '@react-native-async-storage/async-storage'
import Constants from 'expo-constants'
import { Platform } from 'react-native'
import { nativeAppVersion } from './native-app-version.js'
import { optionalModule } from '../../device-cert/optional-module.js'
import { DEVICE_CLASS, detectDeviceKind } from '../../personal-device/device-kind.js'
import type { PersonalDeviceIdentity } from './hub-relay-provider.js'

export const INSTALLATION_ID_STORAGE_KEY = 'dominevo.v2.installation-id'

let pending: Promise<string> | null = null

async function readOrCreate(): Promise<string> {
  const stored = await AsyncStorage.getItem(INSTALLATION_ID_STORAGE_KEY)
  if (stored !== null && stored !== '') return stored
  // Loaded on demand: expo-crypto is native and may be missing from an older binary.
  const { randomUUID } = await import('expo-crypto')
  const fresh = randomUUID()
  await AsyncStorage.setItem(INSTALLATION_ID_STORAGE_KEY, fresh)
  return fresh
}

export function createPersonalDeviceIdentity(): PersonalDeviceIdentity {
  return {
    installationId() {
      // One run at a time: two concurrent first calls must not make two ids.
      pending ??= readOrCreate().finally(() => {
        pending = null
      })
      return pending
    },
    describe() {
      const Updates = optionalModule<typeof import('expo-updates')>(() => require('expo-updates'))
      const Device = optionalModule<typeof import('expo-device')>(() => require('expo-device'))
      return {
        kind: detectDeviceKind({
          // an unreadable class on a phone OS keeps the answer this file always gave
          deviceClass: Device?.deviceType ?? (Platform.OS === 'web' ? null : DEVICE_CLASS.phone),
          manufacturer: Device?.manufacturer ?? null,
          osName: Device?.osName ?? null,
          isPad: Platform.OS === 'ios' && Platform.isPad,
        }),
        model: Device?.modelName ?? '',
        osName: Device?.osName ?? Platform.OS,
        osVersion: Device?.osVersion ?? String(Platform.Version),
        appVersion: nativeAppVersion({
          os: Platform.OS,
          runtimeVersion: Updates?.runtimeVersion,
          bundleVersion: Constants.expoConfig?.version,
        }),
      }
    },
  }
}
