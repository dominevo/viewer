/** `useKitHubStorage` — see `kit-storage-model.ts`. Its own module so the model stays free of React. */
import { useMemo } from 'react'

import { asyncKvStore } from '../app/kv-async-storage.js'
import { useServer } from '../app/ServerProvider.js'
import { scopedStorageKey } from '../store/server-scope.js'
import { createKitHubStorage, type KitHubStorageLegacy, type KitStorage } from './kit-storage-model.js'

/** The key the Calendar's device preferences were kept under (`<base>@<hub>`), before it became an app. */
const CALENDAR_PREFS_LEGACY_KEY = 'dominevo.v2.calendar-prefs'

/** What the built-in screens kept before they became apps; read once, never written again. */
const LEGACY: readonly KitHubStorageLegacy[] = [
  { namespace: 'calendar', key: 'prefs', legacyKeyOf: (serverId) => scopedStorageKey(CALENDAR_PREFS_LEGACY_KEY, serverId) },
]

/**
 * A small async key-value store for one plugin namespace, kept on this device and keyed by the active hub only
 * (not the signed-in user: use `useKitStorage` for a per-person choice). `ready` is false until the hub is known.
 */
export function useKitHubStorage(namespace: string): KitStorage {
  const { server } = useServer()
  const serverId = server?.id ?? null
  return useMemo(() => createKitHubStorage(asyncKvStore, serverId, namespace, LEGACY), [serverId, namespace])
}
