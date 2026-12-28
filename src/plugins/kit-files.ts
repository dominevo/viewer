/** `useKitFiles` — see `kit-files-model.ts`. Kept out of `viewer-kit.ts` so the model stays free of React. */
import { useMemo } from 'react'

import { useServer } from '../app/ServerProvider.js'
import { useMe } from '../data/use-me.js'
import { kitFilesDisk } from './kit-files-disk.js'
import { createKitFiles, type KitFiles, type KitFilesScope } from './kit-files-model.js'

/**
 * Text files for one plugin namespace, kept in the document directory (not the cache: the system may
 * clear that) and keyed by the active hub AND the signed-in user. Unavailable until both are known,
 * and on the web, which has no such file system.
 */
export function useKitFiles(namespace: string): KitFiles {
  const { server } = useServer()
  const { data: me } = useMe()
  const serverId = server?.id ?? null
  const userId = me?.id ?? null
  return useMemo(() => {
    const scope: KitFilesScope | null = serverId !== null && userId !== null ? { serverId, userId } : null
    return createKitFiles(kitFilesDisk(), scope, namespace)
  }, [serverId, userId, namespace])
}
