/**
 * own-tickets: how a page without a host gets the tickets of its media connection (planning#1368): the live view inside a
 * notification. It answers its own question (`src/live/page-ticket.ts`) as the app would
 * (`src/live/answer-ticket-request.ts`), with the login it was opened with.
 *
 * That login ends after some minutes and nobody renews it. The hub says when, not the clock of this device: from then on
 * the view is over, and nothing more is asked. Neither the login nor a ticket is ever written to a log.
 */
import { askPlaneAt, LIVE_PLANE_WAIT_MS, LIVE_SOCKET, type LiveRequest } from '../../../src/connection/live-plane/ask-live-plane'
import { SWITCHED_OFF, type TicketAnswer, type TicketRequest } from '../../../src/live/page-ticket'

export interface OwnTickets {
  readonly answer: (question: TicketRequest, reply: (answer: TicketAnswer) => void) => Promise<void>
  /** The hub no longer knows the login of this page. It never will again. */
  readonly isOver: () => boolean
  readonly subscribe: (told: () => void) => () => void
}

export interface OwnTicketsDeps {
  readonly hubUrl: string
  readonly login: string
  readonly request?: LiveRequest
}

/** The player waits less. This is so that no question is left open behind it. */
const MINT_MAX_MS = 5_000

const LOGIN_OVER = 'UNAUTHORIZED'
/** A hub that starts has no such route yet. One that is too old would not have sent the page here. */
const REFUSED_AS: Readonly<Record<string, string>> = { NOT_FOUND: 'restarting' }

type Minted = { readonly ticket: string } | { readonly refused: string }

const at = (value: unknown, ...path: readonly string[]): unknown =>
  path.reduce<unknown>((node, part) => Reflect.get(Object(node), part), value)

/** The code and nothing more: a message of the hub's could name an address. */
function mintedOf(body: unknown): Minted {
  const ticket = at(body, 'result', 'data', 'json', 'ticket')
  if (typeof ticket === 'string' && ticket !== '') return { ticket }
  const code = at(body, 'error', 'json', 'data', 'code')
  return { refused: typeof code === 'string' ? (REFUSED_AS[code] ?? code.slice(0, 40)) : 'failed' }
}

export function createOwnTickets({ hubUrl, login, request = (url, init) => fetch(url, init) }: OwnTicketsDeps): OwnTickets {
  const authorization = `Bearer ${login}`
  const listeners = new Set<() => void>()
  let isOver = false

  const end = (): void => {
    if (isOver) return
    isOver = true
    for (const told of [...listeners]) told()
  }

  const mint = async (): Promise<Minted> => {
    const limit = new AbortController()
    const timer = setTimeout(() => limit.abort(), MINT_MAX_MS)
    try {
      const response = await request(`${hubUrl.replace(/\/+$/, '')}/trpc/auth.mintSocketTicket`, {
        method: 'POST',
        cache: 'no-store',
        headers: { authorization, 'content-type': 'application/json' },
        body: JSON.stringify({ json: LIVE_SOCKET }),
        signal: limit.signal,
      })
      const minted = mintedOf(await response.json())
      if ('refused' in minted && minted.refused === LOGIN_OVER) end()
      return minted
    } catch {
      return { refused: 'failed' }
    } finally {
      clearTimeout(timer)
    }
  }

  return {
    isOver: () => isOver,
    subscribe: (told) => {
      listeners.add(told)
      return () => void listeners.delete(told)
    },
    answer: async ({ requestId, reason }, reply) => {
      if (isOver) return reply({ requestId, refused: LOGIN_OVER })
      // A hub that has the protocol switched off gives tickets all the same, and its socket cannot say why it refuses.
      const isDoubted = reason === 'reconnect'
      const [plane, minted] = await Promise.all([
        isDoubted ? askPlaneAt(hubUrl, { authorization }, request, LIVE_PLANE_WAIT_MS) : null,
        mint(),
      ])
      if (!isOver && plane === 'off') return reply({ requestId, refused: SWITCHED_OFF })
      reply({ requestId, ...minted })
    },
  }
}
