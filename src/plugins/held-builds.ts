/**
 * held-builds — the copies of each hub app kept on the phone, and which one opens (planning#909).
 *
 * A runtime opens ONE copy of an app until that copy fails: a newer copy stored meanwhile waits beside it and opens at
 * the next start. The copy that last stayed up (`proven`) is kept until a newer one has done the same. At most three
 * are held: proven, running, next.
 *
 * A copy that fails is told apart by HOW it failed:
 *  - it does not evaluate: deleted, and not wanted again ({@link HeldBuilds.drop});
 *  - it crashes while rendering, before it ever stayed up: marked `failed` on disk ({@link HeldBuilds.crashed});
 *  - it takes the whole process with it, or hangs: nothing of ours runs then, so an `opening` marker is written BEFORE
 *    the copy is evaluated and removed once it stayed up or was left in an orderly way. A marker found at a start is a
 *    strike. The person may have quit while the app was opening, so one strike only steps aside for another copy during
 *    that run; the second marks the copy `failed`, for {@link STRUCK_FOR_MS} only: two quits in a row look the same.
 *    After it the copy has one more try, with one strike left. No app with a strike opens by itself.
 *
 * A copy knows whether it was fetched as beta. While this install does not follow the beta builds, one that waits is not
 * told and one that is held opens only when there is no other: what is already open is left alone (planning#909).
 *
 * A withdrawn copy (`withdrawn-builds.ts`) is treated as not here: never opened, not even as a last resort, never the
 * proven or the next one, never stored. It is deleted with the copies nothing needs, once a good one is held. It is known by
 * every version name the hub listed its bytes as while they were held, so a new name does not free it. The names are the
 * hub's word: one that never gave the withdrawn name, or changes a byte, is only stopped by a checked signature.
 *
 * A `failed` copy is never picked, wanted or announced. It is deleted once another is held, and is opened again only
 * when the phone has nothing else and a person asks ({@link HeldBuilds.lastResort}). Staying up clears its marks.
 */
import { log } from '../lib/logger.js'
import { runtimeQuiesce } from '../lib/runtime-quiesce.js'
import { betterProof, CHECKSUM, type BuildProof } from './build-proof.js'
import { createHeldFiles } from './held-files.js'
import { afterStart, buildKey, EMPTY, forgiven, joined, labelOf, markedBeta, markFailed, named, namesOf, parseIndex, without, type BuildIndex, type IndexEntry } from './held-index.js'
import type { PluginCache } from './plugin-cache.js'
import { isWithdrawnCopy } from './withdrawn-builds.js'

export interface HeldBuild {
  /** The copy this runtime opens; `null` when the phone holds none. */
  readonly running: string | null
  /** The newer copy that opens at the next start; `null` when there is none. */
  readonly next: string | null
  /** What a person reads as the version of each; `null` when there is no copy or nothing says it. */
  readonly runningVersion: string | null
  readonly nextVersion: string | null
  /** That copy is a beta. */
  readonly runningBeta?: true
  readonly nextBeta?: true
  /** What is held is only a copy marked `failed`. */
  readonly broken?: true
}

/** Where the index is persisted, as text. */
export interface IndexStorage {
  read(): Promise<string | null>
  write(text: string): Promise<void>
}

export interface HeldBuilds {
  /** The copies kept as `from` belong to `to` from now on. Asked before anything else about `to`; done once, and again by a later question what could not be done now. */
  rehome(from: string, to: string): Promise<void>
  /** What is held of a family; the first question fixes what this runtime opens. */
  inspect(family: string): Promise<HeldBuild>
  /** The copies to try, best first: the one this runtime opens, then the proven one, then any other. Never a failed one. */
  candidates(family: string): Promise<readonly string[]>
  /** The failed copies still on the phone: all there is to open when nothing better can be had. */
  lastResort(family: string): Promise<readonly string[]>
  /** `held`: the wanted build is on the phone (running, or now set to open next). `missing`: it must be downloaded. `failed`: it does not work here. */
  want(family: string, build: string, version?: string, beta?: boolean): Promise<'held' | 'missing' | 'failed'>
  /**
   * Whether the app may open with nobody asking: not when the copy it would open (`listed` when none is held; `null` when the
   * hub does not say it) has a strike, failed or was withdrawn. `gone`: the build the hub lists is a withdrawn one.
   */
  mayOpenByItself(family: string, listed: string | null, gone?: boolean): Promise<boolean>
  /** Whether what keeps it from opening by itself is that alone: a copy that failed aside, all there is to open was withdrawn. */
  onlyWithdrawn(family: string, listed: string | null, gone?: boolean): Promise<boolean>
  /** Written before a copy is evaluated. Answers the ticket {@link closed} takes. */
  opening(family: string, build: string): Promise<number>
  /** The copy was left while the app was alive (put aside, unmounted, in the background): the unfinished opening says nothing about it. */
  closed(family: string, ticket: number): Promise<void>
  /** The runtime is about to be replaced on purpose. */
  closeAll(): Promise<void>
  /** The copy crashed while rendering. One that never stayed up is marked failed; one that has is only stepped over in this runtime. */
  crashed(family: string, build: string): Promise<void>
  /** Whether something says this build cannot be opened now: marked failed, crashed in this runtime, or withdrawn. */
  bad(family: string, build: string): Promise<boolean>
  /** Keep a downloaded copy beside the running one. `false` when it could not be written, is a beta nobody follows any more, or is withdrawn. */
  store(family: string, build: string, source: string, version?: string, beta?: boolean, proof?: BuildProof): Promise<boolean>
  /** The hub lists the bytes of a held copy: what it says was signed is kept with it, unless what is kept says as much. The name it gives them is remembered either way. */
  keepProof(family: string, build: string, proof: BuildProof): Promise<void>
  /** What the hub said was signed of a held copy; `null`: not known, which is not the same as unsigned. */
  proof(family: string, build: string): BuildProof | null
  /** Whether this build is, or was, a held copy that is withdrawn, whatever the hub calls its bytes now. */
  withdrawn(family: string, build: string): boolean
  /** The version a held build was listed as. */
  version(family: string, build: string): string | null
  /** The version of the copy last on screen: in this run, else the one that last stayed up. `null` when nothing says it. */
  lastRun(family: string): Promise<string | null>
  /**
   * The hub now names builds by checksum: a copy kept under its version whose bytes hash to `build` takes that name,
   * so the change of naming downloads nothing and announces no update.
   */
  adopt(family: string, build: string, digest: (source: string) => Promise<string>): Promise<void>
  /** The copy `build` is the one on screen. */
  opened(family: string, build: string): void
  /** The copy showed its first screen and stayed up: it is the one to fall back to, and older ones go. */
  proved(family: string, build: string): Promise<void>
  /**
   * The build cannot be evaluated: its copy, if there is one, goes, and it is not wanted again in this runtime. `forGood`: these
   * ARE the bytes the hub lists, so a build named by its checksum is not wanted at later starts either. Opening the app by
   * hand with nothing else to open still tries it, and staying up clears the mark.
   */
  drop(family: string, build: string, forGood?: boolean): Promise<void>
  /** The source of a held copy; `null` when it cannot be read. */
  read(family: string, build: string): Promise<string | null>
  /** Whether {@link drop} removed this build in this runtime. */
  refused(family: string, build: string): boolean
}

export interface HeldBuildsDeps {
  readonly cache: PluginCache
  readonly storage: IndexStorage
  readonly now?: () => number
  /** Whether this install follows the beta builds now. */
  readonly followsBeta?: () => Promise<boolean>
  /** The list compiled into this app, unless a test brings another. */
  readonly withdrawn?: (family: string, version: string) => boolean
}

export function createHeldBuilds({ cache, storage, now = Date.now, followsBeta = async () => true, withdrawn = isWithdrawnCopy }: HeldBuildsDeps): HeldBuilds {
  const files = createHeldFiles(cache)
  let index: BuildIndex | null = null
  const running = new Map<string, string>()
  /** By family: the copy last on screen in this runtime. */
  const onScreen = new Map<string, string>()
  const dropped = new Set<string>()
  const rehomed = new Set<string>()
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
  const isGone = (family: string, entry: IndexEntry, build: string): boolean => namesOf(entry, build).some((version) => withdrawn(family, version))
  /** A withdrawn copy is neither the proven nor the next one, whatever the index of an app that did not know it says. */
  const inForce = (family: string, entry: IndexEntry): IndexEntry => {
    const kept = (id: string | null): string | null => (id === null || isGone(family, entry, id) ? null : id)
    const [proven, next] = [kept(entry.proven), kept(entry.next)]
    return proven === entry.proven && next === entry.next ? entry : { ...entry, proven, next }
  }
  const entryOf = async (family: string): Promise<IndexEntry> => inForce(family, (await load())[family] ?? EMPTY)
  const save = async (family: string, entry: IndexEntry): Promise<void> => {
    index = { ...(await load()), [family]: entry }
    await persist(index)
  }
  const heldOf = async (family: string): Promise<readonly string[]> => {
    try {
      return await files.builds(family)
    } catch (e) {
      log.warn('plugin', 'the app copies could not be listed', { family, error: String(e) })
      return []
    }
  }
  const versionOf = (family: string, build: string | null): string | null => (build === null ? null : labelOf(index?.[family] ?? EMPTY, build))
  const isBad = (family: string, entry: IndexEntry, build: string): boolean => entry.failed.includes(build) || crashedNow.has(buildKey(family, build))
  /** The betas among the held builds, while this install does not follow them. */
  const unfollowed = async ({ betas }: IndexEntry): Promise<readonly string[]> => (betas.length === 0 || (await followsBeta()) ? [] : betas)
  /** The copies that may open, best first. Copies stored before there was an index: the last one listed. */
  const usable = async (family: string): Promise<readonly string[]> => {
    const held = await heldOf(family)
    const entry = await entryOf(family)
    const good = [...new Set([entry.next, entry.proven, ...[...held].reverse()])].filter((id): id is string => id !== null && held.includes(id) && !isBad(family, entry, id) && !isGone(family, entry, id))
    const last = (ids: readonly string[], these: (id: string) => boolean): readonly string[] => [...ids.filter((id) => !these(id)), ...ids.filter(these)]
    const strayed = await unfollowed(entry)
    // A beta nobody follows is the very last one, also after a stable copy whose last opening never finished.
    return last(last(good, (id) => id === unfinished.get(family)), (id) => strayed.includes(id))
  }
  const lastOnes = async (family: string): Promise<readonly string[]> => {
    const held = await heldOf(family)
    const entry = await entryOf(family)
    const bad = held.filter((id) => isBad(family, entry, id) && !isGone(family, entry, id))
    return [...bad.filter((id) => id === entry.proven), ...bad.filter((id) => id !== entry.proven)]
  }
  /** The build the hub lists is one this app refuses, by its name now or by one its bytes had here. */
  const isRefusal = (family: string, entry: IndexEntry, listed: string | null, gone: boolean): boolean => gone || (listed !== null && isGone(family, entry, listed))
  /** What would open now, a failed copy aside: `null` when no copy here can. */
  const firstHere = async (family: string, entry: IndexEntry): Promise<string | null> => {
    const chosen = running.get(family)
    return chosen !== undefined && !isGone(family, entry, chosen) ? chosen : ((await usable(family))[0] ?? null)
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
    for (const id of held) if (!keep.includes(id)) await files.remove(family, id)
    const versions = Object.fromEntries(Object.entries(entry.versions).filter(([id]) => keep.includes(id)))
    const proofs = Object.fromEntries(Object.entries(entry.proofs).filter(([id]) => keep.includes(id)))
    // A withdrawn build is still known when the hub lists it again under another name.
    const gone = Object.keys({ ...entry.versions, ...entry.proofs, ...entry.names }).filter((id) => !keep.includes(id) && CHECKSUM.test(id) && isGone(family, entry, id))
    const names = Object.fromEntries([...Object.entries(entry.names).filter(([id]) => keep.includes(id)), ...gone.map((id): [string, readonly string[]] => [id, namesOf(entry, id)])])
    const betas = entry.betas.filter((id) => keep.includes(id))
    if (Object.keys(versions).length !== Object.keys(entry.versions).length || Object.keys(names).length !== Object.keys(entry.names).length || Object.keys(proofs).length !== Object.keys(entry.proofs).length || betas.length !== entry.betas.length) await save(family, { ...entry, versions, names, proofs, betas })
  }

  return {
    rehome: (from, to) =>
      inTurn(async () => {
        if (from === to || rehomed.has(from)) return
        // The files first, by name alone, and the index after them: a start that finds the work half done goes on with it.
        const all = await files.moveAll(from, to)
        const entries = await load()
        const old = entries[from]
        if (old !== undefined) {
          const left = unfinished.get(from)
          if (left !== undefined && !unfinished.has(to)) unfinished.set(to, left)
          index = { ...without(entries, from), [to]: joined(inForce(to, entries[to] ?? EMPTY), inForce(to, old), await files.builds(to)) }
          await persist(index)
        }
        if (all) rehomed.add(from)
      }).catch((e: unknown) => log.warn('plugin', 'the app copies could not be moved to the name of the app; tried again later', { from, to, error: String(e) })),
    inspect: (family) =>
      inTurn(async () => {
        const current = await pick(family)
        const entry = await entryOf(family)
        const { next, betas } = entry
        const shown = current ?? (await lastOnes(family))[0] ?? null
        const waiting = next === null || next === shown || (await unfollowed(entry)).includes(next) ? null : next
        return { running: shown, next: waiting, runningVersion: versionOf(family, shown), nextVersion: versionOf(family, waiting), ...(shown !== null && betas.includes(shown) ? { runningBeta: true } : {}), ...(waiting !== null && betas.includes(waiting) ? { nextBeta: true } : {}), ...(current === null && shown !== null ? { broken: true } : {}) }
      }),
    candidates: (family) =>
      inTurn(async () => {
        const current = await pick(family)
        const good = await usable(family)
        return [...new Set([current, ...good])].filter((id): id is string => id !== null && good.includes(id))
      }),
    lastResort: (family) => inTurn(() => lastOnes(family)),
    bad: (family, build) =>
      inTurn(async () => {
        const entry = await entryOf(family)
        return isBad(family, entry, build) || isGone(family, entry, build)
      }),
    mayOpenByItself: (family, listed, gone = false) =>
      inTurn(async () => {
        const entry = await entryOf(family)
        if (unfinished.has(family)) return false
        const here = await firstHere(family, entry)
        // Nothing would open: the person would be left in front of a refusal, at every start.
        if (here === null && isRefusal(family, entry, listed, gone)) return false
        const first = here ?? listed
        if (first === null) return entry.failed.length === 0 && Object.keys(entry.strikes).length === 0
        return !isBad(family, entry, first) && entry.strikes[first] === undefined
      }),
    onlyWithdrawn: (family, listed, gone = false) =>
      inTurn(async () => {
        const entry = await entryOf(family)
        return !unfinished.has(family) && isRefusal(family, entry, listed, gone) && (await firstHere(family, entry)) === null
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
    want: (family, build, version = build, beta = false) =>
      inTurn(async () => {
        const current = await pick(family)
        const entry = await entryOf(family)
        // Withdrawn bytes under another name are still those: the name of the copy must not move.
        if (entry.failed.includes(build) || isGone(family, entry, build)) return 'failed'
        // What runs may never have reached the disk: only the disk says it is held.
        if (!(await heldOf(family)).includes(build)) return 'missing'
        // The hub went back to what runs: a copy waiting to replace it is no longer wanted.
        const next = current !== build ? build : entry.next === build ? build : null
        // The same bytes under another version are the same copy: only what it is called moves.
        const betas = markedBeta(entry, build, beta)
        if (next !== entry.next || versionOf(family, build) !== version || betas !== entry.betas) await save(family, named({ ...entry, next, versions: { ...entry.versions, [build]: version }, betas }, build, namesOf(entry, build)))
        // A copy that waited and is not wanted any more goes.
        if (entry.next !== null && entry.next !== next) await prune(family)
        return 'held'
      }),
    version: versionOf,
    keepProof: (family, build, proof) =>
      inTurn(async () => {
        const entry = await entryOf(family)
        // Only a checksum names the bytes.
        if (!CHECKSUM.test(build)) return
        const before = entry.proofs[build]
        const kept = betterProof(before, proof)
        const known = named(kept === before ? entry : { ...entry, proofs: { ...entry.proofs, [build]: kept } }, build, [...namesOf(entry, build), proof.version])
        if (known === entry || !(await heldOf(family)).includes(build)) return
        await save(family, known)
      }).catch((e: unknown) => log.warn('plugin', 'what was signed of an app copy could not be kept', { family, build, error: String(e) })),
    proof: (family, build) => index?.[family]?.proofs[build] ?? null,
    withdrawn: (family, build) => isGone(family, index?.[family] ?? EMPTY, build),
    lastRun: (family) => inTurn(async () => versionOf(family, onScreen.get(family) ?? (await entryOf(family)).proven)),
    adopt: (family, build, digest) =>
      inTurn(async () => {
        const held = await heldOf(family)
        if (held.includes(build)) return
        for (const old of held.filter((id) => !CHECKSUM.test(id))) {
          const source = await files.read(family, old)
          if (source === null || (await digest(source)) !== build) continue
          const renamed = (id: string | null): string | null => (id === old ? build : id)
          await files.rename(family, old, build)
          const entry = await entryOf(family)
          const strikes = entry.strikes[old]
          const struck = entry.struck[old]
          await save(family, {
            proven: renamed(entry.proven),
            next: renamed(entry.next),
            opening: renamed(entry.opening),
            versions: { ...entry.versions, [build]: versionOf(family, old) ?? old },
            // A copy named by its version has none of its own.
            names: entry.names,
            proofs: entry.proofs,
            betas: entry.betas.map((id) => (id === old ? build : id)),
            failed: entry.failed.map((id) => (id === old ? build : id)),
            strikes: strikes === undefined ? entry.strikes : { ...without(entry.strikes, old), [build]: strikes },
            struck: struck === undefined ? entry.struck : { ...without(entry.struck, old), [build]: struck },
          })
          if (unfinished.get(family) === old) unfinished.set(family, build)
          if (crashedNow.has(buildKey(family, old))) crashedNow.add(buildKey(family, build))
          if (running.get(family) === old) running.set(family, build)
          return
        }
      }).catch((e: unknown) => log.warn('plugin', 'an app copy could not be named by its checksum', { family, error: String(e) })),
    store: (family, build, source, version = build, beta = false, proof) =>
      inTurn(async () => {
        if (withdrawn(family, version) || isGone(family, await entryOf(family), build)) {
          log.info('plugin', 'a withdrawn app build is not stored', { family, build, version })
          return false
        }
        if (beta && !(await followsBeta())) return false
        if (!runtimeQuiesce.admit()) return false
        const done = runtimeQuiesce.begin()
        try {
          await pick(family)
          await files.write(family, build, source)
          dropped.delete(buildKey(family, build))
          const entry = await entryOf(family)
          const stored = { ...entry, next: entry.failed.includes(build) ? entry.next : build, versions: { ...entry.versions, [build]: version }, betas: markedBeta(entry, build, beta), proofs: proof === undefined || !CHECKSUM.test(build) ? entry.proofs : { ...entry.proofs, [build]: betterProof(entry.proofs[build], proof) } }
          await save(family, named(stored, build, [...namesOf(entry, build), ...(proof === undefined ? [] : [proof.version])]))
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
      onScreen.set(family, build)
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
    drop: (family, build, forGood = false) =>
      inTurn(async () => {
        dropped.add(buildKey(family, build))
        if (running.get(family) === build) running.delete(family)
        const entry = await entryOf(family)
        tickets.delete(family)
        const gone = { ...entry, opening: null, proven: entry.proven === build ? null : entry.proven, next: entry.next === build ? null : entry.next }
        // Only a checksum names the bytes: a version may come back with others.
        await save(family, forGood && CHECKSUM.test(build) ? markFailed(gone, build) : gone)
        await files.remove(family, build)
      }).catch((e: unknown) => log.warn('plugin', 'an app copy could not be removed', { family, build, error: String(e) })),
    read: (family, build) =>
      inTurn(() => files.read(family, build)).catch((e: unknown) => {
        log.warn('plugin', 'an app copy could not be read', { family, build, error: String(e) })
        return null
      }),
    refused: (family, build) => dropped.has(buildKey(family, build)),
  }
}
