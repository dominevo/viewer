/**
 * kit-files-disk — where the files of the apps are on this device: the thin `expo-file-system` adapter of
 * `kit-files-model.ts`, and the ONE mutex and holders every reader, writer and remover shares. Free of React, so the
 * session code can use it.
 */
import * as FileSystem from 'expo-file-system/legacy'
import { Platform } from 'react-native'

import { KeyedMutex, KitFilesHolders, type KitFilesDeps, type KitFilesFs } from './kit-files-model.js'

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
const holders = new KitFilesHolders()

/** The document directory's store; one without a file system on the web. */
export function kitFilesDisk(): KitFilesDeps {
  const documents = FileSystem.documentDirectory
  const native = Platform.OS !== 'web' && documents !== null
  return { fs: native ? expoKitFilesFs : null, root: native ? `${documents}${DIR_NAME}` : null, mutex, holders }
}
