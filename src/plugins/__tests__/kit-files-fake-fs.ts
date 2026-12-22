/** An in-memory `KitFilesFs` with failure injection, for the kit-files specs. */
import type { KitFilesFs, KitFilesStat } from '../kit-files-model.js'

export type FsOp = 'makeDir' | 'list' | 'stat' | 'writeText' | 'readText' | 'move' | 'remove'

export interface FakeFs extends KitFilesFs {
  readonly files: Map<string, string>
  /** Makes the next matching call of `op` reject with `error`; `once` false keeps failing. */
  failOn: (op: FsOp, when: (path: string) => boolean, error: Error, once?: boolean) => void
  /** Every call of `op`, in order. */
  readonly calls: { readonly op: FsOp; readonly path: string }[]
}

const bytesOf = (text: string): number => new TextEncoder().encode(text).length

export function createFakeFs(options: { readonly yieldEvery?: boolean } = {}): FakeFs {
  const files = new Map<string, string>()
  const dirs = new Set<string>()
  const failures: { op: FsOp; when: (path: string) => boolean; error: Error; once: boolean }[] = []
  const calls: { op: FsOp; path: string }[] = []
  const enter = async (op: FsOp, path: string): Promise<void> => {
    calls.push({ op, path })
    if (options.yieldEvery === true) await new Promise((resolve) => setTimeout(resolve, Math.floor(Math.random() * 3)))
    const index = failures.findIndex((f) => f.op === op && f.when(path))
    const failure = failures[index]
    if (failure === undefined) return
    if (failure.once) failures.splice(index, 1)
    throw failure.error
  }
  const withSlash = (dir: string): string => (dir.endsWith('/') ? dir : `${dir}/`)
  return {
    files,
    calls,
    failOn: (op, when, error, once = true) => void failures.push({ op, when, error, once }),
    makeDir: async (dir) => {
      await enter('makeDir', dir)
      dirs.add(withSlash(dir))
    },
    list: async (dir) => {
      await enter('list', dir)
      if (!dirs.has(withSlash(dir))) return null
      return [...files.keys()].filter((p) => p.startsWith(withSlash(dir)) && !p.slice(withSlash(dir).length).includes('/')).map((p) => p.slice(withSlash(dir).length))
    },
    stat: async (path): Promise<KitFilesStat> => {
      await enter('stat', path)
      const text = files.get(path)
      return text === undefined ? { exists: false } : { exists: true, bytes: bytesOf(text) }
    },
    writeText: async (path, text) => {
      await enter('writeText', path)
      files.set(path, text)
    },
    readText: async (path) => {
      await enter('readText', path)
      const text = files.get(path)
      if (text === undefined) throw new Error(`ENOENT ${path}`)
      return text
    },
    move: async (from, to) => {
      await enter('move', from)
      const text = files.get(from)
      if (text === undefined) throw new Error(`ENOENT ${from}`)
      files.set(to, text)
      files.delete(from)
    },
    remove: async (path) => {
      await enter('remove', path)
      files.delete(path)
    },
  }
}

/** The names on disk of the files directly under the first directory that holds any. */
export const diskEntries = (fs: FakeFs): string[] => [...fs.files.keys()].map((p) => p.slice(p.lastIndexOf('/') + 1))
