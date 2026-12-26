/**
 * The hub as the page's client sees it: what was asked, what is listened to, and an answer by path. Imports nothing of
 * the page, so a spec can put it in the client's place.
 */
import { TRPCUntypedClient } from '@trpc/client'

export interface HubCall {
  readonly path: string
  readonly input: unknown
}

export interface FakeHub {
  readonly serverUrl: string
  readonly tokens: string[]
  readonly calls: HubCall[]
  readonly listeners: Set<string>
  closed: boolean
}

export const hubs: FakeHub[] = []

/** Answers by path; a function may keep the caller waiting. */
export const answers = new Map<string, (input: unknown) => unknown>()

function trpcOf(hub: FakeHub): unknown {
  const ask = async (path: string, input: unknown): Promise<unknown> => {
    hub.calls.push({ path, input })
    return answers.get(path)?.(input) ?? null
  }
  // The react-query binding asks for the client behind the proxy, and wants the real class.
  const untyped: object = Object.assign(Object.create(TRPCUntypedClient.prototype), { query: ask, mutation: ask })
  const node = (path: readonly string[]): unknown =>
    new Proxy(() => undefined, {
      get: (_target, prop) => {
        if (prop === Symbol.for('trpc_untypedClient')) return untyped
        if (typeof prop !== 'string' || prop === 'then') return undefined
        if (prop === 'query' || prop === 'mutate') return (input: unknown) => ask(path.join('.'), input)
        if (prop === 'subscribe') return () => ({ unsubscribe: () => undefined })
        return node([...path, prop])
      },
    })
  return node([])
}

/** Stands in for `createSystem`. */
export function fakeSystem(input: { serverUrl: string; token: string }): object {
  const hub: FakeHub = { serverUrl: input.serverUrl, tokens: [input.token], calls: [], listeners: new Set(), closed: false }
  hubs.push(hub)
  let subscriptions = 0
  return {
    serverUrl: input.serverUrl,
    trpcClient: trpcOf(hub),
    connectionVersion: 1,
    subscribeConnectionEvents: () => () => undefined,
    subscribeEvent: (category: string) => {
      const name = `${category}#${++subscriptions}`
      hub.listeners.add(name)
      return () => hub.listeners.delete(name)
    },
    setToken: (token: string) => void hub.tokens.push(token),
    reconnect: () => undefined,
    close: () => {
      hub.closed = true
    },
  }
}
