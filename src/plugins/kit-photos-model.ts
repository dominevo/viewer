/**
 * kit-photos-model — the photos an app keeps on this device (planning#1665). Pure over the ports of `kit-files-model.ts`.
 *
 * - WHERE. `<root>/<hub>/<user>/photos.<namespace>/<uuid>.jpg`, beside the text files of the app: the folder of the
 *   person goes as a whole when another person signs in or the hub is removed (`kit-files-keeper.ts`), and the photos
 *   go with it. No namespace has a dot in its folder, so none can be this one.
 * - AN ID says the namespace and the file, and nothing about the photo. Whose it is, is not in it: it is looked up under
 *   the person signed in now, so an id of somebody else finds nothing.
 * - ONLY A CLEAN JPEG is stored (`cleanJpeg`), whoever hands it over.
 * - A photo is NEW until the app says that it keeps it (`keep`). The new ones of an earlier start of the app were
 *   attached and never sent: they are deleted at the first use.
 * - What could not be read is `unread`, never `gone`.
 */
import { bytesToBase64 } from '../lib/bytes-to-base64.js'
import { base64ToBytes, cleanJpeg } from './kit-photo-bytes.js'
import { diskName, kitFilesHubDir, type KitFilesDeps, type KitFilesFs, type KitFilesScope } from './kit-files-model.js'

/** The most bytes of one stored photo: what a hub takes. */
export const KIT_PHOTO_MAX_BYTES = 2 * 1024 * 1024
/** One app's photos of one person, together. */
export const KIT_PHOTOS_MAX_TOTAL_BYTES = 200 * 1024 * 1024

export interface KitImage {
  /** Opaque. It is what a turn of `chat` names in `images`. */
  readonly id: string
  readonly width: number
  readonly height: number
}

export type KitImageFound =
  /** `uri` is for an image of this app, on this device, for as long as it is drawn. */
  | { readonly id: string; readonly state: 'here'; readonly uri: string }
  | { readonly id: string; readonly state: 'gone' }
  | { readonly id: string; readonly state: 'unread' }

export type KitPhotoStored = { readonly ok: true; readonly image: KitImage } | { readonly ok: false; readonly reason: 'not-a-photo' | 'full' | 'failed' }

export interface KitPhotoStore {
  add(jpeg: Uint8Array): Promise<KitPhotoStored>
  find(ids: readonly string[]): Promise<readonly KitImageFound[]>
  /** `false`: one of them could not be. */
  keep(ids: readonly string[]): Promise<boolean>
  /** `false`: one of them may still be here. */
  remove(ids: readonly string[]): Promise<boolean>
  /** `null`: there is no such photo any more. Rejects when that is not known. */
  bytes(id: string): Promise<Uint8Array | null>
}

export interface KitPhotosFs extends KitFilesFs {
  writeBase64: (path: string, base64: string) => Promise<void>
  readBase64: (path: string) => Promise<string>
}

/** What this start of the app remembers about the photos. */
export class KitPhotosSession {
  /** The files added since the app started. */
  readonly added = new Set<string>()
  /** The folders whose forgotten photos were deleted. */
  readonly swept = new Set<string>()
}

export interface KitPhotosDeps extends Omit<KitFilesDeps, 'fs' | 'root'> {
  readonly fs: KitPhotosFs
  readonly root: string
  readonly session: KitPhotosSession
  readonly newId: () => string
}

const ID = /^([a-z0-9_$-]{1,120})\.([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/

export interface KitPhotoName {
  /** The namespace as its folder writes it. */
  readonly namespace: string
  readonly file: string
}

/** `null`: no id of a photo. Nothing of a path can be in one that is. */
export function parsePhotoId(id: string): KitPhotoName | null {
  const [, namespace, file] = ID.exec(id) ?? []
  return namespace === undefined || file === undefined ? null : { namespace, file }
}

export const photoNamespace = (namespace: string): string => diskName(namespace, false)

const KEPT = '.jpg'
const NEW = '.new.jpg'
const TEMP = '~'

/** `namespace` as `photoNamespace` writes it. */
export function createKitPhotoStore(deps: KitPhotosDeps, scope: KitFilesScope, namespace: string): KitPhotoStore {
  const { fs, session } = deps
  const hubDir = kitFilesHubDir(deps.root, scope.serverId)
  const dir = `${hubDir}${diskName(scope.userId, false)}/photos.${namespace}/`

  /** One at a time on this hub. `null`: somebody else is signed in there now, or the hub is gone. */
  const serial = <T>(task: () => Promise<T>): Promise<T | null> =>
    deps.mutex.run(hubDir, async () => {
      if (!deps.holders.lets(scope)) return null
      await sweep()
      return task()
    })

  /** Best effort, and tried again until it went well: nothing of what it looks for is ever listed. */
  const sweep = async (): Promise<void> => {
    if (session.swept.has(dir)) return
    try {
      for (const entry of (await fs.list(dir)) ?? []) {
        const path = `${dir}${entry}`
        if ((entry.startsWith(TEMP) || entry.endsWith(NEW)) && !session.added.has(path)) await fs.remove(path)
      }
      session.swept.add(dir)
    } catch {
      // The next call finds them again.
    }
  }

  const fileOf = (id: string): string | null => {
    const name = parsePhotoId(id)
    return name === null || name.namespace !== namespace ? null : `${dir}${name.file}`
  }

  /** `null`: there is none. */
  const pathOf = async (id: string): Promise<string | null> => {
    const file = fileOf(id)
    if (file === null) return null
    for (const path of [`${file}${KEPT}`, `${file}${NEW}`]) if ((await fs.stat(path)).exists) return path
    return null
  }

  const usedBytes = async (): Promise<number> => {
    let used = 0
    for (const entry of (await fs.list(dir)) ?? []) {
      const info = await fs.stat(`${dir}${entry}`)
      if (info.exists) used += info.bytes
    }
    return used
  }

  const each = async (ids: readonly string[], step: (id: string) => Promise<void>): Promise<boolean> => {
    const done = await serial(async () => {
      let well = true
      for (const id of ids) {
        try {
          await step(id)
        } catch {
          well = false
        }
      }
      return well
    })
    return done === true
  }

  return {
    async add(jpeg) {
      const clean = cleanJpeg(jpeg)
      if (clean === null || clean.bytes.byteLength > KIT_PHOTO_MAX_BYTES) return { ok: false, reason: 'not-a-photo' }
      const { bytes, width, height } = clean
      try {
        const stored = await serial(async (): Promise<KitPhotoStored> => {
          if ((await usedBytes()) + bytes.byteLength > KIT_PHOTOS_MAX_TOTAL_BYTES) return { ok: false, reason: 'full' }
          const file = deps.newId()
          const temp = `${dir}${TEMP}${file}`
          const path = `${dir}${file}${NEW}`
          await fs.makeDir(dir)
          try {
            await fs.writeBase64(temp, bytesToBase64(bytes))
            await fs.move(temp, path)
          } catch (error) {
            await fs.remove(temp).catch(() => undefined)
            // The system words every failed write alike, so the free space says which one it was.
            if ((await fs.freeBytes().catch(() => Number.POSITIVE_INFINITY)) < bytes.byteLength * 2) return { ok: false, reason: 'full' }
            throw error
          }
          session.added.add(path)
          return { ok: true, image: { id: `${namespace}.${file}`, width, height } }
        })
        return stored ?? { ok: false, reason: 'failed' }
      } catch {
        return { ok: false, reason: 'failed' }
      }
    },

    async find(ids) {
      const found = await serial(async () => {
        const answers: KitImageFound[] = []
        for (const id of ids) {
          try {
            const path = await pathOf(id)
            answers.push(path === null ? { id, state: 'gone' } : { id, state: 'here', uri: path })
          } catch {
            answers.push({ id, state: 'unread' })
          }
        }
        return answers
      })
      return found ?? ids.map((id) => ({ id, state: 'unread' }))
    },

    keep: (ids) =>
      each(ids, async (id) => {
        const file = fileOf(id)
        if (file !== null && (await fs.stat(`${file}${NEW}`)).exists) await fs.move(`${file}${NEW}`, `${file}${KEPT}`)
        else if (file === null || !(await fs.stat(`${file}${KEPT}`)).exists) throw new Error('there is no such photo')
      }),

    remove: (ids) =>
      each(ids, async (id) => {
        const file = fileOf(id)
        if (file === null) return
        await fs.remove(`${file}${NEW}`)
        await fs.remove(`${file}${KEPT}`)
      }),

    async bytes(id) {
      const read = await serial(async (): Promise<{ readonly bytes: Uint8Array | null }> => {
        const path = await pathOf(id)
        if (path === null) return { bytes: null }
        // Read again as strictly as it was written: what leaves the device is a clean photo whatever is on the disk.
        const clean = cleanJpeg(base64ToBytes(await fs.readBase64(path)) ?? new Uint8Array())
        if (clean === null) throw new Error('the photo cannot be read')
        return { bytes: clean.bytes }
      })
      if (read === null) throw new Error('nobody to read the photo for')
      return read.bytes
    },
  }
}

export interface KitPhotoMemoryDeps {
  readonly newId: () => string
  /** An address an image of the page can be drawn from, and the end of it. */
  readonly open: (bytes: Uint8Array) => string
  readonly close: (uri: string) => void
}

export interface KitPhotoMemory {
  /** The photos of one person. Those of anybody else are forgotten at once; `null` is nobody. */
  of(person: string | null, namespace: string): KitPhotoStore | null
}

/** Where there are no files, in a browser: as long as the page is open. */
export function createKitPhotoMemory(deps: KitPhotoMemoryDeps): KitPhotoMemory {
  let holder: string | null = null
  let photos: ReadonlyMap<string, { readonly bytes: Uint8Array; readonly uri: string }> = new Map()
  const forget = (gone: (id: string) => boolean): void => {
    for (const [id, { uri }] of photos) if (gone(id)) deps.close(uri)
    photos = new Map([...photos].filter(([id]) => !gone(id)))
  }
  return {
    of(person, namespace) {
      if (person !== holder) forget(() => true)
      holder = person
      if (person === null) return null
      const mine = (): boolean => holder === person
      const at = (id: string) => (mine() && parsePhotoId(id)?.namespace === namespace ? photos.get(id) : undefined)
      return {
        async add(jpeg) {
          const clean = cleanJpeg(jpeg)
          if (clean === null || clean.bytes.byteLength > KIT_PHOTO_MAX_BYTES) return { ok: false, reason: 'not-a-photo' }
          if (!mine()) return { ok: false, reason: 'failed' }
          const used = [...photos.values()].reduce((sum, { bytes }) => sum + bytes.byteLength, 0)
          if (used + clean.bytes.byteLength > KIT_PHOTOS_MAX_TOTAL_BYTES) return { ok: false, reason: 'full' }
          const id = `${namespace}.${deps.newId()}`
          photos = new Map([...photos, [id, { bytes: clean.bytes, uri: deps.open(clean.bytes) }]])
          return { ok: true, image: { id, width: clean.width, height: clean.height } }
        },
        async find(ids) {
          return ids.map((id): KitImageFound => {
            const photo = at(id)
            if (photo !== undefined) return { id, state: 'here', uri: photo.uri }
            return { id, state: mine() ? 'gone' : 'unread' }
          })
        },
        keep: async (ids) => mine() && ids.every((id) => at(id) !== undefined),
        async remove(ids) {
          if (mine()) forget((id) => ids.includes(id) && at(id) !== undefined)
          return mine()
        },
        async bytes(id) {
          if (!mine()) throw new Error('nobody to read the photo for')
          return at(id)?.bytes ?? null
        },
      }
    },
  }
}
