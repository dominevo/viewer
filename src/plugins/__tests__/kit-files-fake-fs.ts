/**
 * An in-memory `KitFilesFs` (and `KitPhotosFs`) with failure injection, for the kit-files specs. It behaves like iOS where
 * that is the harder case: `move` deletes its destination first and can fail in the gap (`moveGap`),
 * and a failed `writeText` can leave partial content behind.
 */
import type { KitFilesStat } from '../kit-files-model.js'
import type { KitPhotosFs } from '../kit-photos-model.js'

export type FsOp = 'makeDir' | 'list' | 'stat' | 'writeText' | 'readText' | 'move' | 'moveGap' | 'remove' | 'freeBytes'

export interface FakeFs extends KitPhotosFs {
  readonly files: Map<string, string>
  /**
   * Makes the next matching call of `op` reject with `error` (`once` false: every one). `partial` is what a
   * failed `writeText` leaves at its path; `moveGap` fails after a `move` deleted its destination.
   */
  failOn: (op: FsOp, when: (path: string) => boolean, error: Error, once?: boolean, partial?: string) => void
  /** Parks the next matching call of `op` until the returned `release` runs: a deterministic interleaving. */
  hold: (op: FsOp, when: (path: string) => boolean) => { readonly release: () => void }
  /** What `freeBytes` answers. */
  free: number
  /** Every call, in order. */
  readonly calls: { readonly op: FsOp; readonly path: string }[]
}

interface Failure {
  readonly op: FsOp
  readonly when: (path: string) => boolean
  readonly error: Error
  readonly once: boolean
  readonly partial: string | undefined
}

const bytesOf = (text: string): number => new TextEncoder().encode(text).length

export function createFakeFs(options: { readonly yieldEvery?: boolean } = {}): FakeFs {
  const files = new Map<string, string>()
  const dirs = new Set<string>()
  const failures: Failure[] = []
  const calls: { op: FsOp; path: string }[] = []
  const holds: { op: FsOp; when: (path: string) => boolean; gate: Promise<void> }[] = []
  /** Records the call; the failure armed for it, if any, is returned for the caller to apply. */
  const enter = async (op: FsOp, path: string): Promise<Failure | undefined> => {
    calls.push({ op, path })
    if (options.yieldEvery === true) await new Promise((resolve) => setTimeout(resolve, Math.floor(Math.random() * 3)))
    const held = holds.findIndex((h) => h.op === op && h.when(path))
    if (held >= 0) await holds.splice(held, 1)[0]?.gate
    const index = failures.findIndex((f) => f.op === op && f.when(path))
    const failure = failures[index]
    if (failure !== undefined && failure.once) failures.splice(index, 1)
    return failure
  }
  const withSlash = (dir: string): string => (dir.endsWith('/') ? dir : `${dir}/`)
  const fake: FakeFs = {
    files,
    calls,
    free: Number.MAX_SAFE_INTEGER,
    hold: (op, when) => {
      let release = (): void => undefined
      const gate = new Promise<void>((resolve) => {
        release = resolve
      })
      holds.push({ op, when, gate })
      return { release }
    },
    failOn: (op, when, error, once = true, partial) => void failures.push({ op, when, error, once, partial }),
    freeBytes: async () => {
      const failure = await enter('freeBytes', '')
      if (failure !== undefined) throw failure.error
      return fake.free
    },
    makeDir: async (dir) => {
      const failure = await enter('makeDir', dir)
      if (failure !== undefined) throw failure.error
      // With its parents, as the platform is asked to.
      for (let at = withSlash(dir); at.length > 1 && !at.endsWith('://'); at = at.slice(0, at.lastIndexOf('/', at.length - 2) + 1)) dirs.add(at)
    },
    list: async (dir) => {
      const failure = await enter('list', dir)
      if (failure !== undefined) throw failure.error
      if (!dirs.has(withSlash(dir))) return null
      const inside = [...files.keys(), ...[...dirs].map((d) => d.slice(0, -1))].filter((p) => p.startsWith(withSlash(dir)))
      return inside.map((p) => p.slice(withSlash(dir).length)).filter((name) => name !== '' && !name.includes('/'))
    },
    stat: async (path): Promise<KitFilesStat> => {
      const failure = await enter('stat', path)
      if (failure !== undefined) throw failure.error
      const text = files.get(path)
      return text === undefined ? { exists: false } : { exists: true, bytes: bytesOf(text) }
    },
    writeText: async (path, text) => {
      const failure = await enter('writeText', path)
      if (failure !== undefined) {
        if (failure.partial !== undefined) files.set(path, failure.partial)
        throw failure.error
      }
      files.set(path, text)
    },
    readText: async (path) => {
      const failure = await enter('readText', path)
      if (failure !== undefined) throw failure.error
      const text = files.get(path)
      if (text === undefined) throw new Error(`ENOENT ${path}`)
      return text
    },
    // A file written from base64 is kept as that: the store reads it back the same way.
    writeBase64: (path, base64) => fake.writeText(path, base64),
    readBase64: (path) => fake.readText(path),
    move: async (from, to) => {
      const failure = await enter('move', from)
      if (failure !== undefined) throw failure.error
      const text = files.get(from)
      if (text === undefined) throw new Error(`ENOENT ${from}`)
      files.delete(to)
      const gap = await enter('moveGap', to)
      if (gap !== undefined) throw gap.error
      files.set(to, text)
      files.delete(from)
    },
    remove: async (path) => {
      const failure = await enter('remove', path)
      if (failure !== undefined) throw failure.error
      files.delete(path)
      for (const file of [...files.keys()]) if (file.startsWith(withSlash(path))) files.delete(file)
      for (const dir of [...dirs]) if (dir.startsWith(withSlash(path))) dirs.delete(dir)
    },
  }
  return fake
}

/** The names on disk of every file the fake holds. */
export const diskEntries = (fs: FakeFs): string[] => [...fs.files.keys()].map((p) => p.slice(p.lastIndexOf('/') + 1))
