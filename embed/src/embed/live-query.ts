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
import { emitDeviceLog } from './device-log'

function isObjectLike(v: unknown): v is Record<string, unknown> {
  return (typeof v === 'object' || typeof v === 'function') && v !== null
}

/** Procedures already reported as not offered, per system: a hub that lacks a
 *  method is said once per embed, not on every poll. */
const unavailableLogged = new WeakMap<System, Set<string>>()

export function liveQueryOf(system: System): LiveQuery {
  return async (router, method, input) => {
    const client: unknown = system.trpcClient
    const routerNode = isObjectLike(client) ? client[router] : undefined
    const procedure = isObjectLike(routerNode) ? routerNode[method] : undefined
    const query = isObjectLike(procedure) ? procedure.query : undefined
    if (typeof query !== 'function') {
      const said = unavailableLogged.get(system) ?? new Set<string>()
      unavailableLogged.set(system, said)
      const key = `${router}.${method}`
      if (!said.has(key)) {
        said.add(key)
        emitDeviceLog('live-read', `hub does not offer ${key}`, input.deviceId)
      }
      return null
    }
    try {
      return await Reflect.apply(query, procedure, [input])
    } catch (error) {
      emitDeviceLog('live-read', `live read failed: ${router}.${method}`, input.deviceId, {
        error: error instanceof Error ? error.message : String(error),
      })
      return null
    }
  }
}
