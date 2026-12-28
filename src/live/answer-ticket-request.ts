/**
 * answer-ticket-request: the host's half of `page-ticket.ts`. It asks the hub for one ticket, for the live socket and
 * nothing else, and tells the page. A "no" is an answer too, and says which: a hub without tickets, one that does not
 * allow it, or one that may give a ticket the next time.
 */
import type { System } from '@dominevo/sdk'

import { log } from '../lib/logger.js'
import type { TicketAnswer, TicketRequest } from './page-ticket.js'

export const TICKET_SCOPE = 'live:ticket'

/** `MEDIA_SOCKET_ROUTE` of `@dominevo/types/media-protocol`, whose schemas the app's own bundle does without. */
export const LIVE_SOCKET = { addonId: 'stream-broker', prefix: 'live-ws' } as const

/** The code and nothing more, for the page and the log: a message of the hub's could name an address. */
function refusalOf(error: unknown): string {
  if (typeof error !== 'object' || error === null) return 'failed'
  const data: unknown = Reflect.get(error, 'data')
  const code: unknown = typeof data === 'object' && data !== null ? Reflect.get(data, 'code') : undefined
  return typeof code === 'string' ? code.slice(0, 40) : 'failed'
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
  try {
    const { ticket } = await system.trpcClient.auth.mintSocketTicket.mutate(LIVE_SOCKET)
    send({ requestId, ticket })
  } catch (error) {
    refuse(refusalOf(error))
  }
}
