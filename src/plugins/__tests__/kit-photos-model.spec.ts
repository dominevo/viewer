import { describe, expect, it } from 'vitest'

import { KeyedMutex, KitFilesHolders } from '../kit-files-model.js'
import { dropHubFiles, keepFilesOnlyOf } from '../kit-files-keeper.js'
import { createKitPhotoMemory, createKitPhotoStore, KIT_PHOTO_MAX_BYTES, KitPhotosSession, parsePhotoId, type KitPhotosDeps, type KitPhotoStore } from '../kit-photos-model.js'
import { base64ToBytes } from '../kit-photo-bytes.js'
import { createFakeFs, type FakeFs } from './kit-files-fake-fs.js'
import { PHOTO_CLEAN, PHOTO_WITH_EVERYTHING, PLACE } from './kit-photo-samples.js'

const ANNA = { serverId: 'hub-a', userId: 'anna' }
const BRUNO = { serverId: 'hub-a', userId: 'bruno' }

let made = 0
const newId = (): string => {
  made += 1
  return `00000000-0000-4000-8000-${made.toString(16).padStart(12, '0')}`
}

const device = (fs: FakeFs = createFakeFs(), session = new KitPhotosSession()): KitPhotosDeps & { readonly fs: FakeFs } => ({
  fs, session, newId, root: 'file:///docs/kit-files/', mutex: new KeyedMutex(), holders: new KitFilesHolders(),
})

async function added(store: KitPhotoStore, jpeg: Uint8Array = PHOTO_WITH_EVERYTHING): Promise<string> {
  const stored = await store.add(jpeg)
  if (!stored.ok) throw new Error(stored.reason)
  return stored.image.id
}

describe('the photos of an app on the device', () => {
  it('are stored clean, under the person, and found again by their id', async () => {
    const deps = device()
    const store = createKitPhotoStore(deps, ANNA, 'chat')
    const stored = await store.add(PHOTO_WITH_EVERYTHING)
    expect(stored).toMatchObject({ ok: true, image: { width: 640, height: 480 } })
    const id = stored.ok ? stored.image.id : ''
    const [path, base64] = [...deps.fs.files][0] ?? ['', '']
    expect(path).toMatch(/^file:\/\/\/docs\/kit-files\/hub-a\/anna\/photos\.chat\/[0-9a-f-]{36}\.new\.jpg$/)
    expect(Buffer.from(base64ToBytes(base64) ?? []).toString('latin1')).not.toContain(PLACE)
    expect(await store.find([id])).toEqual([{ id, state: 'here', uri: path }])
    expect(await store.bytes(id)).toEqual(PHOTO_CLEAN)
  })

  it('refuses what is no photo, and one larger than a hub takes', async () => {
    const deps = device()
    const store = createKitPhotoStore(deps, ANNA, 'chat')
    expect(await store.add(new Uint8Array([1, 2, 3]))).toEqual({ ok: false, reason: 'not-a-photo' })
    const large = new Uint8Array(KIT_PHOTO_MAX_BYTES + PHOTO_CLEAN.length).fill(1)
    large.set(PHOTO_CLEAN.subarray(0, -2))
    large.set([0xff, 0xd9], large.length - 2)
    expect(await store.add(large)).toEqual({ ok: false, reason: 'not-a-photo' })
    expect(deps.fs.files.size).toBe(0)
  })

  it('are nobody else’s: not another person’s, not another app’s, and no id is a path', async () => {
    const deps = device()
    const id = await added(createKitPhotoStore(deps, ANNA, 'chat'))
    expect(await createKitPhotoStore(deps, BRUNO, 'chat').find([id])).toEqual([{ id, state: 'gone' }])
    expect(await createKitPhotoStore(deps, BRUNO, 'chat').bytes(id)).toBeNull()
    expect(await createKitPhotoStore(deps, ANNA, 'notes').find([id])).toEqual([{ id, state: 'gone' }])
    for (const other of ['', 'chat', 'chat.../../x', `../chat.${id.slice(5)}`, `chat/.${id.slice(5)}`, `${id}.jpg`]) expect(parsePhotoId(other)).toBeNull()
  })

  it('go with the person and with the hub, and one that arrives late is not stored', async () => {
    const deps = device()
    const anna = createKitPhotoStore(deps, ANNA, 'chat')
    const id = await added(anna)
    await keepFilesOnlyOf(deps, 'hub-a', 'bruno')
    expect(deps.fs.files.size).toBe(0)
    expect(await anna.add(PHOTO_CLEAN)).toEqual({ ok: false, reason: 'failed' })
    expect(await anna.find([id])).toEqual([{ id, state: 'unread' }])
    await expect(anna.bytes(id)).rejects.toThrow()
    await added(createKitPhotoStore(deps, BRUNO, 'chat'))
    await dropHubFiles(deps, 'hub-a')
    expect(deps.fs.files.size).toBe(0)
  })

  it('that were attached and never kept are deleted at the next start, and the kept ones stay', async () => {
    const fs = createFakeFs()
    const before = createKitPhotoStore(device(fs), ANNA, 'chat')
    const kept = await added(before)
    const forgotten = await added(before)
    expect(await before.keep([kept])).toBe(true)
    expect(await before.keep([kept])).toBe(true)
    expect(await before.find([kept, forgotten])).toMatchObject([{ state: 'here' }, { state: 'here' }])
    fs.files.set('file:///docs/kit-files/hub-a/anna/photos.chat/~half', 'x')
    const after = createKitPhotoStore(device(fs), ANNA, 'chat')
    expect(await after.find([kept, forgotten])).toMatchObject([{ state: 'here' }, { state: 'gone' }])
    expect(fs.files.size).toBe(1)
  })

  it('are not kept when one is not there, or cannot be; the others are', async () => {
    const deps = device()
    const store = createKitPhotoStore(deps, ANNA, 'chat')
    const [first, second] = [await added(store), await added(store)]
    await store.remove([first])
    expect(await store.keep([first, second])).toBe(false)
    expect([...deps.fs.files.keys()][0]).not.toContain('.new.')
    expect(await store.keep(['chat.no-such'])).toBe(false)
    const third = await added(store)
    deps.fs.failOn('move', () => true, new Error('busy'))
    expect(await store.keep([third])).toBe(false)
  })

  it('are removed one by one, and say so when they could not be', async () => {
    const deps = device()
    const store = createKitPhotoStore(deps, ANNA, 'chat')
    const [first, second] = [await added(store), await added(store)]
    await store.keep([first])
    expect(await store.remove([first, second])).toBe(true)
    expect(deps.fs.files.size).toBe(0)
    const third = await added(store)
    deps.fs.failOn('remove', () => true, new Error('busy'))
    expect(await store.remove([third])).toBe(false)
  })

  it('that cannot be read are not gone', async () => {
    const deps = device()
    const store = createKitPhotoStore(deps, ANNA, 'chat')
    const id = await added(store)
    deps.fs.failOn('stat', () => true, new Error('busy'))
    expect(await store.find([id])).toEqual([{ id, state: 'unread' }])
    deps.fs.failOn('readText', () => true, new Error('busy'))
    await expect(store.bytes(id)).rejects.toThrow()
    expect(await store.bytes(id)).toEqual(PHOTO_CLEAN)
  })

  it('say when the device is full, and leave nothing half written', async () => {
    const deps = device()
    const store = createKitPhotoStore(deps, ANNA, 'chat')
    deps.fs.free = 10
    deps.fs.failOn('writeText', () => true, new Error('not writable'), true, 'ha')
    expect(await store.add(PHOTO_CLEAN)).toEqual({ ok: false, reason: 'full' })
    deps.fs.free = 1e9
    deps.fs.failOn('move', () => true, new Error('not writable'))
    expect(await store.add(PHOTO_CLEAN)).toEqual({ ok: false, reason: 'failed' })
    expect(deps.fs.files.size).toBe(0)
  })
})

describe('the photos of an app in a browser', () => {
  const page = () => {
    const open = new Set<string>()
    let count = 0
    const memory = createKitPhotoMemory({
      newId,
      open: () => {
        count += 1
        open.add(`blob:${String(count)}`)
        return `blob:${String(count)}`
      },
      close: (uri) => void open.delete(uri),
    })
    return { memory, open }
  }

  it('last as long as the person stays, and their addresses are given back', async () => {
    const { memory, open } = page()
    const anna = memory.of('a:anna', 'chat')
    if (anna === null) throw new Error('no store')
    const [first, second] = [await added(anna), await added(anna)]
    expect(await anna.bytes(first)).toEqual(PHOTO_CLEAN)
    expect(await anna.remove([first])).toBe(true)
    expect([await anna.keep([second]), await anna.keep([first, second])]).toEqual([true, false])
    expect(await memory.of('a:anna', 'chat')?.find([first, second])).toMatchObject([{ state: 'gone' }, { state: 'here' }])
    expect(await memory.of('a:anna', 'notes')?.find([second])).toMatchObject([{ state: 'gone' }])
    expect(open.size).toBe(1)
    const bruno = memory.of('a:bruno', 'chat')
    expect(open.size).toBe(0)
    expect(await bruno?.find([second])).toMatchObject([{ state: 'gone' }])
    expect(await anna.add(PHOTO_CLEAN)).toEqual({ ok: false, reason: 'failed' })
    await expect(anna.bytes(second)).rejects.toThrow()
    expect(memory.of(null, 'chat')).toBeNull()
  })
})
