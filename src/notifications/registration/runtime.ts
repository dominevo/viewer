/**
 * Wires the coordinator to this app: the native push kit, the local flag and
 * token, and the notifications store's status line.
 */
import AsyncStorage from '@react-native-async-storage/async-storage'
import Constants from 'expo-constants'
import { Platform } from 'react-native'
import { create } from 'zustand'
import { ServerStore, secretKeySafe } from '../../connection/server-store.js'
import { secureKvStore } from '../../app/kv-secure-storage.js'
import { asyncKvStore } from '../../app/kv-async-storage.js'
import { readLeaving } from '../../app/signing-out.js'
import { defaultDeviceName } from '../../device-cert/runtime.js'
import { log } from '../../lib/logger.js'
import { forgetWrittenControlIcons } from '../control-icon-mirror.js'
import { fetchAndStorePushToken, getNotificationsEnabled, getPushToken } from '../push-token.js'
import {
  createRegistrationCoordinator,
  type KeySlot,
  type NativeRegistrationSink,
  type RegistrationCoordinator,
  type RegistrationMeta,
  type LegacyRegistrationMeta,
  type RegistrationMetaStore,
  type RevokeEntry,
  type RegistrationState,
} from './coordinator.js'
import { useDeviceSettingsStore } from '../../store/device-settings-store.js'
import { chosenDeviceName } from '../../personal-device/settings-store.js'
import { createPersonalDeviceIdentity } from './device-identity.js'
import { createRelayClient } from './relay-client.js'
import { createCallWithdrawal, type CallWithdrawal, type RelayCallRef } from './call-withdrawal.js'
import { createAndroidCallHub } from './android-call-hub.js'
import { createAndroidCallProvider, createAndroidCallSink, createCallPushUpkeep, type CallPushOutcome } from './android-call-provider.js'
import { getDoorbellCallsEnabled } from '../doorbell-calls-flag.js'
import { createHubPushApi, type HubPushApi } from './hub-push-calls.js'
import { createHubRelayProvider } from './hub-relay-provider.js'
import { handOverLiveSession } from './live-session.js'
import type { PushRegistrationProvider, PushWalkieTokens, WalkieTokenKind } from './provider.js'
import { forgetWatchWalkie, readWalkieTokens } from './walkie-tokens.js'
import { retryRemovedHubRevokes, revokeOnRemove, type RemovedHubDeps } from './removed-hub-revoke.js'
import { createRemovedHubSession } from './removed-hub-wire.js'
import { selectRegistrationProvider } from './provider-selection.js'
import type { RelayAttestPort, RelayFetch } from './relay-client.js'

/** What the coordinator keeps as the phone's token on Android, where native code holds the real one. */
const ANDROID_CALL_TOKEN = 'android-call-push'

/** The legacy record from before registrations were per hub: kept readable only to be claimed by a hub. */
export const REGISTRATION_META_STORAGE_KEY = 'dominevo.v2.push-registration'
/** One registration per hub: `<this>@<hub key>`, listed in the index key. */
export const REGISTRATION_META_HUB_PREFIX = 'dominevo.v2.push-registration@'
export const REGISTRATION_HUB_INDEX_STORAGE_KEY = 'dominevo.v2.push-registration-hubs'
export const REGISTRATION_TO_REVOKE_STORAGE_KEY = 'dominevo.v2.push-registration-to-revoke'

/** The state of the last sync and the hub it was for: a screen shows it only for that hub. */
export interface HubRegistrationStatus {
  readonly hubKey: string | null
  readonly state: RegistrationState
}

export const useRegistrationStatus = create<HubRegistrationStatus>(() => ({
  hubKey: null,
  state: { kind: 'not-registered' },
}))

export interface HubCallPushOutcome {
  readonly hubKey: string | null
  readonly outcome: CallPushOutcome | null
}

export const useCallPushOutcome = create<HubCallPushOutcome>(() => ({ hubKey: null, outcome: null }))

function optionalString(record: object, key: string): string | undefined {
  const value: unknown = Reflect.get(record, key)
  return typeof value === 'string' && value !== '' ? value : undefined
}

function optionalNumber(record: object, key: string): number | undefined {
  const value: unknown = Reflect.get(record, key)
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}

function stringList(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string' && item !== '') : []
}

function parseMeta(parsed: unknown): LegacyRegistrationMeta | null {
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
    relayBaseUrl: optionalString(parsed, 'relayBaseUrl'),
    ...(Reflect.get(parsed, 'keySlot') === 'legacy' ? { keySlot: 'legacy' as const } : {}),
    voipToken: optionalString(parsed, 'voipToken'),
    pttToken: optionalString(parsed, 'pttToken'),
    watchVoipToken: optionalString(parsed, 'watchVoipToken'),
    watchKeyFingerprint: optionalString(parsed, 'watchKeyFingerprint'),
    hubId: optionalString(parsed, 'hubId'),
    // What the coordinator wrote and reads back: dropped here, a stored credential looked stale on every open (no
    // recorded https base) and the hub was asked for a new one each time (planning#1364).
    appVersion: optionalString(parsed, 'appVersion'),
    credentialAskedAt: optionalNumber(parsed, 'credentialAskedAt'),
    extensionBase: optionalString(parsed, 'extensionBase'),
    ...(Reflect.get(parsed, 'extensionBaseUnavailable') === true ? { extensionBaseUnavailable: true as const } : {}),
    ...(Reflect.get(parsed, 'liveProtocol') === 'hub' ? { liveProtocol: 'hub' as const } : {}),
    refusedBy: stringList(Reflect.get(parsed, 'refusedBy')),
  }
}

/**
 * The hub name the native widgets stamp their App Group files with: the slot the credential was REGISTERED in. A hub
 * that kept the one key of an earlier build lives in the legacy slot (`null`), whatever its server key says.
 */
export async function registeredSlotHubKey(hubKey: string): Promise<string | null> {
  if (!(await lazyPushKitSink().keySlots())) return null
  return (await metaStore.load(hubKey))?.keySlot === 'legacy' ? null : hubKey
}

/**
 * How a ring of this hub names it to native code: the saved server id on Android, the key slot on iPhone (`null`: the
 * one slot of an earlier build). `undefined`: another saved hub may ring through that same slot.
 */
export async function ringNoticeHub(hubKey: string): Promise<string | null | undefined> {
  if (isAndroid()) return hubKey
  const slot = await registeredSlotHubKey(hubKey)
  if (slot !== null) return slot
  for (const other of await new ServerStore(asyncKvStore).getServers()) {
    if (other.id !== hubKey && (await mayUseOldSlot(other.id))) return undefined
  }
  return slot
}

/**
 * Somebody else signed in to the hub: the credential its native widgets read with and the last answers they keep are the
 * previous person's. Both go; the next registration pass stores the new person's.
 */
export async function forgetWidgetAnswers(hubKey: string): Promise<void> {
  // A browser has no native widgets, and a sign-in there must not wait for the module to load.
  if (Platform.OS === 'web') return
  if (!(await lazyPushKitSink().isAvailable())) return
  const slot = await registeredSlotHubKey(hubKey)
  // First, so a pass still running for the previous person does not store his credential after the purge.
  await getCoordinator().personChanged(hubKey)
  await (await import('dominevo-push-kit')).purgeWidgetAnswers(slot)
}

function parseRefs(parsed: unknown): RevokeEntry[] {
  if (!Array.isArray(parsed)) return []
  const refs: RevokeEntry[] = []
  const items: unknown[] = parsed
  for (const item of items) {
    if (typeof item !== 'object' || item === null) continue
    const deviceId = optionalString(item, 'deviceId')
    if (deviceId === undefined) continue
    refs.push({
      deviceId,
      relayDeviceId: optionalString(item, 'relayDeviceId'),
      appAttestKeyId: optionalString(item, 'appAttestKeyId'),
      hubKey: optionalString(item, 'hubKey'),
      refusedBy: stringList(Reflect.get(item, 'refusedBy')),
      attempts: optionalNumber(item, 'attempts'),
      removedAttempts: optionalNumber(item, 'removedAttempts'),
      removedAt: optionalNumber(item, 'removedAt'),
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

const metaKeyOf = (hubKey: string): string => `${REGISTRATION_META_HUB_PREFIX}${secretKeySafe(hubKey)}`

async function readHubIndex(): Promise<string[]> {
  return stringList(await readJson(REGISTRATION_HUB_INDEX_STORAGE_KEY))
}

async function writeHubIndex(keys: readonly string[]): Promise<void> {
  if (keys.length === 0) await AsyncStorage.removeItem(REGISTRATION_HUB_INDEX_STORAGE_KEY)
  else await AsyncStorage.setItem(REGISTRATION_HUB_INDEX_STORAGE_KEY, JSON.stringify(keys))
}

const metaStore: RegistrationMetaStore = {
  async load(hubKey) {
    const meta = parseMeta(await readJson(metaKeyOf(hubKey)))
    if (meta === null) return null
    const { refusedBy: _refusedBy, ...plain } = meta
    return plain
  },
  async save(hubKey, meta) {
    await AsyncStorage.setItem(metaKeyOf(hubKey), JSON.stringify(meta))
    const keys = await readHubIndex()
    if (!keys.includes(hubKey)) await writeHubIndex([...keys, hubKey])
  },
  async remove(hubKey) {
    await AsyncStorage.removeItem(metaKeyOf(hubKey))
    await writeHubIndex((await readHubIndex()).filter((key) => key !== hubKey))
  },
  listHubKeys: readHubIndex,
  loadToRevoke: async () => parseRefs(await readJson(REGISTRATION_TO_REVOKE_STORAGE_KEY)),
  async saveToRevoke(entries) {
    if (entries.length === 0) await AsyncStorage.removeItem(REGISTRATION_TO_REVOKE_STORAGE_KEY)
    else await AsyncStorage.setItem(REGISTRATION_TO_REVOKE_STORAGE_KEY, JSON.stringify(entries))
  },
  async loadLegacy() {
    return parseMeta(await readJson(REGISTRATION_META_STORAGE_KEY))
  },
  async saveLegacy(legacy) {
    await AsyncStorage.setItem(REGISTRATION_META_STORAGE_KEY, JSON.stringify(legacy))
  },
  async removeLegacy() {
    await AsyncStorage.removeItem(REGISTRATION_META_STORAGE_KEY)
  },
}

/** The kit names a slot by the hub key; `null` is the legacy slot. */
function kitHubOf(slot: KeySlot): string | null {
  return slot.kind === 'legacy' ? null : slot.hubKey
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
    keySlots: async () => {
      try {
        return (await kit()).supportsKeySlots
      } catch {
        return false
      }
    },
    write: async (slot, registration) => (await kit()).writeRegistration(kitHubOf(slot), registration),
    credentialExpiresAt: async (slot) => {
      try {
        return (await kit()).readCredentialExpiry(kitHubOf(slot))
      } catch {
        return undefined
      }
    },
    clear: async (scope) => {
      await (await kit()).clearRegistration(scope === 'all' ? 'all' : kitHubOf(scope))
      // The kit drops the hub's icon picks with its slot: the mirror must write them again.
      forgetWrittenControlIcons()
    },
    ensureKey: async (slot, rotate) => (await kit()).ensurePushKey(kitHubOf(slot), rotate),
    commitKey: async (slot, fingerprint) => (await kit()).commitPushKey(kitHubOf(slot), fingerprint),
    currentFingerprint: async (slot) => (await kit()).currentKeyFingerprint(kitHubOf(slot)),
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

/** The saved-server key of the bound hub; null while no hub is bound yet. */
export function boundHubKey(): string | null {
  return hubServerId
}

/** The saved server the bound client talks to, or null when nothing is bound. */
export function getBoundHubServerId(): string | null {
  return hubServerId
}

/** The connected hub's client right now, or null: what other features that call the hub outside React use. */
export function getBoundHubClient(): HubClient | null {
  return hubClientGetter?.() ?? null
}

const isAndroid = (): boolean => Platform.OS === 'android'

const androidKit = () => import('../../../modules/push-kit/src/android-call-push.js')

const androidCalls = () => createAndroidCallHub(getBoundHubClient)

/** The native side of this platform's registration. */
function platformSink(): NativeRegistrationSink {
  return isAndroid() ? createAndroidCallSink(androidKit) : lazyPushKitSink()
}

function androidProvider(hub: HubPushApi): PushRegistrationProvider {
  return createAndroidCallProvider({
    kit: androidKit,
    hub,
    calls: androidCalls(),
    identity: createPersonalDeviceIdentity(),
    onOutcome: (hubKey, outcome) => useCallPushOutcome.setState({ hubKey, outcome }),
  })
}

/** The provider this build uses: read from the build flag, the hub and this device, at call time. */
export async function resolveRegistrationProvider(): Promise<PushRegistrationProvider | null> {
  if (isAndroid()) {
    const bound = hubClientGetter?.() ?? null
    return bound === null ? null : androidProvider(createHubPushApi(bound))
  }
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
        onInfo: (message, detail) => {
          log.info('notifications', message, { detail: String(detail) })
        },
      })
    },
  })
}

/** The walkie's tokens: none (and so withdrawn) on a binary without the module. */
async function readWalkie(): Promise<PushWalkieTokens> {
  try {
    const kit = await import('dominevo-push-kit')
    return await readWalkieTokens(kit, AsyncStorage)
  } catch {
    return { watch: null }
  }
}

/** The relay dropped the watch's token: forget our copy and ask the watch to send its registration again. */
async function walkieTokenGone(_kind: WalkieTokenKind): Promise<void> {
  const kit = await import('dominevo-push-kit')
  await forgetWatchWalkie(AsyncStorage)
  await kit.requestWatchWalkieRegistration()
}

/** The PushKit call token, or null: a binary without the ring, a build with it switched off, or none handed out yet. */
async function readVoipToken(): Promise<string | null> {
  try {
    const kit = await import('dominevo-push-kit')
    return kit.isRingAvailable ? await kit.voipToken() : null
  } catch {
    return null
  }
}

/**
 * The widget push token the widget extension left (iOS 26): null when none is held, undefined when this binary cannot say. It
 * does not catch: a token that cannot be read must reach the coordinator as an error, which keeps what it holds, never as a null.
 */
async function readWidgetPushToken(): Promise<string | null | undefined> {
  const kit = await import('dominevo-push-kit')
  return kit.readWidgetPushToken()
}

/**
 * The saved server a ring came from: the one whose registration holds the hub id the ring names (the id the relay
 * knows the hub by, stored when the call token was handed over). `null` when no registration says so.
 */
export async function findServerForRelayHub(relayHubId: string): Promise<string | null> {
  for (const hubKey of await metaStore.listHubKeys()) {
    if ((await metaStore.load(hubKey))?.hubId === relayHubId) return hubKey
  }
  return null
}

/** This phone's device id at one saved hub (null: the bound one), from its push registration; null when it has none. */
export async function personalDeviceIdAtHub(hubKey: string | null): Promise<number | null> {
  const key = hubKey ?? hubServerId
  if (key === null) return null
  const id = Number((await metaStore.load(key))?.deviceId)
  return Number.isInteger(id) && id > 0 ? id : null
}

/** The saved servers this phone holds a push registration on (with a device id), in the order registered. */
export async function registeredHubKeys(): Promise<readonly string[]> {
  const keys: string[] = []
  for (const hubKey of await metaStore.listHubKeys()) {
    if ((await personalDeviceIdAtHub(hubKey)) !== null) keys.push(hubKey)
  }
  return keys
}

/** The saved-server store with its secrets, for a call at a hub that is not the active one (planning#1292). */
export function savedHubStore(): ServerStore {
  return new ServerStore(asyncKvStore, { secrets: secureKvStore })
}

/** The installation id the hub knows this phone by. */
export function personalInstallationId(): Promise<string> {
  return createPersonalDeviceIdentity().installationId()
}

/** The registration is kept: hand native code what it needs of it (the walkie channel, the Live Activity). */
async function afterRegistered(hubKey: string): Promise<void> {
  await configureWalkieIdentity(hubKey).catch((e: unknown) => {
    log.warn('notifications', 'walkie identity could not be handed over', { error: e instanceof Error ? e.message : String(e) })
  })
  await configureLiveProgress(hubKey).catch((e: unknown) => {
    log.warn('notifications', 'live progress session could not be handed over', { error: e instanceof Error ? e.message : String(e) })
  })
}

async function configureLiveProgress(hubKey: string): Promise<void> {
  const kit = await import('dominevo-push-kit')
  await handOverLiveSession(hubKey, {
    supported: () => kit.isLiveProgressSupported(),
    registration: (key) => metaStore.load(key),
    relayBaseUrl: async () => {
      const client = hubClientGetter?.() ?? null
      const info = client === null ? null : await createHubPushApi(client).getPushRelayInfo()
      return info !== null && info.ok ? info.value.relayBaseUrl : null
    },
    slotOf: registeredSlotHubKey,
    write: (slot, session) => kit.writeLiveSession(slot, session),
  })
}

async function configureWalkieIdentity(hubKey: string): Promise<void> {
  const meta = await metaStore.load(hubKey)
  const deviceId = Number(meta?.deviceId)
  if (!Number.isInteger(deviceId) || deviceId <= 0) return
  const kit = await import('dominevo-push-kit')
  if (!kit.isWalkieAvailable) return
  await kit.configureWalkie({ deviceId, installationId: await createPersonalDeviceIdentity().installationId() })
}

let coordinator: RegistrationCoordinator | null = null

function getCoordinator(): RegistrationCoordinator {
  coordinator ??= createRegistrationCoordinator({
    resolveProvider: resolveRegistrationProvider,
    native: platformSink(),
    meta: metaStore,
    hubKey: getBoundHubServerId,
    savedHubKeys: async () => (await new ServerStore(asyncKvStore).getServers()).map((server) => server.id),
    ...(isAndroid() ? androidCoordinatorDeps() : iosCoordinatorDeps()),
    // the native binary's version, so the hub learns a native upgrade (planning#1172)
    appVersion: () => createPersonalDeviceIdentity().describe().appVersion,
    // the name the operator confirmed on the first-run screen wins: `register` would otherwise rename the record
    deviceName: () => chosenDeviceName() ?? defaultDeviceName(),
    onState: (state, hubKey) => useRegistrationStatus.setState({ state, hubKey }),
    onError: (message, error) => {
      log.warn('notifications', message, { error: error instanceof Error ? error.message : String(error) })
    },
    onInfo: (message, detail) => {
      log.info('notifications', message, { detail: String(detail) })
    },
  })
  return coordinator
}

/** Calls only: the switch is the doorbell calls' own, and there is no token for native code to leave. */
function androidCoordinatorDeps() {
  return {
    isEnabled: getDoorbellCallsEnabled,
    readToken: async () => ((await getDoorbellCallsEnabled()) ? ANDROID_CALL_TOKEN : null),
    appId: Constants.expoConfig?.android?.package ?? '',
    callPush: createCallPushUpkeep({ kit: androidKit, calls: androidCalls, installationId: personalInstallationId }),
  }
}

function iosCoordinatorDeps() {
  return {
    isEnabled: getNotificationsEnabled,
    // A rotated token is picked up here: ask the OS again, fall back to the stored one.
    readToken: async () => {
      if (!(await getNotificationsEnabled())) return null
      return (await fetchAndStorePushToken().catch(() => null)) ?? (await getPushToken())
    },
    readCallToken: readVoipToken,
    calls: callWithdrawal(),
    readWidgetToken: readWidgetPushToken,
    readLiveProtocol: async () => {
      await useDeviceSettingsStore.getState().hydrate()
      return useDeviceSettingsStore.getState().settings.liveProtocol
    },
    readWalkieTokens: readWalkie,
    onWalkieTokenGone: walkieTokenGone,
    appId: Constants.expoConfig?.ios?.bundleIdentifier ?? '',
    afterRegistered: afterRegistered,
  }
}

/** Exported for the wiring spec. */
export function removedHubDeps(): RemovedHubDeps {
  const store = new ServerStore(asyncKvStore, { secrets: secureKvStore })
  return {
    meta: metaStore,
    native: platformSink(),
    sessions: {
      hold: async (hubKey) => {
        const server = (await store.getServers()).find((s) => s.id === hubKey)
        return server === undefined ? false : store.holdSession(server)
      },
      get: (hubKey) => store.getHeldSession(hubKey),
      put: (hubKey, held) => store.putHeldSession(hubKey, held),
      drop: (hubKey) => store.dropHeldSession(hubKey),
    },
    remainingHubKeys: async () => (await store.getServers()).map((server) => server.id),
    connect: (held, hubKey) => {
      const session = createRemovedHubSession({ held, save: (next) => store.putHeldSession(hubKey, next) })
      if (isAndroid()) return { provider: androidProvider(session.hub), session }
      const provider = createHubRelayProvider({
        hub: session.hub,
        attest: lazyAttestPort(),
        fetch: relayFetch,
        identity: createPersonalDeviceIdentity(),
        onError: (message, error) => {
          log.warn('notifications', message, { error: error instanceof Error ? error.message : String(error) })
        },
      })
      return { provider, session }
    },
    onWarn: (message, detail) => {
      log.warn('notifications', message, { ...detail })
    },
  }
}

/**
 * Call right before a saved server is removed, while its session still exists: queues this phone's registration at
 * that hub for revoke, clears that hub's slot and meta on the phone, and tries the revoke once. Never throws.
 */
export async function revokePushForRemovedHub(hubKey: string): Promise<void> {
  try {
    await revokeOnRemove(removedHubDeps(), hubKey)
  } catch (error: unknown) {
    log.warn('notifications', 'revoke on hub removal failed', { error: error instanceof Error ? error.message : String(error) })
  }
}

let withdrawal: CallWithdrawal | null = null

/** What an iPhone owes the relays of the hubs it was signed out of (planning#1756). */
function callWithdrawal(): CallWithdrawal {
  const sessions = (): ServerStore => new ServerStore(asyncKvStore, { secrets: secureKvStore })
  withdrawal ??= createCallWithdrawal({
    storage: AsyncStorage,
    isSignedIn: async (hubKey) =>
      (await sessions().getToken(hubKey)) !== null && !(await readLeaving()).includes(hubKey),
    isLeaving: async (hubKey) => (await readLeaving()).includes(hubKey) && (await sessions().getToken(hubKey)) !== null,
    revoke: (debt) =>
      createRelayClient({ fetch: relayFetch, baseUrl: debt.relayBaseUrl, attest: lazyAttestPort() }).withdrawVoipToken(debt),
    slotOf: registeredSlotHubKey,
    savedHubKeys: async () => (await sessions().getServers()).map((server) => server.id),
    mayUseOldSlot,
    setRingAllowed: async (slot, allowed) => (await import('dominevo-push-kit')).setRingAllowed(slot, allowed),
    onWarn: (message, detail) => {
      log.warn('notifications', message, { detail: detail instanceof Error ? detail.message : String(detail) })
    },
  })
  return withdrawal
}

/**
 * A push of this hub may open with the one key of an earlier build: the binary has no other, the hub kept that one, it
 * registered with it, or the phone holds nothing that tells. A signed-in hub with no registration counts too, though it
 * may never have rung: one whose registration an earlier build filed under no hub looks the same, and silencing a
 * signed-in hub is the worse mistake.
 */
async function mayUseOldSlot(hubKey: string): Promise<boolean> {
  try {
    if (!(await lazyPushKitSink().keySlots())) return true
    const meta = await metaStore.load(hubKey)
    if (meta === null || meta.keySlot === 'legacy') return true
    return meta.keyFingerprint === (await platformSink().currentFingerprint({ kind: 'legacy' }))
  } catch (error: unknown) {
    log.warn('notifications', 'key slot could not be told', { error: error instanceof Error ? error.message : String(error) })
    return true
  }
}

/** Null: this registration cannot be reached at its relay (none, or made before the address was kept). */
function relayCallRef(meta: RegistrationMeta | null): RelayCallRef | null {
  const { relayBaseUrl, relayDeviceId, appAttestKeyId } = meta ?? {}
  if (relayBaseUrl === undefined || relayDeviceId === undefined || appAttestKeyId === undefined) return null
  return { relayBaseUrl, relayDeviceId, appAttestKeyId }
}

/**
 * The person signed out of a hub, the hub ended the session, or another one took his place. An Android phone stops
 * ringing for it at once, and the revocation is owed until the relay and the hub answer. An iPhone nobody is signed in
 * on owes its call token back to the relay; with somebody else signed in, the next pass renews the registration.
 */
export async function forgetDoorbellCalls(hubKey: string): Promise<void> {
  if (isAndroid()) await getCoordinator().dropHub(hubKey)
  await silenceDoorbellCalls(hubKey)
}

/**
 * The iPhone's part of the above, all of it on the phone before this returns. Alone before a certificate try on a
 * session the hub ended, which may open it again: an Android phone keeps its registration until that has failed.
 */
export async function silenceDoorbellCalls(hubKey: string): Promise<void> {
  if (Platform.OS === 'ios') await callWithdrawal().withdraw(hubKey, relayCallRef(await metaStore.load(hubKey)))
}

/**
 * At app start, for a saved hub found with nobody signed in: an app that died between dropping the session and stopping
 * the calls stops them now. Nothing for a hub whose calls were off. An Android registration is dropped here even when a
 * certificate then opens the session again: the registration pass of that session registers the phone anew.
 */
export async function settleSignedOutHubCalls(hubKey: string): Promise<void> {
  const meta = await metaStore.load(hubKey)
  if (meta === null || (Platform.OS === 'ios' && meta.voipToken === undefined)) return
  await forgetDoorbellCalls(hubKey)
}

/** Somebody signed in to the hub: an iPhone silenced for it rings again at once. */
export async function allowDoorbellCalls(hubKey: string): Promise<void> {
  if (Platform.OS === 'ios') await callWithdrawal().signedIn(hubKey)
}

/** The switch went off: nothing rings from now on, whatever pass is still running. */
export async function revokeAllDoorbellCalls(): Promise<void> {
  if (isAndroid()) await platformSink().clear('all')
}

/**
 * At app start and on return: owed revocations reach the relay, and an Android phone's new token the relay, then the
 * hub.
 */
export async function refreshDoorbellCalls(): Promise<void> {
  if (Platform.OS === 'ios') await callWithdrawal().settle()
  if (!isAndroid()) return
  const kit = await androidKit()
  if (!kit.isAndroidCallPushAvailable) return
  await kit.refreshAndroidCallPush()
  const hubKey = getBoundHubServerId()
  const status = hubKey === null ? null : await kit.readAndroidCallPushStatus(hubKey)
  if (status !== null && (status.hubUpdateNeeded || status.needsRegistration)) await syncPushRegistration(true)
}

/** Call after the switch changes and whenever the app comes to the foreground. `hasChanged`: as the coordinator says. */
export async function syncPushRegistration(hasChanged = false): Promise<RegistrationState> {
  const state = await getCoordinator().sync(hasChanged)
  // A removed hub is never connected again: its owed revokes are retried here, on the same trigger.
  try {
    const deps = removedHubDeps()
    await retryRemovedHubRevokes(deps, await deps.remainingHubKeys())
  } catch (error: unknown) {
    log.warn('notifications', 'retry of removed-hub revokes failed', { error: error instanceof Error ? error.message : String(error) })
  }
  return state
}
