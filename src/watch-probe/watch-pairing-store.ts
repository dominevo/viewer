import AsyncStorage from '@react-native-async-storage/async-storage'
import { create } from 'zustand'
import { scopedStorageKey } from '../store/server-scope.js'
import { parseStoredOutcome, type StoredOutcome, type WatchRowState } from './watch-auto-pair-policy.js'

/** The last pairing outcome, per hub (declared in `storage-levels.ts`). */
export const WATCH_PAIRING_OUTCOME_STORAGE_KEY = 'dominevo.watch-pairing-outcome.v1'

export async function loadPairingOutcome(hub: string): Promise<StoredOutcome | null> {
  return parseStoredOutcome(await AsyncStorage.getItem(scopedStorageKey(WATCH_PAIRING_OUTCOME_STORAGE_KEY, hub)).catch(() => null))
}

export function savePairingOutcome(hub: string, outcome: StoredOutcome): void {
  void AsyncStorage.setItem(scopedStorageKey(WATCH_PAIRING_OUTCOME_STORAGE_KEY, hub), JSON.stringify(outcome)).catch(() => {})
}

interface WatchPairingState {
  /** What the Apple Watch settings row shows; `hidden` until a watch with the app is known. */
  readonly row: WatchRowState
  /** Pairs now, whatever the cool-down says; a no-op while the bridge is not mounted. */
  readonly pairAgain: () => void
  readonly setRow: (row: WatchRowState) => void
  /** The bridge mounting (its `pairAgain`) or unmounting (`null`: back to hidden and inert). */
  readonly bind: (pairAgain: (() => void) | null) => void
}

const HIDDEN: WatchRowState = { kind: 'hidden' }

export const useWatchPairingStore = create<WatchPairingState>((set) => ({
  row: HIDDEN,
  pairAgain: () => {},
  setRow: (row) => set({ row }),
  bind: (pairAgain) => set(pairAgain === null ? { row: HIDDEN, pairAgain: () => {} } : { pairAgain }),
}))
