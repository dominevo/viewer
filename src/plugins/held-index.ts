/**
 * held-index — what the phone remembers of the copies of each app, and the pure steps over it (planning#909). The rules
 * they serve are told in `held-builds.ts`.
 */
import { isRecord } from '../data/cap-query.js'
import { CHECKSUM, mergedProofs, parseProofs, type BuildProofs } from './build-proof.js'
import { compareBuildVersions } from './build-version.js'

export interface IndexEntry {
  readonly proven: string | null
  readonly next: string | null
  /** The version each held build was listed as: a build that is a checksum does not say it. */
  readonly versions: Readonly<Record<string, string>>
  /**
   * The other version names a build was listed as while it was held, beside the one in `versions` and the one in `proofs`:
   * a new name does not hide an old one from the list of withdrawn builds. Of a withdrawn build they outlive the copy.
   */
  readonly names: Readonly<Record<string, readonly string[]>>
  /** What was signed of the held builds. An index from before it has none, and an older app reads the rest without it. */
  readonly proofs: BuildProofs
  /** Which held builds were fetched as beta and are not (yet) the stable one. */
  readonly betas: readonly string[]
  /** Builds that crashed or never came up; the latest {@link MAX_MARKS}. */
  readonly failed: readonly string[]
  /** Openings of a build that a start found unfinished. */
  readonly strikes: Readonly<Record<string, number>>
  /** Those of `failed` that only their strikes marked, and when. */
  readonly struck: Readonly<Record<string, number>>
  /** The build being opened right now, or when the process ended. */
  readonly opening: string | null
}
export type BuildIndex = Readonly<Record<string, IndexEntry>>

export const EMPTY: IndexEntry = { proven: null, next: null, versions: {}, names: {}, proofs: {}, betas: [], failed: [], strikes: {}, struck: {}, opening: null }

/** Marks kept per app: enough for the builds a hub can go back to, without growing for ever. */
const MAX_MARKS = 10
/** Unfinished openings that mark a build failed. */
export const STRIKES_TO_FAIL = 2
/** How long a mark made by strikes holds. */
export const STRUCK_FOR_MS = 24 * 60 * 60_000

export function parseIndex(text: string | null): BuildIndex {
  if (text === null) return {}
  try {
    const raw: unknown = JSON.parse(text)
    if (!isRecord(raw)) return {}
    const id = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null)
    const names = (v: unknown): Record<string, string> => (isRecord(v) ? Object.fromEntries(Object.entries(v).filter((e): e is [string, string] => typeof e[1] === 'string')) : {})
    const ids = (v: unknown): readonly string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [])
    const lists = (v: unknown): Record<string, readonly string[]> => (isRecord(v) ? Object.fromEntries(Object.entries(v).map(([k, list]): [string, readonly string[]] => [k, ids(list).filter((x) => x !== '')]).filter(([, list]) => list.length > 0)) : {})
    const counts = (v: unknown): Record<string, number> => (isRecord(v) ? Object.fromEntries(Object.entries(v).filter((e): e is [string, number] => typeof e[1] === 'number')) : {})
    return Object.fromEntries(
      Object.entries(raw).flatMap(([family, entry]) =>
        isRecord(entry)
          ? [[family, { proven: id(entry.proven), next: id(entry.next), versions: names(entry.versions), names: lists(entry.names), proofs: parseProofs(entry.proofs), betas: ids(entry.betas), failed: ids(entry.failed), strikes: counts(entry.strikes), struck: counts(entry.struck), opening: id(entry.opening) }]]
          : [],
      ),
    )
  } catch {
    // Unreadable: the copies are still on disk, and any of them opens.
    return {}
  }
}

export const without = <T>(record: Readonly<Record<string, T>>, key: string): Readonly<Record<string, T>> => Object.fromEntries(Object.entries(record).filter(([k]) => k !== key))

/** What a build is called now; `null` when nothing says it. */
export const labelOf = ({ versions }: IndexEntry, build: string): string | null => versions[build] ?? (CHECKSUM.test(build) ? null : build)

/** Every version name known of a build: what it is called now, the one listed with its signature, and those it had before. */
export const namesOf = (entry: IndexEntry, build: string): readonly string[] =>
  [...new Set([labelOf(entry, build), entry.proofs[build]?.version ?? null, ...(entry.names[build] ?? [])])].filter((name): name is string => name !== null)

/** The entry with these names of the build known too: what a change of its label or its proof would lose. */
export function named(entry: IndexEntry, build: string, names: readonly string[]): IndexEntry {
  const known = namesOf(entry, build)
  const missing = [...new Set(names)].filter((name) => !known.includes(name))
  return missing.length === 0 ? entry : { ...entry, names: { ...entry.names, [build]: [...(entry.names[build] ?? []), ...missing] } }
}

export const markFailed = (entry: IndexEntry, build: string): IndexEntry => ({
  ...entry,
  next: entry.next === build ? null : entry.next,
  failed: [...entry.failed.filter((id) => id !== build), build].slice(-MAX_MARKS),
  strikes: without(entry.strikes, build),
  struck: without(entry.struck, build),
})

/** The marks made by strikes that are over: each build gets one more try. A clock set back by a day or more ends them too. */
export function forgiven(entry: IndexEntry, now: number): IndexEntry {
  const over = Object.keys(entry.struck).filter((id) => Math.abs(now - (entry.struck[id] ?? 0)) >= STRUCK_FOR_MS)
  return over.reduce<IndexEntry>((e, id) => ({ ...e, failed: e.failed.filter((f) => f !== id), strikes: { ...e.strikes, [id]: STRIKES_TO_FAIL - 1 }, struck: without(e.struck, id) }), entry)
}

/** What a start finds: an opening the previous runtime never finished is a strike against that build. */
export function afterStart(entry: IndexEntry, now: number): IndexEntry {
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

/**
 * What is known of the copies kept under the name of the app (`here`) and under the one it had before, as one. Both
 * exist when an older version of this app ran in between: the side with the newer copy decides what opens, and of two
 * copies of one version the older app's, which ran last. Every copy stays held.
 */
export function joined(here: IndexEntry, before: IndexEntry, held: readonly string[]): IndexEntry {
  const best = ({ next, proven, failed }: IndexEntry): string | null => [next, proven].find((id) => id !== null && held.includes(id) && !failed.includes(id)) ?? null
  const [a, b] = [best(here), best(before)]
  const [versionA, versionB] = [a === null ? null : labelOf(here, a), b === null ? null : labelOf(before, b)]
  const newerHere = a !== null && (b === null || (versionA !== null && versionB !== null && compareBuildVersions(versionA, versionB) > 0))
  const [side, other] = newerHere ? [here, before] : [before, here]
  const both: IndexEntry = {
    proven: side.proven ?? other.proven,
    next: side.next,
    opening: here.opening,
    versions: { ...other.versions, ...side.versions },
    names: side.names,
    proofs: mergedProofs(side.proofs, other.proofs),
    betas: [...new Set([...other.betas, ...side.betas])],
    failed: [...new Set([...other.failed.filter((id) => id !== side.proven), ...side.failed])].slice(-MAX_MARKS),
    strikes: { ...other.strikes, ...side.strikes },
    struck: { ...other.struck, ...side.struck },
  }
  const builds = new Set([here, before].flatMap(({ versions, proofs, names }) => [versions, proofs, names].flatMap((by) => Object.keys(by))))
  return [...builds].reduce<IndexEntry>((entry, build) => named(entry, build, [...namesOf(side, build), ...namesOf(other, build)]), both)
}

export const buildKey = (family: string, build: string): string => `${family}@${build}`

/** A build is beta only while the hub lists it as beta: promoted, the same copy is the stable one. */
export const markedBeta = ({ betas }: IndexEntry, build: string, beta: boolean): readonly string[] => (betas.includes(build) === beta ? betas : beta ? [...betas, build] : betas.filter((id) => id !== build))
