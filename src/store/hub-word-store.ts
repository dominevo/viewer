/**
 * hub-word-store: what each hub said last of its live connection (`lib/hub-word.ts`), across launches. One per hub, and
 * of this device: it says what a view opened now may count on, before the page has a connection.
 */
import AsyncStorage from '@react-native-async-storage/async-storage'
import { create } from 'zustand'

import { log } from '../lib/logger.js'
import { featuresOf } from '../lib/hub-word.js'
import { onServerScopeChange, scopedStorageKey, useServerScopeStore, whenServerScoped } from './server-scope.js'

export const HUB_WORD_STORAGE_KEY = 'dominevo.v2.live-hub-word'

interface HubWordState {
  /** The hub it is of. */
  readonly serverId: string | null
  /** `null`: this hub has said nothing yet. */
  readonly features: readonly string[] | null
  readonly hydrate: () => Promise<void>
  readonly heard: (features: readonly string[]) => void
}

const why = (e: unknown): string => (e instanceof Error ? e.message : String(e))

async function readOf(serverId: string): Promise<readonly string[] | null> {
  try {
    const raw = await AsyncStorage.getItem(scopedStorageKey(HUB_WORD_STORAGE_KEY, serverId))
    return raw === null ? null : featuresOf(JSON.parse(raw))
  } catch (e) {
    log.warn('live:plane', 'what the hub said last could not be read', { error: why(e) })
    return null
  }
}

/** What the hub said while the disk was read is newer. */
async function load(serverId: string): Promise<void> {
  const features = await readOf(serverId)
  if (useHubWordStore.getState().serverId !== serverId) useHubWordStore.setState({ serverId, features })
}

export const useHubWordStore = create<HubWordState>((set, get) => ({
  serverId: null,
  features: null,
  hydrate: async () => load(await whenServerScoped()),
  heard: (features) => {
    const { serverId } = useServerScopeStore.getState()
    const before = get()
    if (serverId === null) return
    if (before.serverId === serverId && JSON.stringify(before.features) === JSON.stringify(features)) return
    set({ serverId, features })
    log.info('live:plane', 'what the hub can do on its live connection', { features })
    void AsyncStorage.setItem(scopedStorageKey(HUB_WORD_STORAGE_KEY, serverId), JSON.stringify(features)).catch((e: unknown) =>
      log.warn('live:plane', 'what the hub said could not be kept', { error: why(e) }),
    )
  },
}))

/** For the configuration of a page. Of the hub in use, or nothing. */
export function knownHubFeatures(): { readonly hubFeatures?: readonly string[] } {
  const { serverId, features } = useHubWordStore.getState()
  return features === null || serverId !== useServerScopeStore.getState().serverId ? {} : { hubFeatures: features }
}

onServerScopeChange((serverId) => void load(serverId))
