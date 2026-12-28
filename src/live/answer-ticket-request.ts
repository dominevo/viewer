/**
 * answer-ticket-request: the host's half of `page-ticket.ts`. It asks the hub for one ticket, for the live socket and
 * nothing else, and tells the page. A "no" is an answer too, and says which: a hub without tickets, one that does not
 * allow it, or one that may give a ticket the next time.
 */
import type { System } from '@dominevo/sdk'

import { log } from '../lib/logger.js'
import { isLivePlaneOff, learnNoRoute, LIVE_SOCKET, useLivePlaneStore } from './live-plane.js'
import type { TicketAnswer, TicketRequest } from './page-ticket.js'

export const TICKET_SCOPE = 'live:ticket'

/** The hub has no such route. The page then takes the other way. */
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
  if (useLivePlaneStore.getState().plane === 'off') return refuse(NO_ROUTE)
  // Together: a hub that offers the connection costs the first picture no wait.
  const [isOff, minted] = await Promise.all([isLivePlaneOff(), mint(system)])
  if ('refused' in minted && minted.refused === NO_ROUTE) return refuse(learnNoRoute() ? NO_ROUTE : 'restarting')
  if (isOff) return refuse(NO_ROUTE)
  if ('refused' in minted) return refuse(minted.refused)
  send({ requestId, ticket: minted.ticket })
}
