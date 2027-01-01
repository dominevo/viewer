/**
 * The kit's hub calls by runtime name: `useCapClient` and the two untyped calls every kit read and
 * write goes through. Its own module so a kit piece (the settings form's folder field) can reach the
 * hub without importing the whole kit.
 */
import { useMemo } from 'react'

import { useConnection } from '../connection/ConnectionProvider.js'
import { CapUnavailableError, capMutateOrThrowUntyped, capQueryUntyped, isCapClient } from '../data/cap-query.js'
import { notConnected, sendCommand, type KitCommandOptions } from './kit-command.js'

export type { KitCommandError, KitCommandFailure, KitCommandOptions } from './kit-command.js'

type PluginCapClientArg = Parameters<typeof capQueryUntyped>[0]

// The kit's only two untyped hub calls: cap, method and input are plain runtime strings (a plugin /
// addon-declared call) — there is no literal to check. Every kit read and write goes through these.
export function pluginCapQuery(client: PluginCapClientArg, cap: string, method: string, input: object | undefined, deadlineMs: number | undefined): Promise<unknown> {
  return capQueryUntyped(client, cap, method, input, { rethrow: true, ...(deadlineMs !== undefined ? { deadlineMs } : {}) })
}

/**
 * The commands of a ringing or answered doorbell call and of this phone's push registration, and the reading of a stored
 * secret: the shell's alone. The hub sees the signed-in person either way and cannot tell an app from the shell, so they
 * are refused here (planning#1756, planning#1785).
 */
const SHELL_ONLY_COMMANDS: ReadonlySet<string> = new Set([
  'personalDeviceSelf.answerCall',
  'personalDeviceSelf.callPass',
  'personalDeviceSelf.declineCall',
  'personalDeviceApp.registerPush',
  'personalDeviceApp.updatePush',
  'personalDeviceApp.unregisterPush',
  'keychainAdmin.reveal',
])

export async function pluginCapMutate(client: PluginCapClientArg, cap: string, method: string, input: object, signal?: AbortSignal): Promise<unknown> {
  const command = `${cap}.${method}`
  if (SHELL_ONLY_COMMANDS.has(command)) throw new CapUnavailableError(`${command} is not available to an app`)
  return capMutateOrThrowUntyped(client, cap, method, input, signal)
}

export interface KitCapClient {
  /** A read, like `useCapQuery`'s: `null` when the hub has no such cap/method, a thrown error on failure or deadline. */
  query: (cap: string, method: string, input?: object, opts?: { readonly deadlineMs?: number }) => Promise<unknown>
  /** A command, sent now or not at all (host API 37): it rejects with a `KitCommandError`. */
  mutate: (cap: string, method: string, input?: object, opts?: KitCommandOptions) => Promise<unknown>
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
      mutate: async (cap, method, input, opts) => {
        const client = controller.getSystem()?.trpcClient
        if (!isCapClient(client)) throw notConnected()
        return sendCommand((signal) => pluginCapMutate(client, cap, method, input ?? {}, signal), opts)
      },
    }
  }, [controller])
}
