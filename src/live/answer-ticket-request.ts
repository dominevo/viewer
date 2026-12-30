/**
 * answer-ticket-request: the host's half of `page-ticket.ts`. It asks the hub for one ticket, for the live socket and
 * nothing else, and tells the page. A "no" is an answer too, and says which.
 *
 * A hub whose live connection is switched off gives tickets all the same and refuses the socket, which cannot tell a
 * page why. So a page that asks after a refused connection, or before the hub said that it offers one, has the hub asked
 * (`live-plane.ts`), while the ticket is fetched.
 */
import type { System } from '@dominevo/sdk'

import { log } from '../lib/logger.js'
import { askLivePlaneAgain, LIVE_PLANE_WAIT_MS, LIVE_SOCKET, type LivePlane, useLivePlaneStore } from '../connection/live-plane/live-plane.js'
import { OLD_HUB, SWITCHED_OFF, type TicketAnswer, type TicketRequest } from './page-ticket.js'

export const TICKET_SCOPE = 'live:ticket'

/** The hub has no such route: not yet, after a restart. */
const NO_ROUTE = 'NOT_FOUND'

/** The code and nothing more, for the page and the log: a message of the hub's could name an address. */
function refusalOf(error: unknown): string {
  if (typeof error !== 'object' || error === null) return 'failed'
  const data: unknown = Reflect.get(error, 'data')
  const code: unknown = typeof data === 'object' && data !== null ? Reflect.get(data, 'code') : undefined
  return typeof code === 'string' ? code.slice(0, 40) : 'failed'
}

type Minted = { readonly ticket: string } | { readonly refused: string }

async function mint(system: Pick<System, 'trpcClient'>): Promise<Minted> {
  try {
    const { ticket } = await system.trpcClient.auth.mintSocketTicket.mutate(LIVE_SOCKET)
    return { ticket }
  } catch (error) {
    return { refused: refusalOf(error) }
  }
}

/** `null`: it did not say in time. */
async function hubSays(): Promise<LivePlane | null> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const limit = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), LIVE_PLANE_WAIT_MS)
  })
  const said = await Promise.race([askLivePlaneAgain(), limit])
  clearTimeout(timer)
  return said
}

export async function answerTicketRequest(
  { requestId, reason }: TicketRequest,
  system: Pick<System, 'trpcClient'> | null,
  send: (answer: TicketAnswer) => void,
): Promise<void> {
  const refuse = (refused: string): void => {
    log.warn(TICKET_SCOPE, 'no ticket for the live connection', { reason, refused })
    send({ requestId, refused })
  }
  if (system === null) return refuse('no-hub')
  const isDoubted = reason === 'reconnect' || useLivePlaneStore.getState().plane !== 'offered'
  const [said, minted] = await Promise.all([isDoubted ? hubSays() : null, mint(system)])
  if (said === 'off') return refuse(SWITCHED_OFF)
  if (said === 'missing') return refuse(OLD_HUB)
  if ('refused' in minted) return refuse(minted.refused === NO_ROUTE ? 'restarting' : minted.refused)
  send({ requestId, ticket: minted.ticket })
}
