/**
 * trpc-query — find `<cap>.<method>.query` on the embed's untyped tRPC client.
 *
 * A tRPC client is a Proxy over a FUNCTION: `typeof client.cap` and
 * `typeof client.cap.method` are `'function'`, not `'object'`. A lookup that
 * insists on `'object'` finds nothing on a real client and reads as "this hub
 * has no such cap" — which is how the occupancy and viewers indicators drew
 * nothing in the single-camera view (planning#881).
 */
export interface QueryHandle {
  readonly run: (input?: unknown) => Promise<unknown>
}

function isProxyable(value: unknown): value is object {
  return (typeof value === 'object' && value !== null) || typeof value === 'function'
}

/** The query of `<cap>.<method>`, or `null` when the client has no such cap. */
export function findQuery(client: unknown, cap: string, method: string): QueryHandle | null {
  if (!isProxyable(client)) return null
  const router: unknown = Reflect.get(client, cap)
  if (!isProxyable(router)) return null
  const procedure: unknown = Reflect.get(router, method)
  if (!isProxyable(procedure)) return null
  const query: unknown = Reflect.get(procedure, 'query')
  if (typeof query !== 'function') return null
  return {
    run: (input) => {
      const result: unknown = input === undefined ? query.call(procedure) : query.call(procedure, input)
      return Promise.resolve(result)
    },
  }
}

/** `zoneAnalytics.getCurrentSnapshot` for one camera, or `null` on a hub without the cap. */
export function queryCurrentSnapshot(client: unknown, deviceId: number): Promise<unknown> | null {
  const handle = findQuery(client, 'zoneAnalytics', 'getCurrentSnapshot')
  return handle === null ? null : handle.run({ deviceId })
}
