/**
 * The kit's hub calls by runtime name: `useCapClient` and the two untyped calls every kit read and
 * write goes through. Its own module so a kit piece (the settings form's folder field) can reach the
 * hub without importing the whole kit.
 */
import { useMemo } from 'react'

import { useConnection } from '../connection/ConnectionProvider.js'
import { capMutateOrThrowUntyped, capQueryUntyped, isCapClient } from '../data/cap-query.js'

type PluginCapClientArg = Parameters<typeof capQueryUntyped>[0]

// The kit's only two untyped hub calls: cap, method and input are plain runtime strings (a plugin /
// addon-declared call) — there is no literal to check. Every kit read and write goes through these.
export function pluginCapQuery(client: PluginCapClientArg, cap: string, method: string, input: object | undefined, deadlineMs: number | undefined): Promise<unknown> {
  return capQueryUntyped(client, cap, method, input, { rethrow: true, ...(deadlineMs !== undefined ? { deadlineMs } : {}) })
}

export function pluginCapMutate(client: PluginCapClientArg, cap: string, method: string, input: object): Promise<unknown> {
  return capMutateOrThrowUntyped(client, cap, method, input)
}

export interface KitCapClient {
  /** A read, like `useCapQuery`'s: `null` when the hub has no such cap/method, a thrown error on failure or deadline. */
  query: (cap: string, method: string, input?: object, opts?: { readonly deadlineMs?: number }) => Promise<unknown>
  mutate: (cap: string, method: string, input?: object) => Promise<unknown>
}

/** The same calls as imperative functions, for `useQueries`, fan-out and writers that are not one hook per call. */
export function useCapClient(): KitCapClient {
  const { controller } = useConnection()
  return useMemo<KitCapClient>(() => {
    const live = () => {
      const client = controller.getSystem()?.trpcClient
      if (!isCapClient(client)) throw new Error('not connected')
      return client
    }
    return {
      query: async (cap, method, input, opts) => pluginCapQuery(live(), cap, method, input, opts?.deadlineMs),
      mutate: async (cap, method, input) => pluginCapMutate(live(), cap, method, input ?? {}),
    }
  }, [controller])
}
