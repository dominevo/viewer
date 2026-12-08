/**
 * Who this phone is to the hub's personal-device registry: a random installation id made once (a reinstall
 * makes a new one) and the description the hub shows. Nothing here is secret.
 */
import AsyncStorage from '@react-native-async-storage/async-storage'
import Constants from 'expo-constants'
import { Platform } from 'react-native'
import { optionalModule } from '../../device-cert/optional-module.js'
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
      const Device = optionalModule<typeof import('expo-device')>(() => require('expo-device'))
      return {
        kind: Platform.OS === 'ios' && Platform.isPad ? 'tablet' : 'phone',
        model: Device?.modelName ?? '',
        osName: Device?.osName ?? Platform.OS,
        osVersion: Device?.osVersion ?? String(Platform.Version),
        appVersion: Constants.expoConfig?.version ?? '',
      }
    },
  }
}
