/**
 * kit-photo-pickers — where a photo can come from on this device (planning#1665).
 *
 * - A phone: the camera, when the native app has `expo-camera`; its photo library, when it has one
 *   (`kit-photo-library.ts`); its files, through the document picker the app always had.
 * - A browser: its own chooser, and the camera where the pointer is a finger.
 *
 * On a phone every one of them is a screen of the system: it waits until the sheet it was asked from has gone
 * (`present-after-dismiss.ts`). In a browser it may not wait: the chooser opens only from the tap itself.
 */
import * as DocumentPicker from 'expo-document-picker'
import * as FileSystem from 'expo-file-system/legacy'
import { Platform } from 'react-native'

import { MODAL_DISMISS_SETTLE_MS, waitMs } from '../activity/present-after-dismiss.js'
import { optionalModule } from '../device-cert/optional-module.js'
import { chooseWebFiles } from './kit-file-upload.js'
import type { KitImageSource, PhotoPickers, PickedPhoto, PickedPhotos } from './kit-photo-add.js'
import { base64ToBytes } from './kit-photo-bytes.js'
import type { PhotoDesk } from './kit-photo-desk.js'
import { loadPhotoLibrary, type PhotoLibrary } from './kit-photo-library.js'

type CameraModule = typeof import('expo-camera')

/** `null`: the native app was built without it. */
export function loadCamera(): CameraModule | null {
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- native, and possibly absent (optional-module.ts)
  return optionalModule<CameraModule>(() => require('expo-camera'))
}

const ANY_PHOTO = 'image/*'
const nothing = async (): Promise<void> => undefined

/** A file the system copied for the app. */
function copiedFile(uri: string, size: number | null): PickedPhoto {
  return {
    size,
    async read() {
      const bytes = base64ToBytes((await FileSystem.readAsStringAsync(uri, { encoding: FileSystem.EncodingType.Base64 })).replace(/\s/g, ''))
      if (bytes === null) throw new Error('the file could not be read')
      return bytes
    },
    release: () => FileSystem.deleteAsync(uri, { idempotent: true }),
  }
}

async function pickFiles(max: number): Promise<PickedPhotos> {
  const result = await DocumentPicker.getDocumentAsync({ type: ANY_PHOTO, multiple: max > 1, copyToCacheDirectory: true })
  return { state: 'picked', photos: result.canceled ? [] : result.assets.map(({ uri, size }) => copiedFile(uri, size ?? null)) }
}

async function takePhoto(desk: Pick<PhotoDesk, 'capture'>): Promise<PickedPhotos> {
  const result = await desk.capture()
  if (result.state === 'closed') return { state: 'picked', photos: [] }
  if (result.state !== 'taken') return result
  return { state: 'picked', photos: [{ size: result.photo.byteLength, read: async () => result.photo, release: nothing }] }
}

export interface PhonePhotoParts {
  readonly camera: boolean
  readonly library: PhotoLibrary | null
  readonly desk: Pick<PhotoDesk, 'capture'>
  readonly settle: () => Promise<void>
}

export function phonePhotoPickers({ camera, library, desk, settle }: PhonePhotoParts): PhotoPickers {
  return {
    offered: [...(camera ? ['camera' as const] : []), ...(library === null ? [] : ['library' as const]), 'files'],
    async pick(source, max) {
      await settle()
      if (source === 'camera') return takePhoto(desk)
      if (source === 'files') return pickFiles(max)
      return library === null ? { state: 'failed' } : library.pick(max)
    },
  }
}

export function webPhotoPickers(touch: boolean): PhotoPickers {
  return {
    offered: touch ? ['camera', 'library'] : ['library'],
    async pick(source: KitImageSource, max) {
      const camera = source === 'camera'
      const files = await chooseWebFiles({ accept: ANY_PHOTO, multiple: !camera && max > 1, camera })
      return { state: 'picked', photos: files.map((file) => ({ size: file.size, read: async () => new Uint8Array(await file.arrayBuffer()), release: nothing })) }
    },
  }
}

const isTouch = (): boolean => typeof globalThis.matchMedia === 'function' && globalThis.matchMedia('(pointer: coarse)').matches

export function photoPickers(desk: Pick<PhotoDesk, 'capture'>): PhotoPickers {
  if (Platform.OS === 'web') return webPhotoPickers(isTouch())
  return phonePhotoPickers({ camera: loadCamera() !== null, library: loadPhotoLibrary(), desk, settle: () => waitMs(MODAL_DISMISS_SETTLE_MS) })
}
