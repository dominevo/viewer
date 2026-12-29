/**
 * kit-files-disk — where the files of the apps are on this device: the thin `expo-file-system` adapter of
 * `kit-files-model.ts`, and the ONE mutex and holders every reader, writer and remover shares. Free of React, so the
 * session code can use it.
 */
import * as FileSystem from 'expo-file-system/legacy'
import { Platform } from 'react-native'

import { KeyedMutex, KitFilesHolders, type KitFilesDeps } from './kit-files-model.js'
import { KitPhotosSession, type KitPhotosDeps, type KitPhotosFs } from './kit-photos-model.js'

const DIR_NAME = 'kit-files/'

/** The legacy API maps one to one onto the port; a failed call rejects and the model types it. */
export const expoKitFilesFs: KitPhotosFs = {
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
  writeBase64: (path, base64) => FileSystem.writeAsStringAsync(path, base64, { encoding: FileSystem.EncodingType.Base64 }),
  readBase64: (path) => FileSystem.readAsStringAsync(path, { encoding: FileSystem.EncodingType.Base64 }),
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

const session = new KitPhotosSession()

/** The photos of the apps, in the same folders and the same turns as their files. `null` on the web. */
export function kitPhotosDisk(newId: () => string): KitPhotosDeps | null {
  const { fs, root } = kitFilesDisk()
  return fs === null || root === null ? null : { fs: expoKitFilesFs, root, mutex, holders, session, newId }
}
