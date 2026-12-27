/**
 * held-builds — the copies of each hub app kept on the phone, and which one opens (planning#909).
 *
 * A runtime opens ONE copy of an app from its first question to its end: a newer copy stored meanwhile waits beside it
 * and opens at the next start. The copy that last showed a healthy first screen (`proven`) is kept until a newer one
 * has done the same, so a copy that cannot open always has one to fall back to. At most three are held: proven, running, next.
 *
 * Room for the quarantine of a build that keeps failing (a later stage): the order of {@link HeldBuilds.candidates}
 * is the only place that decides what opens.
 */
import { isRecord } from '../data/cap-query.js'
import { log } from '../lib/logger.js'
import { runtimeQuiesce } from '../lib/runtime-quiesce.js'
import type { PluginCache } from './plugin-cache.js'

export interface HeldBuild {
  /** The copy this runtime opens; `null` when the phone holds none. */
  readonly running: string | null
  /** The newer copy that opens at the next start; `null` when there is none. */
  readonly next: string | null
}

interface IndexEntry {
  readonly proven: string | null
  readonly next: string | null
}
type BuildIndex = Readonly<Record<string, IndexEntry>>

/** Where the index is persisted, as text. */
export interface IndexStorage {
  read(): Promise<string | null>
  write(text: string): Promise<void>
}

export interface HeldBuilds {
  /** What is held of a family; the first question fixes what this runtime opens. */
  inspect(family: string): Promise<HeldBuild>
  /** The copies to try, best first: the one this runtime opens, then the proven one, then any other. */
  candidates(family: string): Promise<readonly string[]>
  /** `held`: the wanted build is on the phone (running, or now set to open next). `missing`: it must be downloaded. */
  want(family: string, build: string): Promise<'held' | 'missing'>
  /** Keep a downloaded copy beside the running one. `false` when it could not be written. */
  store(family: string, build: string, source: string): Promise<boolean>
  /** The copy `build` is the one on screen. */
  opened(family: string, build: string): void
  /** The copy showed its first screen and stayed up: it is the one to fall back to, and older ones go. */
  proved(family: string, build: string): Promise<void>
  /** The copy cannot be evaluated: delete it. It is not wanted again in this runtime. */
  drop(family: string, build: string): Promise<void>
  /** Whether {@link drop} removed this build in this runtime. */
  refused(family: string, build: string): boolean
}

const EMPTY: IndexEntry = { proven: null, next: null }

function parseIndex(text: string | null): BuildIndex {
  if (text === null) return {}
  try {
    const raw: unknown = JSON.parse(text)
    if (!isRecord(raw)) return {}
    const id = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null)
    return Object.fromEntries(Object.entries(raw).flatMap(([family, entry]) => (isRecord(entry) ? [[family, { proven: id(entry.proven), next: id(entry.next) }]] : [])))
  } catch {
    // Unreadable: the copies are still on disk, and any of them opens.
    return {}
  }
}

export const buildKey = (family: string, build: string): string => `${family}@${build}`

export function createHeldBuilds({ cache, storage }: { readonly cache: PluginCache; readonly storage: IndexStorage }): HeldBuilds {
  let index: BuildIndex | null = null
  const running = new Map<string, string>()
  const dropped = new Set<string>()

  // One change at a time: the frame, the background check and the Versions screen all ask.
  let tail: Promise<unknown> = Promise.resolve()
  const inTurn = <T>(step: () => Promise<T>): Promise<T> => {
    const result = tail.then(step, step)
    tail = result.catch(() => undefined)
    return result
  }

  const load = async (): Promise<BuildIndex> => {
    if (index !== null) return index
    let text: string | null = null
    try {
      text = await storage.read()
    } catch (e) {
      log.warn('plugin', 'the index of app copies could not be read', { error: String(e) })
    }
    index = parseIndex(text)
    return index
  }
  const entryOf = async (family: string): Promise<IndexEntry> => (await load())[family] ?? EMPTY
  const save = async (family: string, entry: IndexEntry): Promise<void> => {
    index = { ...(await load()), [family]: entry }
    try {
      await storage.write(JSON.stringify(index))
    } catch (e) {
      log.warn('plugin', 'the index of app copies could not be saved', { error: String(e) })
    }
  }
  const heldOf = async (family: string): Promise<readonly string[]> => {
    try {
      const prefix = `${family}@`
      return (await cache.keys()).filter((key) => key.startsWith(prefix)).map((key) => key.slice(prefix.length))
    } catch (e) {
      log.warn('plugin', 'the app copies could not be listed', { family, error: String(e) })
      return []
    }
  }
  const pick = async (family: string): Promise<string | null> => {
    const chosen = running.get(family)
    if (chosen !== undefined) return chosen
    const held = await heldOf(family)
    const { proven, next } = await entryOf(family)
    // Copies stored before there was an index: the last one listed.
    const first = [next, proven].find((id) => id !== null && held.includes(id)) ?? held.at(-1) ?? null
    if (first !== null) running.set(family, first)
    return first
  }
  const prune = async (family: string): Promise<void> => {
    const { proven, next } = await entryOf(family)
    const keep = [proven, next, running.get(family)]
    for (const id of await heldOf(family)) if (!keep.includes(id)) await cache.remove(buildKey(family, id))
  }

  return {
    inspect: (family) =>
      inTurn(async () => {
        const current = await pick(family)
        const { next } = await entryOf(family)
        return { running: current, next: next === current ? null : next }
      }),
    candidates: (family) =>
      inTurn(async () => {
        const current = await pick(family)
        const { proven } = await entryOf(family)
        const held = await heldOf(family)
        return [...new Set([current, proven, ...held])].filter((id): id is string => id !== null && held.includes(id))
      }),
    want: (family, build) =>
      inTurn(async () => {
        const current = await pick(family)
        const entry = await entryOf(family)
        if (current === build) {
          // The hub went back to what runs: a copy waiting to replace it is no longer wanted.
          if (entry.next !== null && entry.next !== build) await save(family, { ...entry, next: null })
          return 'held'
        }
        if (!(await heldOf(family)).includes(build)) return 'missing'
        if (entry.next !== build) await save(family, { ...entry, next: build })
        return 'held'
      }),
    store: (family, build, source) =>
      inTurn(async () => {
        if (!runtimeQuiesce.admit()) return false
        const done = runtimeQuiesce.begin()
        try {
          await pick(family)
          await cache.set(buildKey(family, build), source)
          dropped.delete(buildKey(family, build))
          await save(family, { ...(await entryOf(family)), next: build })
          await prune(family)
          return true
        } catch (e) {
          log.warn('plugin', 'an app copy could not be stored', { family, build, error: String(e) })
          return false
        } finally {
          done()
        }
      }),
    opened: (family, build) => {
      running.set(family, build)
    },
    proved: (family, build) =>
      inTurn(async () => {
        const entry = await entryOf(family)
        if (entry.proven === build || !(await heldOf(family)).includes(build)) return
        await save(family, { proven: build, next: entry.next === build ? null : entry.next })
        await prune(family)
      }).catch((e: unknown) => log.warn('plugin', 'a healthy app copy could not be recorded', { family, build, error: String(e) })),
    drop: (family, build) =>
      inTurn(async () => {
        dropped.add(buildKey(family, build))
        if (running.get(family) === build) running.delete(family)
        const entry = await entryOf(family)
        await save(family, { proven: entry.proven === build ? null : entry.proven, next: entry.next === build ? null : entry.next })
        await cache.remove(buildKey(family, build))
      }).catch((e: unknown) => log.warn('plugin', 'an app copy could not be removed', { family, build, error: String(e) })),
    refused: (family, build) => dropped.has(buildKey(family, build)),
  }
}
