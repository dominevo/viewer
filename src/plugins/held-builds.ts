/**
 * held-builds — the copies of each hub app kept on the phone, and which one opens (planning#909).
 *
 * A runtime opens ONE copy of an app until that copy fails: a newer copy stored meanwhile waits beside it and opens at
 * the next start. The copy that last stayed up (`proven`) is kept until a newer one has done the same. At most three
 * are held: proven, running, next.
 *
 * A copy that fails is told apart by HOW it failed:
 *  - it does not evaluate: deleted, and not wanted again in this runtime ({@link HeldBuilds.drop});
 *  - it crashes while rendering, before it ever stayed up: marked `failed` on disk ({@link HeldBuilds.crashed});
 *  - it takes the whole process with it, or hangs: nothing of ours runs then, so an `opening` marker is written BEFORE
 *    the copy is evaluated and removed once it stayed up or was left in an orderly way. A marker found at a start is a
 *    strike. The person may have quit while the app was opening, so one strike only steps aside for another copy during
 *    that run; the second marks the copy `failed`, for {@link STRUCK_FOR_MS} only: two quits in a row look the same.
 *    After it the copy has one more try, with one strike left. No app with a strike opens by itself.
 *
 * A `failed` copy is never picked, wanted or announced. It is deleted once another is held, and is opened again only
 * when the phone has nothing else and a person asks ({@link HeldBuilds.lastResort}). Staying up clears its marks.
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
  /** What a person reads as the version of each; `null` when there is no copy or nothing says it. */
  readonly runningVersion: string | null
  readonly nextVersion: string | null
  /** What is held is only a copy marked `failed`. */
  readonly broken?: true
}

interface IndexEntry {
  readonly proven: string | null
  readonly next: string | null
  /** The version each held build was listed as: a build that is a checksum does not say it. */
  readonly versions: Readonly<Record<string, string>>
  /** Builds that crashed or never came up; the latest {@link MAX_MARKS}. */
  readonly failed: readonly string[]
  /** Openings of a build that a start found unfinished. */
  readonly strikes: Readonly<Record<string, number>>
  /** Those of `failed` that only their strikes marked, and when. */
  readonly struck: Readonly<Record<string, number>>
  /** The build being opened right now, or when the process ended. */
  readonly opening: string | null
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
  /** The copies to try, best first: the one this runtime opens, then the proven one, then any other. Never a failed one. */
  candidates(family: string): Promise<readonly string[]>
  /** The failed copies still on the phone: all there is to open when nothing better can be had. */
  lastResort(family: string): Promise<readonly string[]>
  /** `held`: the wanted build is on the phone (running, or now set to open next). `missing`: it must be downloaded. `failed`: it does not work here. */
  want(family: string, build: string, version?: string): Promise<'held' | 'missing' | 'failed'>
  /** Whether the app may open with nobody asking: not when the copy it would open (`listed` when none is held; `null` when the hub does not say it) has a strike or failed. */
  mayOpenByItself(family: string, listed: string | null): Promise<boolean>
  /** Written before a copy is evaluated. Answers the ticket {@link closed} takes. */
  opening(family: string, build: string): Promise<number>
  /** The copy was left while the app was alive (put aside, unmounted, in the background): the unfinished opening says nothing about it. */
  closed(family: string, ticket: number): Promise<void>
  /** The runtime is about to be replaced on purpose. */
  closeAll(): Promise<void>
  /** The copy crashed while rendering. One that never stayed up is marked failed; one that has is only stepped over in this runtime. */
  crashed(family: string, build: string): Promise<void>
  /** Whether nothing says this build can be opened now: marked failed, or crashed in this runtime. */
  bad(family: string, build: string): Promise<boolean>
  /** Keep a downloaded copy beside the running one. `false` when it could not be written. */
  store(family: string, build: string, source: string, version?: string): Promise<boolean>
  /** The version a held build was listed as. */
  version(family: string, build: string): string | null
  /**
   * The hub now names builds by checksum: a copy kept under its version whose bytes hash to `build` takes that name,
   * so the change of naming downloads nothing and announces no update.
   */
  adopt(family: string, build: string, digest: (source: string) => Promise<string>): Promise<void>
  /** The copy `build` is the one on screen. */
  opened(family: string, build: string): void
  /** The copy showed its first screen and stayed up: it is the one to fall back to, and older ones go. */
  proved(family: string, build: string): Promise<void>
  /** The copy cannot be evaluated: delete it. It is not wanted again in this runtime. */
  drop(family: string, build: string): Promise<void>
  /** Whether {@link drop} removed this build in this runtime. */
  refused(family: string, build: string): boolean
}

const EMPTY: IndexEntry = { proven: null, next: null, versions: {}, failed: [], strikes: {}, struck: {}, opening: null }

/** Marks kept per app: enough for the builds a hub can go back to, without growing for ever. */
const MAX_MARKS = 10
/** Unfinished openings that mark a build failed. */
export const STRIKES_TO_FAIL = 2
/** How long a mark made by strikes holds. */
export const STRUCK_FOR_MS = 24 * 60 * 60_000

const CHECKSUM = /^[0-9a-f]{64}$/

function parseIndex(text: string | null): BuildIndex {
  if (text === null) return {}
  try {
    const raw: unknown = JSON.parse(text)
    if (!isRecord(raw)) return {}
    const id = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null)
    const names = (v: unknown): Record<string, string> => (isRecord(v) ? Object.fromEntries(Object.entries(v).filter((e): e is [string, string] => typeof e[1] === 'string')) : {})
    const ids = (v: unknown): readonly string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [])
    const counts = (v: unknown): Record<string, number> => (isRecord(v) ? Object.fromEntries(Object.entries(v).filter((e): e is [string, number] => typeof e[1] === 'number')) : {})
    return Object.fromEntries(
      Object.entries(raw).flatMap(([family, entry]) =>
        isRecord(entry)
          ? [[family, { proven: id(entry.proven), next: id(entry.next), versions: names(entry.versions), failed: ids(entry.failed), strikes: counts(entry.strikes), struck: counts(entry.struck), opening: id(entry.opening) }]]
          : [],
      ),
    )
  } catch {
    // Unreadable: the copies are still on disk, and any of them opens.
    return {}
  }
}

const without = <T>(record: Readonly<Record<string, T>>, key: string): Readonly<Record<string, T>> => Object.fromEntries(Object.entries(record).filter(([k]) => k !== key))

const markFailed = (entry: IndexEntry, build: string): IndexEntry => ({
  ...entry,
  next: entry.next === build ? null : entry.next,
  failed: [...entry.failed.filter((id) => id !== build), build].slice(-MAX_MARKS),
  strikes: without(entry.strikes, build),
  struck: without(entry.struck, build),
})

/** The marks made by strikes that are over: each build gets one more try. A clock set back by a day or more ends them too. */
function forgiven(entry: IndexEntry, now: number): IndexEntry {
  const over = Object.keys(entry.struck).filter((id) => Math.abs(now - (entry.struck[id] ?? 0)) >= STRUCK_FOR_MS)
  return over.reduce<IndexEntry>((e, id) => ({ ...e, failed: e.failed.filter((f) => f !== id), strikes: { ...e.strikes, [id]: STRIKES_TO_FAIL - 1 }, struck: without(e.struck, id) }), entry)
}

/** What a start finds: an opening the previous runtime never finished is a strike against that build. */
function afterStart(entry: IndexEntry, now: number): IndexEntry {
  const { opening } = entry
  if (opening === null) return entry
  const strikes = (entry.strikes[opening] ?? 0) + 1
  const closed = { ...entry, opening: null }
  if (strikes >= STRIKES_TO_FAIL) {
    // A build that crashed for sure stays marked for good.
    const forGood = entry.failed.includes(opening) && entry.struck[opening] === undefined
    const marked = markFailed(closed, opening)
    return forGood ? marked : { ...marked, struck: { ...marked.struck, [opening]: now } }
  }
  return { ...closed, strikes: Object.fromEntries(Object.entries({ ...without(entry.strikes, opening), [opening]: strikes }).slice(-MAX_MARKS)) }
}

export const buildKey = (family: string, build: string): string => `${family}@${build}`

export function createHeldBuilds({ cache, storage, now = Date.now }: { readonly cache: PluginCache; readonly storage: IndexStorage; readonly now?: () => number }): HeldBuilds {
  let index: BuildIndex | null = null
  const running = new Map<string, string>()
  const dropped = new Set<string>()
  /** Crashed in this runtime, whatever they did before. */
  const crashedNow = new Set<string>()
  /** By family: the build whose unfinished opening this start found. Stepped over during this run. */
  const unfinished = new Map<string, string>()
  const tickets = new Map<string, number>()
  let lastTicket = 0

  // One change at a time: the frame, the background check and the Versions screen all ask.
  let tail: Promise<unknown> = Promise.resolve()
  const inTurn = <T>(step: () => Promise<T>): Promise<T> => {
    const result = tail.then(step, step)
    tail = result.catch(() => undefined)
    return result
  }

  const persist = async (next: BuildIndex): Promise<void> => {
    try {
      await storage.write(JSON.stringify(next))
    } catch (e) {
      log.warn('plugin', 'the index of app copies could not be saved', { error: String(e) })
    }
  }
  const load = async (): Promise<BuildIndex> => {
    if (index !== null) return index
    let text: string | null = null
    try {
      text = await storage.read()
    } catch (e) {
      log.warn('plugin', 'the index of app copies could not be read', { error: String(e) })
    }
    const stored = parseIndex(text)
    const open = Object.entries(stored).filter(([, { opening }]) => opening !== null)
    index = Object.fromEntries(Object.entries(stored).map(([family, entry]) => [family, forgiven(afterStart(entry, now()), now())]))
    for (const [family, { opening }] of open) {
      if (opening === null) continue
      unfinished.set(family, opening)
      log.warn('plugin', 'the last opening of an app never finished', { family, build: opening, failed: index[family]?.failed.includes(opening) ?? false })
    }
    if (open.length > 0) await persist(index)
    return index
  }
  const entryOf = async (family: string): Promise<IndexEntry> => (await load())[family] ?? EMPTY
  const save = async (family: string, entry: IndexEntry): Promise<void> => {
    index = { ...(await load()), [family]: entry }
    await persist(index)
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
  const versionOf = (family: string, build: string | null): string | null => (build === null ? null : (index?.[family]?.versions[build] ?? (CHECKSUM.test(build) ? null : build)))
  const isBad = (family: string, entry: IndexEntry, build: string): boolean => entry.failed.includes(build) || crashedNow.has(buildKey(family, build))
  /** The copies that may open, best first. Copies stored before there was an index: the last one listed. */
  const usable = async (family: string): Promise<readonly string[]> => {
    const held = await heldOf(family)
    const entry = await entryOf(family)
    const good = [...new Set([entry.next, entry.proven, ...[...held].reverse()])].filter((id): id is string => id !== null && held.includes(id) && !isBad(family, entry, id))
    const doubtful = unfinished.get(family)
    return [...good.filter((id) => id !== doubtful), ...good.filter((id) => id === doubtful)]
  }
  const lastOnes = async (family: string): Promise<readonly string[]> => {
    const held = await heldOf(family)
    const entry = await entryOf(family)
    const bad = held.filter((id) => isBad(family, entry, id))
    return [...bad.filter((id) => id === entry.proven), ...bad.filter((id) => id !== entry.proven)]
  }
  const pick = async (family: string): Promise<string | null> => {
    const chosen = running.get(family)
    if (chosen !== undefined) return chosen
    const first = (await usable(family))[0] ?? null
    if (first !== null) running.set(family, first)
    return first
  }
  const prune = async (family: string): Promise<void> => {
    const entry = await entryOf(family)
    const keep = [entry.proven, entry.next, running.get(family)]
    const held = await heldOf(family)
    // Nothing worth keeping is held: a failed copy is better than none.
    if (!held.some((id) => keep.includes(id))) return
    for (const id of held) if (!keep.includes(id)) await cache.remove(buildKey(family, id))
    const versions = Object.fromEntries(Object.entries(entry.versions).filter(([id]) => keep.includes(id)))
    if (Object.keys(versions).length !== Object.keys(entry.versions).length) await save(family, { ...entry, versions })
  }

  return {
    inspect: (family) =>
      inTurn(async () => {
        const current = await pick(family)
        const { next } = await entryOf(family)
        const shown = current ?? (await lastOnes(family))[0] ?? null
        const waiting = next === shown ? null : next
        return { running: shown, next: waiting, runningVersion: versionOf(family, shown), nextVersion: versionOf(family, waiting), ...(current === null && shown !== null ? { broken: true } : {}) }
      }),
    candidates: (family) =>
      inTurn(async () => {
        const current = await pick(family)
        const good = await usable(family)
        return [...new Set([current, ...good])].filter((id): id is string => id !== null && good.includes(id))
      }),
    lastResort: (family) => inTurn(() => lastOnes(family)),
    bad: (family, build) => inTurn(async () => isBad(family, await entryOf(family), build)),
    mayOpenByItself: (family, listed) =>
      inTurn(async () => {
        const entry = await entryOf(family)
        if (unfinished.has(family)) return false
        const first = running.get(family) ?? (await usable(family))[0] ?? listed
        if (first === null) return entry.failed.length === 0 && Object.keys(entry.strikes).length === 0
        return !isBad(family, entry, first) && entry.strikes[first] === undefined
      }),
    opening: (family, build) =>
      inTurn(async () => {
        lastTicket += 1
        const ticket = lastTicket
        tickets.set(family, ticket)
        await save(family, { ...(await entryOf(family)), opening: build })
        return ticket
      }),
    closed: (family, ticket) =>
      inTurn(async () => {
        if (tickets.get(family) !== ticket) return
        tickets.delete(family)
        await save(family, { ...(await entryOf(family)), opening: null })
      }),
    closeAll: () =>
      inTurn(async () => {
        tickets.clear()
        index = Object.fromEntries(Object.entries(await load()).map(([family, entry]) => [family, { ...entry, opening: null }]))
        await persist(index)
      }),
    crashed: (family, build) =>
      inTurn(async () => {
        crashedNow.add(buildKey(family, build))
        tickets.delete(family)
        if (running.get(family) === build) running.delete(family)
        const entry = { ...(await entryOf(family)), opening: null }
        // Only a copy that is on the phone under this name is known to be this build.
        const condemned = entry.proven !== build && (await heldOf(family)).includes(build)
        await save(family, condemned ? markFailed(entry, build) : entry)
        if (condemned) await prune(family)
      }).catch((e: unknown) => log.warn('plugin', 'a crashed app copy could not be marked', { family, build, error: String(e) })),
    want: (family, build, version = build) =>
      inTurn(async () => {
        const current = await pick(family)
        const entry = await entryOf(family)
        if (entry.failed.includes(build)) return 'failed'
        // What runs may never have reached the disk: only the disk says it is held.
        if (!(await heldOf(family)).includes(build)) return 'missing'
        // The hub went back to what runs: a copy waiting to replace it is no longer wanted.
        const next = current !== build ? build : entry.next === build ? build : null
        // The same bytes under another version are the same copy: only what it is called moves.
        if (next !== entry.next || versionOf(family, build) !== version) await save(family, { ...entry, next, versions: { ...entry.versions, [build]: version } })
        return 'held'
      }),
    version: versionOf,
    adopt: (family, build, digest) =>
      inTurn(async () => {
        const held = await heldOf(family)
        if (held.includes(build)) return
        for (const old of held.filter((id) => !CHECKSUM.test(id))) {
          const source = await cache.get(buildKey(family, old))
          if (source === null || (await digest(source)) !== build) continue
          const renamed = (id: string | null): string | null => (id === old ? build : id)
          await cache.set(buildKey(family, build), source)
          const entry = await entryOf(family)
          const strikes = entry.strikes[old]
          const struck = entry.struck[old]
          await save(family, {
            proven: renamed(entry.proven),
            next: renamed(entry.next),
            opening: renamed(entry.opening),
            versions: { ...entry.versions, [build]: versionOf(family, old) ?? old },
            failed: entry.failed.map((id) => (id === old ? build : id)),
            strikes: strikes === undefined ? entry.strikes : { ...without(entry.strikes, old), [build]: strikes },
            struck: struck === undefined ? entry.struck : { ...without(entry.struck, old), [build]: struck },
          })
          if (unfinished.get(family) === old) unfinished.set(family, build)
          if (crashedNow.has(buildKey(family, old))) crashedNow.add(buildKey(family, build))
          if (running.get(family) === old) running.set(family, build)
          await cache.remove(buildKey(family, old))
          return
        }
      }).catch((e: unknown) => log.warn('plugin', 'an app copy could not be named by its checksum', { family, error: String(e) })),
    store: (family, build, source, version = build) =>
      inTurn(async () => {
        if (!runtimeQuiesce.admit()) return false
        const done = runtimeQuiesce.begin()
        try {
          await pick(family)
          await cache.set(buildKey(family, build), source)
          dropped.delete(buildKey(family, build))
          const entry = await entryOf(family)
          await save(family, { ...entry, next: entry.failed.includes(build) ? entry.next : build, versions: { ...entry.versions, [build]: version } })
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
        const before = await entryOf(family)
        tickets.delete(family)
        crashedNow.delete(buildKey(family, build))
        if (unfinished.get(family) === build) unfinished.delete(family)
        const entry = { ...before, opening: null, failed: before.failed.filter((id) => id !== build), strikes: without(before.strikes, build), struck: without(before.struck, build) }
        const known = before.proven === build && before.failed.length === entry.failed.length && before.strikes[build] === undefined
        if (known || !(await heldOf(family)).includes(build)) {
          if (before.opening !== null || !known) await save(family, entry)
          return
        }
        await save(family, { ...entry, proven: build, next: entry.next === build ? null : entry.next })
        await prune(family)
      }).catch((e: unknown) => log.warn('plugin', 'a healthy app copy could not be recorded', { family, build, error: String(e) })),
    drop: (family, build) =>
      inTurn(async () => {
        dropped.add(buildKey(family, build))
        if (running.get(family) === build) running.delete(family)
        const entry = await entryOf(family)
        tickets.delete(family)
        await save(family, { ...entry, opening: null, proven: entry.proven === build ? null : entry.proven, next: entry.next === build ? null : entry.next })
        await cache.remove(buildKey(family, build))
      }).catch((e: unknown) => log.warn('plugin', 'an app copy could not be removed', { family, build, error: String(e) })),
    refused: (family, build) => dropped.has(buildKey(family, build)),
  }
}
