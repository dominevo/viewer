/**
 * accepts-targets — the field of an app declaration that lists the landing target kinds an app parses (planning#1441).
 *
 *   app.acceptsTargets?: string[]      e.g. ['day', 'event'], beside `entry`, never inside it
 *
 * Parsed at the boundary: the published types may not carry it yet, and typed is not validated.
 */
import { isRecord } from '../data/cap-query.js'

/** A target kind: `/^[a-z][a-z0-9-]*$/`. */
export const TARGET_KIND_SYNTAX = /^[a-z][a-z0-9-]*$/

/** `app.acceptsTargets`: the well-formed kinds of a list; `null` when the app declares no list. */
export function parseAcceptsTargets(rawApp: unknown): readonly string[] | null {
  if (!isRecord(rawApp) || !Array.isArray(rawApp.acceptsTargets)) return null
  return rawApp.acceptsTargets.filter((kind): kind is string => typeof kind === 'string' && TARGET_KIND_SYNTAX.test(kind))
}
