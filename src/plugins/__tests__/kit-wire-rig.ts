/**
 * A hub on the far side of the socket, for the specs of what an app is told about its link and its commands
 * (planning#1696). Everything on the viewer's side is real: `ConnectionProvider`, `SystemController`, the SDK's `System`
 * with its command delivery, and tRPC's socket client. Only the `WebSocket` and `fetch` are faked.
 */
import React from 'react'
import { render } from '@testing-library/react'
import { vi } from 'vitest'

import { ConnectionProvider, useConnection, type ConnectionContextValue } from '../../connection/ConnectionProvider.js'

export const RIG_HUB = 'http://hub.test:8080'

/** `silent` = never answered. */
export type HubAnswer = { readonly data: unknown } | { readonly error: string } | 'silent'

interface Wire {
  readonly id: number | string
  readonly method: string
  readonly params?: { readonly path?: string; readonly input?: { readonly json?: unknown } }
}

const field = (value: unknown, key: string): unknown => (typeof value === 'object' && value !== null ? Reflect.get(value, key) : undefined)

export interface FakeHub {
  /** Every query and mutation that reached the hub, in order. */
  readonly received: { readonly path: string; readonly input: unknown }[]
  /** How the next calls of a path are answered; a path with no rule answers `null`. */
  answer: (path: string, rule: (input: unknown) => HubAnswer) => void
  /** Answer a call left `silent`, late. */
  answerLate: (path: string, data: unknown) => void
  /** Deliver one event to the subscriptions of its category. */
  emit: (category: string, data: Record<string, unknown>) => void
  /** Subscriptions of a category the hub holds now. */
  subscriptions: (category: string) => number
  /** The sockets fall; while `reachable` is false the new ones fail too. */
  drop: () => void
  reachable: (value: boolean) => void
}

export function installFakeHub(): FakeHub {
  const rules = new Map<string, (input: unknown) => HubAnswer>()
  const received: { readonly path: string; readonly input: unknown }[] = []
  const sockets = new Set<FakeSocket>()
  let up = true

  class FakeSocket extends EventTarget {
    static readonly CONNECTING = 0
    static readonly OPEN = 1
    static readonly CLOSING = 2
    static readonly CLOSED = 3
    readonly CONNECTING = 0
    readonly OPEN = 1
    readonly CLOSING = 2
    readonly CLOSED = 3
    readyState = 0
    readonly subscriptions = new Map<string, string>()
    readonly silent: { readonly id: number | string; readonly path: string }[] = []

    constructor(readonly url: string) {
      super()
      sockets.add(this)
      setTimeout(() => {
        if (this.readyState !== 0) return
        if (!up) {
          // As a browser does for a socket that never opened: an error, then the close.
          this.dispatchEvent(new Event('error'))
          return this.end(1006)
        }
        this.readyState = 1
        this.dispatchEvent(new Event('open'))
      }, 1)
    }

    say(message: unknown): void {
      setTimeout(() => {
        if (this.readyState === 1) this.dispatchEvent(new MessageEvent('message', { data: typeof message === 'string' ? message : JSON.stringify(message) }))
      }, 0)
    }

    result(id: number | string, data: unknown): void {
      this.say({ id, jsonrpc: '2.0', result: { type: 'data', data: { json: data } } })
    }

    send(text: string): void {
      if (this.readyState !== 1) return
      if (text === 'PING') return this.say('PONG')
      if (text === 'PONG') return
      const parsed: unknown = JSON.parse(text)
      for (const message of (Array.isArray(parsed) ? parsed : [parsed]) as Wire[]) this.take(message)
    }

    take(message: Wire): void {
      const { id, method } = message
      if (method === 'connectionParams') return
      if (method === 'subscription.stop') {
        this.subscriptions.delete(String(id))
        return
      }
      const path = message.params?.path ?? ''
      const input = message.params?.input?.json
      if (method === 'subscription') {
        this.subscriptions.set(String(id), String(field(input, 'category')))
        this.say({ id, jsonrpc: '2.0', result: { type: 'started' } })
        return
      }
      received.push({ path, input })
      const answer = rules.get(path)?.(input) ?? { data: null }
      if (answer === 'silent') {
        this.silent.push({ id, path })
        return
      }
      if ('error' in answer) {
        this.say({ id, jsonrpc: '2.0', error: { json: { message: `hub says ${answer.error}`, code: -32603, data: { code: answer.error } } } })
        return
      }
      this.result(id, answer.data)
    }

    end(code: number): void {
      if (this.readyState === 3) return
      this.readyState = 3
      sockets.delete(this)
      const closed = Object.assign(new Event('close'), { code, reason: '' })
      this.dispatchEvent(closed)
    }

    close(): void {
      this.end(1000)
    }
  }

  vi.stubGlobal('WebSocket', FakeSocket)
  vi.stubGlobal('fetch', vi.fn(async () => {
    if (!up) throw new TypeError('unreachable')
    return new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } })
  }))

  return {
    received,
    answer: (path, rule) => void rules.set(path, rule),
    answerLate: (path, data) => {
      for (const socket of sockets) for (const call of socket.silent) if (call.path === path) socket.result(call.id, data)
    },
    emit: (category, data) => {
      for (const socket of sockets) {
        for (const [id, wanted] of socket.subscriptions) if (wanted === category) socket.result(id, { category, data })
      }
    },
    subscriptions: (category) => [...sockets].reduce((sum, socket) => sum + [...socket.subscriptions.values()].filter((c) => c === category).length, 0),
    drop: () => {
      for (const socket of [...sockets]) socket.end(1006)
    },
    reachable: (value) => {
      up = value
    },
  }
}

export interface Rig {
  readonly connection: () => ConnectionContextValue
  readonly rerender: (child: React.ReactNode) => void
  readonly unmount: () => void
}

/** `child` under a real `ConnectionProvider` dialling the fake hub. */
export function mountOnHub(child: React.ReactNode): Rig {
  let seen: ConnectionContextValue | null = null
  function Spy(): null {
    seen = useConnection()
    return null
  }
  const config = { serverUrl: RIG_HUB, token: 'token', candidates: [], pageProtocol: null }
  const tree = (inside: React.ReactNode): React.ReactElement =>
    React.createElement(ConnectionProvider, { config, children: [React.createElement(Spy, { key: 'spy' }), React.createElement(React.Fragment, { key: 'child' }, inside)] })
  const view = render(tree(child))
  return {
    connection: () => {
      if (seen === null) throw new Error('not mounted')
      return seen
    },
    rerender: (next) => view.rerender(tree(next)),
    unmount: view.unmount,
  }
}
