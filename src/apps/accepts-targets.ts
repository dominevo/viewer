/**
 * accepts-targets — the app-source entry field that lists the landing target kinds an app parses (planning#1441).
 *
 *   entry.acceptsTargets?: string[]      e.g. ['day', 'event']
 *
 * Parsed at the boundary: the published types may not carry it yet, and typed is not validated.
 */
import { isRecord } from '../data/cap-query.js'

/** A target kind: `/^[a-z][a-z0-9-]*$/`. */
export const TARGET_KIND_SYNTAX = /^[a-z][a-z0-9-]*$/

/** `entry.acceptsTargets`: the well-formed kinds of a list; `null` when the entry declares no list. */
export function parseAcceptsTargets(rawEntry: unknown): readonly string[] | null {
  if (!isRecord(rawEntry) || !Array.isArray(rawEntry.acceptsTargets)) return null
  return rawEntry.acceptsTargets.filter((kind): kind is string => typeof kind === 'string' && TARGET_KIND_SYNTAX.test(kind))
}
