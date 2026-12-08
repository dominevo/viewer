/**
 * Wires the coordinator to this app: the native push kit, the local flag and
 * token, and the notifications store's status line.
 */
import AsyncStorage from '@react-native-async-storage/async-storage'
import Constants from 'expo-constants'
import { create } from 'zustand'
import { defaultDeviceName } from '../../device-cert/runtime.js'
import { log } from '../../lib/logger.js'
import { fetchAndStorePushToken, getNotificationsEnabled, getPushToken } from '../push-token.js'
import {
  createRegistrationCoordinator,
  type NativeRegistrationSink,
  type RegistrationCoordinator,
  type RegistrationMeta,
  type RegistrationMetaStore,
  type RegistrationState,
} from './coordinator.js'
import type { PushRegistrationProvider } from './provider.js'
import { selectRegistrationProvider } from './provider-selection.js'

export const REGISTRATION_META_STORAGE_KEY = 'dominevo.v2.push-registration'

export const useRegistrationStatus = create<{ readonly state: RegistrationState }>(() => ({
  state: { kind: 'not-registered' },
}))

const metaStore: RegistrationMetaStore = {
  async load() {
    const raw = await AsyncStorage.getItem(REGISTRATION_META_STORAGE_KEY)
    if (raw === null) return null
    try {
      const parsed: unknown = JSON.parse(raw)
      if (typeof parsed === 'object' && parsed !== null && 'deviceId' in parsed && 'apnsToken' in parsed) {
        const { deviceId, apnsToken } = parsed
        if (typeof deviceId === 'string' && typeof apnsToken === 'string') return { deviceId, apnsToken }
      }
    } catch {
      // unreadable: treated as nothing registered, so the next sync registers again
    }
    return null
  },
  async save(meta: RegistrationMeta) {
    await AsyncStorage.setItem(REGISTRATION_META_STORAGE_KEY, JSON.stringify(meta))
  },
  async remove() {
    await AsyncStorage.removeItem(REGISTRATION_META_STORAGE_KEY)
  },
}

/** The kit is imported on first use; a binary without the module answers `false` and every call is a no-op. */
function lazyPushKitSink(): NativeRegistrationSink {
  const kit = () => import('dominevo-push-kit')
  return {
    isAvailable: async () => {
      try {
        return (await kit()).isPushKitAvailable
      } catch {
        return false
      }
    },
    write: async (registration) => (await kit()).writeRegistration(registration),
    clear: async () => (await kit()).clearRegistration(),
  }
}

/** The provider this build uses: read from the build flag and the environment, at call time. */
export function resolveRegistrationProvider(): PushRegistrationProvider | null {
  return selectRegistrationProvider({
    dev: typeof __DEV__ !== 'undefined' && __DEV__,
    fakeFlag: process.env.EXPO_PUBLIC_PUSH_FAKE_REGISTRATION,
  })
}

let coordinator: RegistrationCoordinator | null = null

function getCoordinator(): RegistrationCoordinator {
  coordinator ??= createRegistrationCoordinator({
    provider: resolveRegistrationProvider(),
    native: lazyPushKitSink(),
    meta: metaStore,
    isEnabled: getNotificationsEnabled,
    // A rotated token is picked up here: ask the OS again, fall back to the stored one.
    readToken: async () => {
      if (!(await getNotificationsEnabled())) return null
      return (await fetchAndStorePushToken().catch(() => null)) ?? (await getPushToken())
    },
    appId: Constants.expoConfig?.ios?.bundleIdentifier ?? '',
    deviceName: defaultDeviceName,
    onState: (state) => useRegistrationStatus.setState({ state }),
    onError: (message, error) => {
      log.warn('notifications', message, { error: error instanceof Error ? error.message : String(error) })
    },
  })
  return coordinator
}

/** Call after the switch changes and whenever the app comes to the foreground. */
export function syncPushRegistration(): Promise<RegistrationState> {
  return getCoordinator().sync()
}
