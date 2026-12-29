import { describe, expect, it } from 'vitest'

import { addPhotos, PHOTO_ORIGINAL_MAX_BYTES, type PhotoPickers, type PickedPhoto, type PickedPhotos } from '../kit-photo-add.js'
import type { ShrinkResult } from '../kit-photo-desk.js'
import type { PhotoLibrary } from '../kit-photo-library.js'
import { phonePhotoPickers } from '../kit-photo-pickers.js'
import { createKitPhotoMemory, type KitPhotoStore } from '../kit-photos-model.js'
import { PHOTO_CLEAN, PHOTO_WITH_EVERYTHING } from './kit-photo-samples.js'

let made = 0
const memory = createKitPhotoMemory({
  newId: () => {
    made += 1
    return `00000000-0000-4000-8000-${String(made).padStart(12, '0')}`
  },
  open: () => 'blob:x',
  close: () => undefined,
})
const storeOf = (): KitPhotoStore => {
  const store = memory.of(`hub:${String(made)}`, 'chat')
  if (store === null) throw new Error('no store')
  return store
}
const events: string[] = []
const picked = (name: string, bytes: Uint8Array = PHOTO_WITH_EVERYTHING, size: number | null = bytes.byteLength): PickedPhoto => ({
  size,
  read: async () => {
    events.push(`read ${name}`)
    return bytes
  },
  release: async () => void events.push(`release ${name}`),
})
const offering = (answer: PickedPhotos): PhotoPickers => ({ offered: ['library'], pick: async () => answer })
const deskSaying = (result: ShrinkResult) => ({ shrink: async () => result })
const DRAWN = deskSaying({ ok: true, jpeg: PHOTO_CLEAN })

describe('adding a photo', () => {
  it('draws it anew, stores it and deletes the copy, one after the other and no more than asked for', async () => {
    events.length = 0
    const store = storeOf()
    const photos = [picked('a'), picked('b'), picked('c')]
    const added = await addPhotos({ pickers: offering({ state: 'picked', photos }), desk: DRAWN, store }, 'library', 2)
    expect(added.problems).toEqual(['too-many'])
    expect(added.images).toMatchObject([{ width: 640, height: 480 }, { width: 640, height: 480 }])
    expect(events).toEqual(['read a', 'release a', 'read b', 'release b', 'release c'])
    expect(await store.bytes(added.images[0]?.id ?? '')).toEqual(PHOTO_CLEAN)
  })

  it('never stores the original: a page that gives back something else stores nothing', async () => {
    const pickers = offering({ state: 'picked', photos: [picked('a')] })
    const added = await addPhotos({ pickers, desk: deskSaying({ ok: true, jpeg: new Uint8Array([1]) }), store: storeOf() }, 'library', 1)
    expect(added).toEqual({ images: [], problems: ['failed'] })
  })

  it('says what is wrong, and goes on with the others', async () => {
    const text = Uint8Array.from('<svg/>', (char) => char.charCodeAt(0))
    const photos = [picked('drawing', text), picked('huge', PHOTO_CLEAN, PHOTO_ORIGINAL_MAX_BYTES + 1), picked('good'), { ...picked('lost'), read: () => Promise.reject(new Error('gone')) }]
    const added = await addPhotos({ pickers: offering({ state: 'picked', photos }), desk: DRAWN, store: storeOf() }, 'library', 4)
    expect(added.problems).toEqual(['type-not-supported', 'too-large', 'failed'])
    expect(added.images).toHaveLength(1)
    const one = offering({ state: 'picked', photos: [picked('a')] })
    expect((await addPhotos({ pickers: one, desk: deskSaying({ ok: false, why: 'unreadable' }), store: storeOf() }, 'library', 1)).problems).toEqual(['type-not-supported'])
    expect((await addPhotos({ pickers: one, desk: deskSaying({ ok: false, why: 'too-large' }), store: storeOf() }, 'library', 1)).problems).toEqual(['too-large'])
  })

  it('tells a refusal from a person who closed the picker', async () => {
    const deps = { desk: DRAWN, store: storeOf() }
    expect(await addPhotos({ ...deps, pickers: offering({ state: 'permission-denied' }) }, 'library', 1)).toEqual({ images: [], problems: ['permission-denied'] })
    expect(await addPhotos({ ...deps, pickers: offering({ state: 'picked', photos: [] }) }, 'library', 1)).toEqual({ images: [], problems: [] })
    const broken: PhotoPickers = { offered: ['library'], pick: () => Promise.reject(new Error('no')) }
    expect(await addPhotos({ ...deps, pickers: broken }, 'library', 1)).toEqual({ images: [], problems: ['failed'] })
    expect(await addPhotos({ ...deps, pickers: broken }, 'camera', 1)).toEqual({ images: [], problems: ['failed'] })
    expect(await addPhotos({ ...deps, store: null, pickers: offering({ state: 'picked', photos: [picked('a')] }) }, 'library', 1)).toEqual({ images: [], problems: ['failed'] })
  })
})

describe('where a photo comes from on a phone', () => {
  const closed = { capture: async () => ({ state: 'closed' as const }) }
  const library: PhotoLibrary = { pick: async (max) => ({ state: 'picked', photos: Array.from({ length: max }, (_, at) => picked(String(at))) }) }
  const parts = { desk: closed, settle: async () => undefined }

  it('is what the native app was built with', () => {
    expect(phonePhotoPickers({ ...parts, camera: false, library: null }).offered).toEqual(['files'])
    expect(phonePhotoPickers({ ...parts, camera: true, library: null }).offered).toEqual(['camera', 'files'])
    expect(phonePhotoPickers({ ...parts, camera: true, library }).offered).toEqual(['camera', 'library', 'files'])
  })

  it('and it is asked after the sheet it was asked from has gone', async () => {
    const order: string[] = []
    const pickers = phonePhotoPickers({
      camera: true,
      library: { pick: async (max) => (order.push('library'), library.pick(max)) },
      desk: { capture: async () => (order.push('camera'), { state: 'taken', photo: PHOTO_CLEAN }) },
      settle: async () => void order.push('settled'),
    })
    const added = await addPhotos({ pickers, desk: DRAWN, store: storeOf() }, 'library', 3)
    expect(added.images).toHaveLength(3)
    const taken = await pickers.pick('camera', 1)
    expect(taken.state === 'picked' ? await taken.photos[0]?.read() : null).toEqual(PHOTO_CLEAN)
    expect(order).toEqual(['settled', 'library', 'settled', 'camera'])
    expect(await phonePhotoPickers({ ...parts, camera: true, library: null }).pick('camera', 1)).toEqual({ state: 'picked', photos: [] })
  })
})
