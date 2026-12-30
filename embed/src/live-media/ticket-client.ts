/**
 * ticket-client: the page's half of `src/live/page-ticket.ts`. It asks the host and waits; whoever asked has a time
 * limit of its own. A page has one, so an answer finds its question also when the camera has changed meanwhile.
 */
import type { Ticket, TicketReason, TicketRefusal } from '@dominevo/ui-library/media-player'
import { coerceTicketAnswer, OLD_HUB, SWITCHED_OFF, TICKET_REQUEST_MESSAGE, type TicketRequest } from '../../../src/live/page-ticket'

export interface TicketClient {
  readonly ask: (reason: TicketReason) => Promise<Ticket>
  /** Untrusted input. An answer nobody waits for is dropped. */
  readonly answer: (raw: unknown) => void
  /** What the host said with its last answer. */
  readonly isHubOld: () => boolean
}

/** The hub's own word for a "no". Whatever else went wrong may go right the next time. */
function refusalOf(refused: string): TicketRefusal {
  if (refused === SWITCHED_OFF) return 'switched-off'
  return refused === 'FORBIDDEN' ? 'forbidden' : 'failed'
}

export function createTicketClient(post: (request: TicketRequest) => void): TicketClient {
  let asked = 0
  let isOld = false
  const waiting = new Map<string, (ticket: Ticket) => void>()
  return {
    ask: (reason) =>
      new Promise((resolve) => {
        asked += 1
        const requestId = `ticket-${asked}`
        waiting.set(requestId, resolve)
        post({ type: TICKET_REQUEST_MESSAGE, requestId, reason })
      }),
    answer: (raw) => {
      const answer = coerceTicketAnswer(raw)
      if (answer === null) return
      isOld = 'refused' in answer && answer.refused === OLD_HUB
      const give = waiting.get(answer.requestId)
      waiting.delete(answer.requestId)
      give?.('ticket' in answer ? { ok: true, ticket: answer.ticket } : { ok: false, why: refusalOf(answer.refused), detail: answer.refused })
    },
    isHubOld: () => isOld,
  }
}
