/**
 * host-window-query — adapts the app's `capQuery` to the pure `WindowQuery`
 * `playback-window-read` is written against (the embed supplies its own).
 */
import { capQueryUntyped } from '../data/cap-query.js'
import type { WindowQuery } from './playback-window-read.js'

export function capWindowQuery(client: Record<string, unknown>): WindowQuery {
  return (cap, method, input, options) => capQueryUntyped(client, cap, method, input, options)
}
