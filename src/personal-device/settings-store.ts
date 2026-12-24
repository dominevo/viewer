/**
 * The personal-device settings of the ACTIVE hub, in memory and on the phone.
 *
 * One document per hub (`scopedStorageKey`), like the per-camera documents. A pointer to the hub last loaded lets
 * the background task — which starts before any screen binds a hub — find the document it must read.
 *
 * A read that FAILS is "unknown", never "nothing chosen": `loaded` stays false, nobody acts on the defaults, and the
 * next caller reads again (planning#1317).
 */
import AsyncStorage from '@react-native-async-storage/async-storage'
import { create } from 'zustand'
import { log } from '../lib/logger.js'
import { scopedStorageKey } from '../store/server-scope.js'
import { dropHeldFixes } from './held-fixes.js'
import { finishPendingClear } from './pending-clear.js'
import { DEFAULT_SETTINGS, parseSettings, SETTINGS_STORAGE_KEY, type PersonalDeviceSettings } from './settings.js'

/** The hub whose document the background task reads. */
export const ACTIVE_HUB_STORAGE_KEY = 'dominevo.v2.personal-device.active-hub'

interface SettingsState {
  readonly serverId: string | null
  readonly settings: PersonalDeviceSettings
  /** The document of `serverId` has been read: before that the defaults mean nothing. */
  readonly loaded: boolean
}

export const usePersonalDeviceStore = create<SettingsState>(() => ({
  serverId: null,
  settings: DEFAULT_SETTINGS,
  loaded: false,
}))

/** One write at a time: two quick toggles must not land out of order. */
let writes: Promise<void> = Promise.resolve()
/** How often each hub's settings were cleared in this process. */
const clears = new Map<string, number>()

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/** Changes when a hub's settings are cleared: work begun under an earlier value writes and sends nothing more. */
export function settingsEpoch(serverId: string): number {
  return clears.get(serverId) ?? 0
}

/**
 * For work that waits for the hub and then writes a registration: the answer turns false once the person signed out,
 * or once the store answers for another hub.
 */
export function sameRegistrationHolder(): () => boolean {
  const { serverId } = usePersonalDeviceStore.getState()
  const epoch = serverId === null ? 0 : settingsEpoch(serverId)
  return () => usePersonalDeviceStore.getState().serverId === serverId && (serverId === null || settingsEpoch(serverId) === epoch)
}

function parseDocument(raw: string): PersonalDeviceSettings {
  try {
    return parseSettings(JSON.parse(raw))
  } catch {
    // It was read and it is broken: reading it again gives the same, so the choices start over.
    log.warn('personal-device', 'stored settings are damaged, defaults used')
    return DEFAULT_SETTINGS
  }
}

/** The hub the background delivery works for: the one in use, else (nothing loaded yet) the last one. */
export async function readDeliveryOwner(): Promise<string | null> {
  return usePersonalDeviceStore.getState().serverId ?? (await AsyncStorage.getItem(ACTIVE_HUB_STORAGE_KEY))
}

/** null = the phone could not say. */
async function read(serverId: string): Promise<PersonalDeviceSettings | null> {
  try {
    await writes
    // What a sign-out could not delete is somebody's past: it goes first, or nothing is read.
    if (!(await finishPendingClear(serverId, readDeliveryOwner))) throw new Error('the last sign-out is not finished')
    const raw = await AsyncStorage.getItem(scopedStorageKey(SETTINGS_STORAGE_KEY, serverId))
    return raw === null ? DEFAULT_SETTINGS : parseDocument(raw)
  } catch (error: unknown) {
    log.warn('personal-device', 'settings could not be read, nothing is decided until they can', { error: errorText(error) })
    return null
  }
}

/** The loaded settings of `serverId`; null while another hub's are loaded or this hub's are unknown. */
export function loadedSettingsOf(serverId: string): PersonalDeviceSettings | null {
  const state = usePersonalDeviceStore.getState()
  return state.loaded && state.serverId === serverId ? state.settings : null
}

/**
 * Make `serverId` the hub the store answers for. A second call for the same hub is free. null = its settings could
 * not be read: unknown, and read again by the next call.
 */
export async function loadPersonalDeviceSettings(serverId: string): Promise<PersonalDeviceSettings | null> {
  const known = loadedSettingsOf(serverId)
  if (known !== null) return known
  const epoch = settingsEpoch(serverId)
  const settings = await read(serverId)
  // Cleared while it was read: what was read is gone.
  if (settingsEpoch(serverId) !== epoch) return loadPersonalDeviceSettings(serverId)
  // Another call may have loaded it meanwhile, and a choice may have been made since: that one is newer.
  const meanwhile = loadedSettingsOf(serverId)
  if (meanwhile !== null) return meanwhile
  usePersonalDeviceStore.setState({ serverId, settings: settings ?? DEFAULT_SETTINGS, loaded: settings !== null })
  if (settings === null) return null
  await AsyncStorage.setItem(ACTIVE_HUB_STORAGE_KEY, serverId).catch(() => undefined)
  return settings
}

/** The hub the background task serves when no screen has bound one. */
export async function readActiveHubPointer(): Promise<string | null> {
  const value = await AsyncStorage.getItem(ACTIVE_HUB_STORAGE_KEY).catch(() => null)
  return value !== null && value !== '' ? value : null
}

/**
 * Merge a patch into the loaded hub's settings and persist it. A no-op when no hub is loaded, and when the hub's
 * settings cannot be read: a patch over the defaults would overwrite the choices that are on disk.
 */
export async function patchPersonalDeviceSettings(patch: Partial<PersonalDeviceSettings>): Promise<PersonalDeviceSettings> {
  const { serverId, settings } = usePersonalDeviceStore.getState()
  if (serverId === null) return settings
  if (loadedSettingsOf(serverId) === null) await loadPersonalDeviceSettings(serverId)
  const current = loadedSettingsOf(serverId)
  if (current === null) {
    log.warn('personal-device', 'a choice was not saved: the settings on the phone cannot be read')
    return settings
  }
  const next = { ...current, ...patch }
  if (next.deviceId !== current.deviceId) dropHeldFixes(serverId)
  usePersonalDeviceStore.setState({ settings: next })
  writes = writes
    .then(() => AsyncStorage.setItem(scopedStorageKey(SETTINGS_STORAGE_KEY, serverId), JSON.stringify(next)))
    .catch((error: unknown) => {
      log.warn('personal-device', 'settings could not be saved', { error: errorText(error) })
    })
  await writes
  return next
}

/**
 * Forget one hub's registration: the name, the hub's id and every switch. From this call on (before it resolves)
 * nothing of it is answered or written again. Rejects when the document could not be deleted (`pending-clear.ts` tries
 * again). Not `loaded` afterwards: whoever signs in next reads an empty document.
 */
export function clearPersonalDeviceSettings(serverId: string): Promise<void> {
  clears.set(serverId, settingsEpoch(serverId) + 1)
  if (usePersonalDeviceStore.getState().serverId === serverId) usePersonalDeviceStore.setState({ settings: DEFAULT_SETTINGS, loaded: false })
  const deleted = writes.then(() => AsyncStorage.removeItem(scopedStorageKey(SETTINGS_STORAGE_KEY, serverId)))
  writes = deleted.catch(() => undefined)
  return deleted
}

/** The name the operator gave this phone on the active hub, when there is one. */
export function chosenDeviceName(): string | null {
  const name = usePersonalDeviceStore.getState().settings.deviceName
  return name !== '' ? name : null
}
