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
import { chosenDeviceName } from '../../personal-device/settings-store.js'
import { createPersonalDeviceIdentity } from './device-identity.js'
import { createHubPushApi } from './hub-push-calls.js'
import { createHubRelayProvider } from './hub-relay-provider.js'
import type { PushRegistrationProvider, PushRegistrationRef } from './provider.js'
import { selectRegistrationProvider } from './provider-selection.js'
import type { RelayAttestPort, RelayFetch } from './relay-client.js'

export const REGISTRATION_META_STORAGE_KEY = 'dominevo.v2.push-registration'
export const REGISTRATION_TO_REVOKE_STORAGE_KEY = 'dominevo.v2.push-registration-to-revoke'

export const useRegistrationStatus = create<{ readonly state: RegistrationState }>(() => ({
  state: { kind: 'not-registered' },
}))

function optionalString(record: object, key: string): string | undefined {
  const value: unknown = Reflect.get(record, key)
  return typeof value === 'string' && value !== '' ? value : undefined
}

function parseMeta(parsed: unknown): RegistrationMeta | null {
  if (typeof parsed !== 'object' || parsed === null) return null
  const deviceId = optionalString(parsed, 'deviceId')
  const apnsToken = optionalString(parsed, 'apnsToken')
  const keyFingerprint = optionalString(parsed, 'keyFingerprint')
  // A meta from before the key lived on the phone has no fingerprint: it names nothing the hub holds now.
  if (deviceId === undefined || apnsToken === undefined || keyFingerprint === undefined) return null
  return {
    deviceId,
    apnsToken,
    keyFingerprint,
    relayDeviceId: optionalString(parsed, 'relayDeviceId'),
    appAttestKeyId: optionalString(parsed, 'appAttestKeyId'),
  }
}

function parseRefs(parsed: unknown): PushRegistrationRef[] {
  if (!Array.isArray(parsed)) return []
  const refs: PushRegistrationRef[] = []
  const items: unknown[] = parsed
  for (const item of items) {
    if (typeof item !== 'object' || item === null) continue
    const deviceId = optionalString(item, 'deviceId')
    if (deviceId === undefined) continue
    refs.push({
      deviceId,
      relayDeviceId: optionalString(item, 'relayDeviceId'),
      appAttestKeyId: optionalString(item, 'appAttestKeyId'),
    })
  }
  return refs
}

async function readJson(key: string): Promise<unknown> {
  const raw = await AsyncStorage.getItem(key)
  if (raw === null) return null
  try {
    return JSON.parse(raw)
  } catch {
    // unreadable: treated as nothing stored, so the next sync registers again
    return null
  }
}

const metaStore: RegistrationMetaStore = {
  async load() {
    return parseMeta(await readJson(REGISTRATION_META_STORAGE_KEY))
  },
  async save(meta: RegistrationMeta) {
    await AsyncStorage.setItem(REGISTRATION_META_STORAGE_KEY, JSON.stringify(meta))
  },
  async remove() {
    await AsyncStorage.removeItem(REGISTRATION_META_STORAGE_KEY)
  },
  async loadToRevoke() {
    return parseRefs(await readJson(REGISTRATION_TO_REVOKE_STORAGE_KEY))
  },
  async saveToRevoke(entries) {
    if (entries.length === 0) await AsyncStorage.removeItem(REGISTRATION_TO_REVOKE_STORAGE_KEY)
    else await AsyncStorage.setItem(REGISTRATION_TO_REVOKE_STORAGE_KEY, JSON.stringify(entries))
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
    ensureKey: async (rotate) => (await kit()).ensurePushKey(rotate),
    commitKey: async (fingerprint) => (await kit()).commitPushKey(fingerprint),
    currentFingerprint: async () => (await kit()).currentKeyFingerprint(),
  }
}

/** App Attest through the kit; every value is public material. */
function lazyAttestPort(): RelayAttestPort {
  const kit = () => import('dominevo-push-kit')
  return {
    keyId: async (reset) => (await kit()).appAttestKeyId(reset),
    attest: async (keyId, hash) => (await kit()).appAttestAttest(keyId, hash),
    assert: async (keyId, hash) => (await kit()).appAttestAssert(keyId, hash),
  }
}

async function kitAppAttestSupported(): Promise<boolean> {
  try {
    return await (await import('dominevo-push-kit')).appAttestSupported()
  } catch {
    return false
  }
}

const relayFetch: RelayFetch = async (url, init) => {
  const response = await fetch(url, { method: init.method, headers: init.headers, body: init.body })
  return { status: response.status, json: () => response.json() }
}

type HubClient = Record<string, unknown>
let hubClientGetter: (() => HubClient | null) | null = null
let hubServerId: string | null = null

/** The connected hub's client, bound by `PushHubClientBridge` while a connection exists; `null` unbinds it. */
export function bindPushHubClient(getter: (() => HubClient | null) | null, serverId: string | null = null): void {
  hubClientGetter = getter
  hubServerId = getter === null ? null : serverId
}

/** The saved server the bound client talks to, or null when nothing is bound. */
export function getBoundHubServerId(): string | null {
  return hubServerId
}

/** The connected hub's client right now, or null: what other features that call the hub outside React use. */
export function getBoundHubClient(): HubClient | null {
  return hubClientGetter?.() ?? null
}

/** The provider this build uses: read from the build flag, the hub and this device, at call time. */
export async function resolveRegistrationProvider(): Promise<PushRegistrationProvider | null> {
  const dev = typeof __DEV__ !== 'undefined' && __DEV__
  const fakeFlag = process.env.EXPO_PUBLIC_PUSH_FAKE_REGISTRATION
  const fakeWanted = dev && fakeFlag === '1'
  // Cheap and local first; the hub probe is a network call and runs only when everything else allows the real one.
  const attestSupported = fakeWanted ? false : await kitAppAttestSupported()
  const client = hubClientGetter?.() ?? null
  const hub = client === null ? null : createHubPushApi(client)
  const hubSupportsPush = hub !== null && attestSupported && (await hub.getPushRelayInfo()).ok
  return selectRegistrationProvider({
    dev,
    fakeFlag,
    hubSupportsPush,
    appAttestSupported: attestSupported,
    createHubRelayProvider: () => {
      if (hub === null) throw new Error('no hub client')
      return createHubRelayProvider({
        hub,
        attest: lazyAttestPort(),
        fetch: relayFetch,
        identity: createPersonalDeviceIdentity(),
        onError: (message, error) => {
          log.warn('notifications', message, { error: error instanceof Error ? error.message : String(error) })
        },
      })
    },
  })
}

let coordinator: RegistrationCoordinator | null = null

function getCoordinator(): RegistrationCoordinator {
  coordinator ??= createRegistrationCoordinator({
    resolveProvider: resolveRegistrationProvider,
    native: lazyPushKitSink(),
    meta: metaStore,
    isEnabled: getNotificationsEnabled,
    // A rotated token is picked up here: ask the OS again, fall back to the stored one.
    readToken: async () => {
      if (!(await getNotificationsEnabled())) return null
      return (await fetchAndStorePushToken().catch(() => null)) ?? (await getPushToken())
    },
    appId: Constants.expoConfig?.ios?.bundleIdentifier ?? '',
    // the name the operator confirmed on the first-run screen wins: `register` would otherwise rename the record
    deviceName: () => chosenDeviceName() ?? defaultDeviceName(),
    onState: (state) => useRegistrationStatus.setState({ state }),
    onError: (message, error) => {
      log.warn('notifications', message, { error: error instanceof Error ? error.message : String(error) })
    },
    onInfo: (message, detail) => {
      log.info('notifications', message, { detail: String(detail) })
    },
  })
  return coordinator
}

/** Call after the switch changes and whenever the app comes to the foreground. */
export function syncPushRegistration(): Promise<RegistrationState> {
  return getCoordinator().sync()
}
