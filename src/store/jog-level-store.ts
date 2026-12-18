/**
 * jog-level-store — the ↺ / ↻ jump of the recorded playback bar, per DEVICE
 * (this install; planning#1295). Absent storage is the default (10 s).
 */
import AsyncStorage from '@react-native-async-storage/async-storage'
import { create } from 'zustand'
import { DEFAULT_JOG_LEVEL_MS, parseJogLevel, type JogLevelMs } from '../recording/jog-level.js'
import { log } from '../lib/logger.js'

export const JOG_LEVEL_STORAGE_KEY = 'dominevo.v2.jog-level'

interface JogLevelState {
  readonly levelMs: JogLevelMs
  readonly hydrated: boolean
  hydrate: () => Promise<void>
  setLevel: (levelMs: JogLevelMs) => void
}

export const useJogLevelStore = create<JogLevelState>((set, get) => ({
  levelMs: DEFAULT_JOG_LEVEL_MS,
  hydrated: false,
  hydrate: async () => {
    if (get().hydrated) return
    try {
      const raw = await AsyncStorage.getItem(JOG_LEVEL_STORAGE_KEY)
      set({ levelMs: raw === null ? DEFAULT_JOG_LEVEL_MS : parseJogLevel(Number(raw)), hydrated: true })
    } catch (e) {
      log.error('playback', 'jog-level hydrate failed', { error: e instanceof Error ? e.message : String(e) })
      set({ hydrated: true })
    }
  },
  setLevel: (levelMs) => {
    set({ levelMs, hydrated: true })
    AsyncStorage.setItem(JOG_LEVEL_STORAGE_KEY, String(levelMs)).catch((e: unknown) =>
      log.error('playback', 'jog-level persist failed', { error: e instanceof Error ? e.message : String(e) }),
    )
  },
}))
