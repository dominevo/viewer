/**
 * kit-photo-add — from "add a photo" to a photo that is ready to be sent (planning#1665). Pure over its ports.
 *
 * Picked, opened by the page that draws it anew, cleaned, stored: in this order, one photo after the other, and one that
 * fails does not stop the others. The original never goes further than this: it is not stored and has no id. Every
 * outcome is a value that the app has words for.
 */
import { photoFormatOf } from './kit-photo-bytes.js'
import type { PhotoDesk, ShrinkFailure } from './kit-photo-desk.js'
import type { KitImage, KitPhotoStore } from './kit-photos-model.js'

export type KitImageSource = 'camera' | 'library' | 'files'

export type KitImageProblem =
  /** The person, or the phone, does not let this app use the camera or the photos: `openSystemSettings()`. */
  | 'permission-denied'
  /** Not a photo, or one that this device cannot open. */
  | 'type-not-supported'
  | 'too-large'
  /** More were picked than were asked for: the first ones were taken. */
  | 'too-many'
  | 'storage-full'
  | 'failed'

export interface KitImagesAdded {
  readonly images: readonly KitImage[]
  /** Each one once. Empty, with no images: the person closed the picker. */
  readonly problems: readonly KitImageProblem[]
}

/** The largest original that is read: it goes through the memory of the app. */
export const PHOTO_ORIGINAL_MAX_BYTES = 25 * 1024 * 1024

/** One picked photo: read only when its turn comes. */
export interface PickedPhoto {
  /** `null`: the system did not say. */
  readonly size: number | null
  read(): Promise<Uint8Array>
  /** Deletes the copy the system made for the app. */
  release(): Promise<void>
}

export type PickedPhotos = { readonly state: 'picked'; readonly photos: readonly PickedPhoto[] } | { readonly state: 'permission-denied' } | { readonly state: 'failed' }

export interface PhotoPickers {
  /** What this app and this device have. Empty: no photo can be added here. */
  readonly offered: readonly KitImageSource[]
  pick(source: KitImageSource, max: number): Promise<PickedPhotos>
}

const PROBLEM_OF: Readonly<Record<ShrinkFailure, KitImageProblem>> = { unreadable: 'type-not-supported', 'too-large': 'too-large', failed: 'failed' }

type AddDesk = Pick<PhotoDesk, 'shrink'>

async function addOne(photo: PickedPhoto, desk: AddDesk, store: KitPhotoStore): Promise<KitImage | KitImageProblem> {
  if (photo.size !== null && photo.size > PHOTO_ORIGINAL_MAX_BYTES) return 'too-large'
  const original = await photo.read()
  if (original.byteLength > PHOTO_ORIGINAL_MAX_BYTES) return 'too-large'
  const format = photoFormatOf(original)
  if (format === null) return 'type-not-supported'
  const drawn = await desk.shrink(original, format)
  if (!drawn.ok) return PROBLEM_OF[drawn.why]
  const stored = await store.add(drawn.jpeg)
  if (stored.ok) return stored.image
  return stored.reason === 'full' ? 'storage-full' : 'failed'
}

export async function addPhotos(deps: { readonly pickers: PhotoPickers; readonly desk: AddDesk; readonly store: KitPhotoStore | null }, source: KitImageSource, max: number): Promise<KitImagesAdded> {
  const { pickers, desk, store } = deps
  if (store === null || !pickers.offered.includes(source) || !(max >= 1)) return { images: [], problems: ['failed'] }
  const picked = await pickers.pick(source, max).catch((): PickedPhotos => ({ state: 'failed' }))
  if (picked.state !== 'picked') return { images: [], problems: [picked.state] }
  const images: KitImage[] = []
  const problems = new Set<KitImageProblem>()
  for (const [at, photo] of picked.photos.entries()) {
    if (at >= max) problems.add('too-many')
    else {
      const added = await addOne(photo, desk, store).catch((): KitImageProblem => 'failed')
      if (typeof added === 'string') problems.add(added)
      else images.push(added)
    }
    await photo.release().catch(() => undefined)
  }
  return { images, problems: [...problems] }
}
