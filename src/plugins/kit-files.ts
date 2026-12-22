/** `useKitFiles` — see `kit-files-model.ts`. The thin `expo-file-system` adapter; kept out of `viewer-kit.ts` so the model stays free of React. */
import * as FileSystem from 'expo-file-system/legacy'
import { useMemo } from 'react'
import { Platform } from 'react-native'

import { useServer } from '../app/ServerProvider.js'
import { useMe } from '../data/use-me.js'
import { createKitFiles, KeyedMutex, type KitFiles, type KitFilesFs, type KitFilesScope } from './kit-files-model.js'

const DIR_NAME = 'kit-files/'

/** The legacy API maps one to one onto the port; a failed call rejects and the model types it. */
export const expoKitFilesFs: KitFilesFs = {
  makeDir: (dir) => FileSystem.makeDirectoryAsync(dir, { intermediates: true }),
  list: async (dir) => {
    const info = await FileSystem.getInfoAsync(dir)
    return info.exists ? FileSystem.readDirectoryAsync(dir) : null
  },
  stat: async (path) => {
    const info = await FileSystem.getInfoAsync(path)
    return info.exists && !info.isDirectory ? { exists: true, bytes: info.size } : { exists: false }
  },
  writeText: (path, text) => FileSystem.writeAsStringAsync(path, text, { encoding: FileSystem.EncodingType.UTF8 }),
  readText: (path) => FileSystem.readAsStringAsync(path, { encoding: FileSystem.EncodingType.UTF8 }),
  move: (from, to) => FileSystem.moveAsync({ from, to }),
  remove: (path) => FileSystem.deleteAsync(path, { idempotent: true }),
  freeBytes: () => FileSystem.getFreeDiskStorageAsync(),
}

const mutex = new KeyedMutex()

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
    const documents = FileSystem.documentDirectory
    const native = Platform.OS !== 'web' && documents !== null
    return createKitFiles({ fs: native ? expoKitFilesFs : null, root: native ? `${documents}${DIR_NAME}` : null, mutex }, scope, namespace)
  }, [serverId, userId, namespace])
}
