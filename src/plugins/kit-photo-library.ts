/**
 * kit-photo-library — the seam for the photo library of the phone (planning#1665). No module of this app reaches it: the
 * document picker shows the files of the phone, which on iOS are not its photos. With `expo-image-picker` in the native
 * app, `loadPhotoLibrary` loads it through `optionalModule` and answers a library over it; everything after the pick is
 * the same as for any other photo. Until then nobody is offered the library.
 */
import type { PickedPhotos } from './kit-photo-add.js'

export interface PhotoLibrary {
  /** Opens the system's own picker. Only photos, at most `max`. */
  pick(max: number): Promise<PickedPhotos>
}

/** `null`: this app was built without one. */
export function loadPhotoLibrary(): PhotoLibrary | null {
  return null
}
