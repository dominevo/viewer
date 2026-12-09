/**
 * The personal-device settings of the ACTIVE hub, in memory and on the phone.
 *
 * One document per hub (`scopedStorageKey`), like the per-camera documents. A pointer to the hub last loaded lets
 * the background task — which starts before any screen binds a hub — find the document it must read.
 */
import AsyncStorage from '@react-native-async-storage/async-storage'
import { create } from 'zustand'
import { log } from '../lib/logger.js'
import { scopedStorageKey } from '../store/server-scope.js'
import { DEFAULT_SETTINGS, parseSettings, type PersonalDeviceSettings } from './settings.js'

export const SETTINGS_STORAGE_KEY = 'dominevo.v2.personal-device'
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

async function read(serverId: string): Promise<PersonalDeviceSettings> {
  try {
    const raw = await AsyncStorage.getItem(scopedStorageKey(SETTINGS_STORAGE_KEY, serverId))
    return raw === null ? DEFAULT_SETTINGS : parseSettings(JSON.parse(raw))
  } catch (error: unknown) {
    // an unreadable document is "nothing chosen yet": the defaults are the safe answer
    log.warn('personal-device', 'settings could not be read, defaults used', { error: error instanceof Error ? error.message : String(error) })
    return DEFAULT_SETTINGS
  }
}

/** Make `serverId` the hub the store answers for. A second call for the same hub is free. */
export async function loadPersonalDeviceSettings(serverId: string): Promise<PersonalDeviceSettings> {
  const state = usePersonalDeviceStore.getState()
  if (state.serverId === serverId && state.loaded) return state.settings
  const settings = await read(serverId)
  usePersonalDeviceStore.setState({ serverId, settings, loaded: true })
  await AsyncStorage.setItem(ACTIVE_HUB_STORAGE_KEY, serverId).catch(() => undefined)
  return settings
}

/** The hub the background task serves when no screen has bound one. */
export async function readActiveHubPointer(): Promise<string | null> {
  const value = await AsyncStorage.getItem(ACTIVE_HUB_STORAGE_KEY).catch(() => null)
  return value !== null && value !== '' ? value : null
}

/** Merge a patch into the loaded hub's settings and persist it. A no-op when no hub is loaded. */
export function patchPersonalDeviceSettings(patch: Partial<PersonalDeviceSettings>): Promise<PersonalDeviceSettings> {
  const { serverId, settings } = usePersonalDeviceStore.getState()
  if (serverId === null) return Promise.resolve(settings)
  const next = { ...settings, ...patch }
  usePersonalDeviceStore.setState({ settings: next })
  writes = writes
    .then(() => AsyncStorage.setItem(scopedStorageKey(SETTINGS_STORAGE_KEY, serverId), JSON.stringify(next)))
    .catch((error: unknown) => {
      log.warn('personal-device', 'settings could not be saved', { error: error instanceof Error ? error.message : String(error) })
    })
  return writes.then(() => next)
}

/** The name the operator gave this phone on the active hub, when there is one. */
export function chosenDeviceName(): string | null {
  const name = usePersonalDeviceStore.getState().settings.deviceName
  return name !== '' ? name : null
}
