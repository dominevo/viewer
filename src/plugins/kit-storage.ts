/** `useKitStorage` — see `kit-storage-model.ts`. Kept out of `viewer-kit.ts` so the model stays free of React. */
import { useMemo } from 'react'

import { asyncKvStore } from '../app/kv-async-storage.js'
import { useServer } from '../app/ServerProvider.js'
import { useMe } from '../data/use-me.js'
import { createKitStorage, type KitStorage, type KitStorageScope } from './kit-storage-model.js'

/**
 * A small async key-value store for one plugin namespace, kept on this device and keyed by the
 * active hub AND the signed-in user. `ready` is false until both are known.
 */
export function useKitStorage(namespace: string): KitStorage {
  const { server } = useServer()
  const { data: me } = useMe()
  const serverId = server?.id ?? null
  const userId = me?.id ?? null
  return useMemo(() => {
    const scope: KitStorageScope | null = serverId !== null && userId !== null ? { serverId, userId } : null
    return createKitStorage(asyncKvStore, scope, namespace)
  }, [serverId, userId, namespace])
}
