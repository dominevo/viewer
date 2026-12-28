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

export const EMPTY: IndexEntry = { proven: null, next: null, versions: {}, proofs: {}, betas: [], failed: [], strikes: {}, struck: {}, opening: null }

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
    const counts = (v: unknown): Record<string, number> => (isRecord(v) ? Object.fromEntries(Object.entries(v).filter((e): e is [string, number] => typeof e[1] === 'number')) : {})
    return Object.fromEntries(
      Object.entries(raw).flatMap(([family, entry]) =>
        isRecord(entry)
          ? [[family, { proven: id(entry.proven), next: id(entry.next), versions: names(entry.versions), proofs: parseProofs(entry.proofs), betas: ids(entry.betas), failed: ids(entry.failed), strikes: counts(entry.strikes), struck: counts(entry.struck), opening: id(entry.opening) }]]
          : [],
      ),
    )
  } catch {
    // Unreadable: the copies are still on disk, and any of them opens.
    return {}
  }
}

export const without = <T>(record: Readonly<Record<string, T>>, key: string): Readonly<Record<string, T>> => Object.fromEntries(Object.entries(record).filter(([k]) => k !== key))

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
  const label = ({ versions }: IndexEntry, id: string): string | null => versions[id] ?? (CHECKSUM.test(id) ? null : id)
  const [a, b] = [best(here), best(before)]
  const [versionA, versionB] = [a === null ? null : label(here, a), b === null ? null : label(before, b)]
  const newerHere = a !== null && (b === null || (versionA !== null && versionB !== null && compareBuildVersions(versionA, versionB) > 0))
  const [side, other] = newerHere ? [here, before] : [before, here]
  return {
    proven: side.proven ?? other.proven,
    next: side.next,
    opening: here.opening,
    versions: { ...other.versions, ...side.versions },
    proofs: mergedProofs(other.proofs, side.proofs),
    betas: [...new Set([...other.betas, ...side.betas])],
    failed: [...new Set([...other.failed.filter((id) => id !== side.proven), ...side.failed])].slice(-MAX_MARKS),
    strikes: { ...other.strikes, ...side.strikes },
    struck: { ...other.struck, ...side.struck },
  }
}

export const buildKey = (family: string, build: string): string => `${family}@${build}`

/** A build is beta only while the hub lists it as beta: promoted, the same copy is the stable one. */
export const markedBeta = ({ betas }: IndexEntry, build: string, beta: boolean): readonly string[] => (betas.includes(build) === beta ? betas : beta ? [...betas, build] : betas.filter((id) => id !== build))
