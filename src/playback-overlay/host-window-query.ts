/**
 * host-window-query — adapts the app's `capQuery` to the pure `WindowQuery`
 * `playback-window-read` is written against (the embed supplies its own).
 */
import { capQueryUntyped } from '../data/cap-query.js'
import type { WindowQuery } from './playback-window-read.js'

export function capWindowQuery(client: Record<string, unknown>): WindowQuery {
  // untyped: cap, method and input are plain runtime strings (a plugin / addon-declared call) — there is no literal to check.
  return (cap, method, input, options) => capQueryUntyped(client, cap, method, input, options)
}
