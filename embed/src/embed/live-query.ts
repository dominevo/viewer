/**
 * live-query — one read of a hub procedure addressed by router and method NAME.
 *
 * The SDK client is a proxy over every router, and the router a read lives
 * under is data (the cap's own name), so a procedure is found by name and
 * narrowed step by step — no cast. A failed read is logged with the device and
 * answers null (unknown), never an empty answer.
 */
import type { System } from '@dominevo/sdk'
import type { LiveQuery } from '../../../src/data/live-fields'
import { emitHost } from './host-bridge'

function isObjectLike(v: unknown): v is Record<string, unknown> {
  return (typeof v === 'object' || typeof v === 'function') && v !== null
}

export function liveQueryOf(system: System): LiveQuery {
  return async (router, method, input) => {
    const client: unknown = system.trpcClient
    const routerNode = isObjectLike(client) ? client[router] : undefined
    const procedure = isObjectLike(routerNode) ? routerNode[method] : undefined
    const query = isObjectLike(procedure) ? procedure.query : undefined
    if (typeof query !== 'function') return null
    try {
      return await Reflect.apply(query, procedure, [input])
    } catch (error) {
      emitHost({
        type: 'log',
        scope: 'live-read',
        msg: `live read failed: ${router}.${method}`,
        data: { deviceId: input.deviceId, error: error instanceof Error ? error.message : String(error) },
      })
      return null
    }
  }
}
