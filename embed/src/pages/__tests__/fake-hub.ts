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
  /** What the page asked, whether or not it got as far as the socket. */
  readonly calls: HubCall[]
  /** What left on the socket. */
  readonly sent: HubCall[]
  /** Drops what has not left yet; the real client does so when it reconnects or closes. */
  readonly dropUnsent: () => void
  readonly listeners: Set<string>
  closed: boolean
}

export const hubs: FakeHub[] = []

/** Answers by path; a function may keep the caller waiting. */
export const answers = new Map<string, (input: unknown) => unknown>()

const unsent = new Map<FakeHub, Set<() => void>>()

/** The real client writes to its socket in the next task, never in the one that asked. */
function leaves(hub: FakeHub, call: HubCall): Promise<void> {
  return new Promise((sent, lost) => {
    const queue = unsent.get(hub) ?? new Set<() => void>()
    unsent.set(hub, queue)
    const drop = (): void => {
      clearTimeout(timer)
      lost(new Error('Closed before connection was established'))
    }
    const timer = setTimeout(() => {
      queue.delete(drop)
      hub.sent.push(call)
      sent()
    }, 0)
    queue.add(drop)
  })
}

function trpcOf(hub: FakeHub, isLive: () => boolean): unknown {
  const ask = async (path: string, input: unknown): Promise<unknown> => {
    const call = { path, input }
    hub.calls.push(call)
    // A client whose connection was replaced or closed sends nothing any more.
    if (!isLive()) throw new Error('Closed before connection was established')
    await leaves(hub, call)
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
  const hub: FakeHub = {
    serverUrl: input.serverUrl,
    tokens: [input.token],
    calls: [],
    sent: [],
    listeners: new Set(),
    closed: false,
    dropUnsent: () => {
      unsent.get(hub)?.forEach((drop) => drop())
      unsent.delete(hub)
    },
  }
  hubs.push(hub)
  let subscriptions = 0
  let generation = 0
  const connect = (): unknown => {
    const mine = ++generation
    return trpcOf(hub, () => mine === generation)
  }
  let trpcClient = connect()
  return {
    serverUrl: input.serverUrl,
    get trpcClient(): unknown {
      return trpcClient
    },
    connectionVersion: 1,
    subscribeConnectionEvents: () => () => undefined,
    subscribeEvent: (category: string) => {
      const name = `${category}#${++subscriptions}`
      hub.listeners.add(name)
      return () => hub.listeners.delete(name)
    },
    setToken: (token: string) => void hub.tokens.push(token),
    reconnect: () => {
      hub.dropUnsent()
      trpcClient = connect()
    },
    close: () => {
      hub.dropUnsent()
      generation++
      hub.closed = true
    },
  }
}
