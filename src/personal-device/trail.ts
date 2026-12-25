/**
 * The trail: every position not yet accepted by the hub, oldest first (planning#1317). Pure; `trail-store.ts` keeps it
 * on disk.
 *
 * A fix enters before any attempt to send it and leaves only when the hub accepted a report that carried it. The hub
 * ignores a fix older than the one it holds, so a batch is always cut from the OLD end: a fresh fix never overtakes
 * the trail.
 */
import { fixKey, toPersonalFix, type PersonalFix } from './fix.js'
import { parseUpload, type TrailUpload } from './outstanding-upload.js'

/** The most fixes one report may carry (the hub's own limit). */
export const REPORT_MAX_FIXES = 500
/** What is kept while nothing can be sent: the newest this many, none older than this. The whole file is ~250 KB then. */
export const TRAIL_MAX_FIXES = 2_000
export const TRAIL_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000

export interface Trail {
  /** The hub's id of this phone the fixes were taken for: another registration (another person) never sends them. */
  readonly deviceId: number | null
  /** Ascending by `fixAt`. */
  readonly fixes: readonly PersonalFix[]
  /**
   * Set while the hub refuses a batch as malformed: at most this many fixes go at once, alone, until the bad one is
   * found. `null` = a full batch goes, with the other readings.
   */
  readonly limit: number | null
  /** The batch the system uploads by itself, if any (`outstanding-upload.ts`). */
  readonly upload: TrailUpload | null
}

export const EMPTY_TRAIL: Trail = { deviceId: null, fixes: [], limit: null, upload: null }

/** The trail of `deviceId`: what another registration left behind is not its own. */
export function trailOf(trail: Trail, deviceId: number): Trail {
  return trail.deviceId === deviceId ? trail : { ...EMPTY_TRAIL, deviceId }
}

export function addFixes(trail: Trail, added: readonly PersonalFix[]): Trail {
  const known = new Map(trail.fixes.map((fix) => [fixKey(fix), fix]))
  const before = known.size
  for (const fix of added) if (!known.has(fixKey(fix))) known.set(fixKey(fix), fix)
  if (known.size === before) return trail
  // A visit arrives late, stamped with its arrival or departure time: order is by time, not by arrival.
  return { ...trail, fixes: [...known.values()].sort((a, b) => a.fixAt - b.fixAt) }
}

/** Within the bounds: too old goes first, then the oldest over the count. The same object when nothing had to go. */
export function boundTrail(trail: Trail, now: number): Trail {
  const fixes = trail.fixes.filter((fix) => now - fix.fixAt <= TRAIL_MAX_AGE_MS).slice(-TRAIL_MAX_FIXES)
  return fixes.length === trail.fixes.length ? trail : { ...trail, fixes }
}

export interface TrailBatch {
  /** Oldest first; empty when the trail is. */
  readonly fixes: readonly PersonalFix[]
  /** Only positions go: the other readings are left out so that a refusal is about these fixes and nothing else. */
  readonly alone: boolean
}

export function nextBatch(trail: Trail): TrailBatch {
  if (trail.limit === null || trail.fixes.length === 0) return { fixes: trail.fixes.slice(0, REPORT_MAX_FIXES), alone: false }
  return { fixes: trail.fixes.slice(0, trail.limit), alone: true }
}

function without(trail: Trail, gone: readonly PersonalFix[]): readonly PersonalFix[] {
  const keys = new Set(gone.map(fixKey))
  return trail.fixes.filter((fix) => !keys.has(fixKey(fix)))
}

/** The hub accepted `batch`: exactly those fixes leave, whatever arrived meanwhile stays. */
export function batchAccepted(trail: Trail, batch: TrailBatch): Trail {
  if (batch.fixes.length === 0 && trail.limit === null) return trail
  return { ...trail, fixes: without(trail, batch.fixes), limit: null, upload: trail.upload?.state === 'refused' ? null : trail.upload }
}

/** A refused batch that can be cut no further: its one fix is the malformed one. */
export function isSingledOut(batch: TrailBatch): boolean {
  return batch.alone && batch.fixes.length === 1
}

/**
 * The hub refused `batch` as malformed (nothing of it was applied). Half of it goes next time, so one bad fix among
 * 500 is found in about nine reports instead of 500 (they are 10 s apart); only a fix refused on its own is deleted,
 * and for that one the caller must know that the report around it is good (`envelope-proof.ts`).
 */
export function batchRefused(trail: Trail, batch: TrailBatch): Trail {
  if (batch.fixes.length === 0) return trail
  if (isSingledOut(batch)) return { ...trail, fixes: without(trail, batch.fixes), limit: null }
  return { ...trail, limit: Math.ceil(batch.fixes.length / 2) }
}

function numberAt(raw: object, key: string): number | undefined {
  const value: unknown = Reflect.get(raw, key)
  return typeof value === 'number' ? value : undefined
}

function parseFix(raw: unknown): PersonalFix | null {
  if (typeof raw !== 'object' || raw === null) return null
  const latitude = numberAt(raw, 'latitude')
  const longitude = numberAt(raw, 'longitude')
  const timestamp = numberAt(raw, 'fixAt')
  if (latitude === undefined || longitude === undefined || timestamp === undefined) return null
  return toPersonalFix(
    { latitude, longitude, timestamp, accuracy: numberAt(raw, 'accuracy'), heading: numberAt(raw, 'heading'), speed: numberAt(raw, 'speed') },
    // Judged against the clock when it was taken; a clock set back since then does not make it wrong.
    timestamp,
  )
}

export function parseTrail(raw: unknown): Trail {
  if (typeof raw !== 'object' || raw === null) return EMPTY_TRAIL
  const fixes: unknown = Reflect.get(raw, 'fixes')
  const limit = numberAt(raw, 'limit')
  const kept = (Array.isArray(fixes) ? fixes : []).flatMap((fix: unknown) => parseFix(fix) ?? [])
  return addFixes(
    { deviceId: numberAt(raw, 'deviceId') ?? null, fixes: [], limit: limit !== undefined && Number.isInteger(limit) && limit > 0 ? limit : null, upload: parseUpload(Reflect.get(raw, 'upload')) },
    kept,
  )
}
