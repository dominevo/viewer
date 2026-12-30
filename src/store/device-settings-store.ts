/**
 * device-settings-store — app switches that describe THIS DEVICE and are never
 * part of the operator's account settings.
 *
 * Debug mode raises this install's log verbosity and ships its `debug` lines to
 * the hub — a diagnostic for the phone in hand. The overlay size is a share of
 * this screen's video width. Both are DEVICE settings. The Settings segment
 * last shown is EPHEMERAL (operator decision 2026-10-21): kept in memory for
 * the session, never written ({@link DEVICE_SETTINGS_LEVELS}).
 *
 * The value on disk before the split (`settings.advanced.debugMode`) is moved
 * here ONCE by `device-local-migration.ts`, which `hydrate()` awaits first.
 */
import { create } from 'zustand'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { log } from '../lib/logger.js'
import { migrateDeviceLocalOnce } from './device-local-migration.js'
import { parseUpdateTrack, type UpdateTrack } from '../app/update-track.js'
import {
  DEFAULT_OVERLAY_SIZE,
  parseOverlaySize,
  type OverlaySize,
} from '../lib/overlay-size.js'

/** How the live picture reaches this device: the hub's own media connection, or WebRTC. */
export type LiveProtocol = 'hub' | 'webrtc'
export const LIVE_PROTOCOLS: readonly LiveProtocol[] = ['hub', 'webrtc']

export interface DeviceSettings {
  /** Debug mode: raise log verbosity (capture `debug`-level logs across live /
   *  playback / scrub) and ship them to the connected server. Off by default. */
  readonly debugMode: boolean
  /** How big the read-outs over a picture are (stream stats, device info,
   *  audio meter, occupancy, live viewers, …): a share of the stream's
   *  rendered video width, so it is a property of THIS screen. */
  readonly overlaySize: OverlaySize
  /** The OTA track chosen by hand, or `null` for the automatic one (`app/update-track.ts`). */
  readonly updatesTrackOverride: UpdateTrack | null
  /** On trial: keep one live view loaded between cameras (`live/ready-view/`). Off by default; the app only. */
  readonly readyLiveView: boolean
  /** Chosen for every camera. What the hub's connection does not have yet uses WebRTC all the same (`live/page-ticket.ts`). */
  readonly liveProtocol: LiveProtocol
  /** A proof (planning#909): offer the camera page run as a bundle. Off by default; nothing of it loads while off. */
  readonly cameraProof: boolean
}

export const DEVICE_SETTINGS_DEFAULTS: DeviceSettings = Object.freeze({
  debugMode: false,
  overlaySize: DEFAULT_OVERLAY_SIZE,
  updatesTrackOverride: null,
  readyLiveView: false,
  liveProtocol: 'webrtc',
  cameraProof: false,
})

/** Which fields are written (device) and which live in memory only. */
export const DEVICE_SETTINGS_LEVELS: Readonly<Record<keyof DeviceSettings, 'device' | 'ephemeral'>> = {
  debugMode: 'device',
  overlaySize: 'device',
  updatesTrackOverride: 'device',
  readyLiveView: 'device',
  liveProtocol: 'device',
  cameraProof: 'device',
}

/** AsyncStorage key for the persisted document. */
export const DEVICE_SETTINGS_STORAGE_KEY = '@dominevo/v2/device-settings'

function parseLiveProtocol(raw: unknown): LiveProtocol {
  return LIVE_PROTOCOLS.find((known) => known === raw) ?? DEVICE_SETTINGS_DEFAULTS.liveProtocol
}

/** Parse persisted JSON field by field. Never throws. */
export function parseDeviceSettings(raw: string | null): DeviceSettings {
  if (!raw) return DEVICE_SETTINGS_DEFAULTS
  try {
    const data: unknown = JSON.parse(raw)
    if (typeof data !== 'object' || data === null) return DEVICE_SETTINGS_DEFAULTS
    const debugMode = 'debugMode' in data ? data.debugMode : undefined
    return {
      debugMode: typeof debugMode === 'boolean' ? debugMode : DEVICE_SETTINGS_DEFAULTS.debugMode,
      overlaySize: parseOverlaySize('overlaySize' in data ? data.overlaySize : undefined),
      updatesTrackOverride: parseUpdateTrack('updatesTrackOverride' in data ? data.updatesTrackOverride : undefined),
      readyLiveView: 'readyLiveView' in data && data.readyLiveView === true,
      liveProtocol: parseLiveProtocol('liveProtocol' in data ? data.liveProtocol : undefined),
      cameraProof: 'cameraProof' in data && data.cameraProof === true,
    }
  } catch {
    return DEVICE_SETTINGS_DEFAULTS
  }
}

interface DeviceSettingsState {
  readonly settings: DeviceSettings
  readonly hydrated: boolean
  /** They are being read for the first time: what `settings` says is not yet the person's. */
  readonly isReading: boolean
  hydrate: () => Promise<void>
  setDebugMode: (on: boolean) => void
  setOverlaySize: (size: OverlaySize) => void
  setUpdatesTrackOverride: (track: UpdateTrack | null) => void
  setReadyLiveView: (on: boolean) => void
  setLiveProtocol: (protocol: LiveProtocol) => void
  setCameraProof: (on: boolean) => void
}

/** Only the device fields are written; the ephemeral ones stay in memory. */
function persist(settings: DeviceSettings): void {
  const doc = {
    debugMode: settings.debugMode,
    overlaySize: settings.overlaySize,
    updatesTrackOverride: settings.updatesTrackOverride,
    readyLiveView: settings.readyLiveView,
    liveProtocol: settings.liveProtocol,
    cameraProof: settings.cameraProof,
  }
  void AsyncStorage.setItem(DEVICE_SETTINGS_STORAGE_KEY, JSON.stringify(doc)).catch((e: unknown) => {
    log.error('settings', 'device-settings persist failed', { error: e instanceof Error ? e.message : String(e) })
  })
}

export const useDeviceSettingsStore = create<DeviceSettingsState>((set, get) => ({
  settings: DEVICE_SETTINGS_DEFAULTS,
  hydrated: false,
  isReading: false,

  hydrate: async () => {
    if (get().hydrated) return
    set({ isReading: true })
    try {
      await migrateDeviceLocalOnce()
      const raw = await AsyncStorage.getItem(DEVICE_SETTINGS_STORAGE_KEY)
      set({ settings: parseDeviceSettings(raw), hydrated: true, isReading: false })
    } catch (e) {
      log.error('settings', 'device-settings hydrate failed', { error: e instanceof Error ? e.message : String(e) })
      set({ hydrated: true, isReading: false })
    }
  },

  setDebugMode: (on) => {
    const settings: DeviceSettings = { ...get().settings, debugMode: on }
    set({ settings })
    persist(settings)
  },

  setOverlaySize: (size) => {
    if (get().settings.overlaySize === size) return
    const settings: DeviceSettings = { ...get().settings, overlaySize: size }
    set({ settings })
    persist(settings)
  },

  setUpdatesTrackOverride: (track) => {
    if (get().settings.updatesTrackOverride === track) return
    const settings: DeviceSettings = { ...get().settings, updatesTrackOverride: track }
    set({ settings })
    persist(settings)
  },

  setReadyLiveView: (on) => {
    const settings: DeviceSettings = { ...get().settings, readyLiveView: on }
    set({ settings })
    persist(settings)
  },

  setLiveProtocol: (protocol) => {
    const settings: DeviceSettings = { ...get().settings, liveProtocol: protocol }
    set({ settings })
    persist(settings)
  },

  setCameraProof: (on) => {
    const settings: DeviceSettings = { ...get().settings, cameraProof: on }
    set({ settings })
    persist(settings)
  },
}))
