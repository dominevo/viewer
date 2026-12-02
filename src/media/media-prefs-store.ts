/**
 * media-prefs-store — the media surface's own preferences, kept on this device.
 *
 * Only a preference the player really reads lives here: "play the next episode
 * automatically". In memory first, so a screen opens on the value with no
 * storage round trip; storage carries it across a restart. Unreadable storage
 * is "the default", never a throw.
 */
import { create } from 'zustand'
import AsyncStorage from '@react-native-async-storage/async-storage'

export const MEDIA_PREFS_STORAGE_KEY = 'viewer-media-prefs-v1'

export interface MediaPrefs {
  /** At the end of an episode, start the next one after the countdown. */
  readonly autoplayNext: boolean
}

export const DEFAULT_MEDIA_PREFS: MediaPrefs = { autoplayNext: true }

export function parseMediaPrefs(raw: string | null | undefined): MediaPrefs {
  if (raw === null || raw === undefined) return DEFAULT_MEDIA_PREFS
  try {
    const v: unknown = JSON.parse(raw)
    if (typeof v === 'object' && v !== null && 'autoplayNext' in v) {
      return { autoplayNext: (v as { autoplayNext: unknown }).autoplayNext !== false }
    }
  } catch {
    // fall through to the default
  }
  return DEFAULT_MEDIA_PREFS
}

interface MediaPrefsState extends MediaPrefs {
  readonly hydrated: boolean
  hydrate: () => Promise<void>
  setAutoplayNext: (value: boolean) => void
}

export const useMediaPrefsStore = create<MediaPrefsState>((set, get) => ({
  ...DEFAULT_MEDIA_PREFS,
  hydrated: false,
  hydrate: async () => {
    if (get().hydrated) return
    const raw = await AsyncStorage.getItem(MEDIA_PREFS_STORAGE_KEY).catch(() => null)
    set({ ...parseMediaPrefs(raw), hydrated: true })
  },
  setAutoplayNext: (value) => {
    set({ autoplayNext: value })
    void AsyncStorage.setItem(MEDIA_PREFS_STORAGE_KEY, JSON.stringify({ autoplayNext: value })).catch(() => undefined)
  },
}))
