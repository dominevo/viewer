/**
 * page-ticket: how a player page gets the ticket that opens its media connection (planning#1368).
 *
 * The page never signs in to the hub for it. It asks its host, `ticketRequest {requestId, reason}`, and the host answers
 * on the page object, `__dominevoEmbedPage.ticketAnswer`, which stays when the camera changes. In a browser the same two
 * messages travel between the frames. A ticket is good for one connection and a few seconds, so there is one question
 * per connection, asked when it is made and never ahead.
 *
 * A host says that it answers by putting `media: true` in the page's configuration. A page without it plays over
 * WebRTC. Neither side ever writes a ticket to a log.
 */

export const TICKET_REQUEST_MESSAGE = 'ticketRequest'

const REASONS = ['warm-up', 'open', 'reconnect', 'new-address'] as const
/** Why the page makes a connection. */
export type TicketRequestReason = (typeof REASONS)[number]

export interface TicketRequest {
  readonly type: typeof TICKET_REQUEST_MESSAGE
  readonly requestId: string
  readonly reason: TicketRequestReason
}

/** The refusal of a hub whose live connection is switched off. The page says so, and asks again slowly. */
export const SWITCHED_OFF = 'switched-off'
/** The refusal of a hub that has no live connection of its own. The same: it may be updated. */
export const OLD_HUB = 'old-hub'

export type TicketAnswer =
  | { readonly requestId: string; readonly ticket: string }
  /** `refused`: a tRPC code of the hub's, or the host's own word. The page tells a "no" from a failure. */
  | { readonly requestId: string; readonly refused: string }

/** The answer as a command for the page in a browser frame. */
export interface TicketAnswerCommand {
  readonly kind: 'ticketAnswer'
  readonly value: TicketAnswer
}

/** Validate an already-parsed page message (web `postMessage`); `null` for anything else. */
export function coerceTicketRequest(data: unknown): TicketRequest | null {
  if (typeof data !== 'object' || data === null) return null
  if (Reflect.get(data, 'type') !== TICKET_REQUEST_MESSAGE) return null
  const requestId: unknown = Reflect.get(data, 'requestId')
  const said: unknown = Reflect.get(data, 'reason')
  const reason = REASONS.find((known) => known === said)
  if (typeof requestId !== 'string' || requestId === '' || reason === undefined) return null
  return { type: TICKET_REQUEST_MESSAGE, requestId, reason }
}

/** The same validator for the native host's JSON string form. */
export function parseTicketRequest(raw: string): TicketRequest | null {
  if (!raw.includes(`"${TICKET_REQUEST_MESSAGE}"`)) return null
  try {
    return coerceTicketRequest(JSON.parse(raw))
  } catch {
    return null
  }
}

/** Validate an answer in the page. */
export function coerceTicketAnswer(data: unknown): TicketAnswer | null {
  if (typeof data !== 'object' || data === null) return null
  const requestId: unknown = Reflect.get(data, 'requestId')
  if (typeof requestId !== 'string') return null
  const ticket: unknown = Reflect.get(data, 'ticket')
  if (typeof ticket === 'string' && ticket !== '') return { requestId, ticket }
  const refused: unknown = Reflect.get(data, 'refused')
  return { requestId, refused: typeof refused === 'string' ? refused : 'unreadable' }
}

/** The answer as the script the native host injects. */
export function ticketAnswerScript(answer: TicketAnswer): string {
  const page = 'window.__dominevoEmbedPage'
  return `${page}&&${page}.ticketAnswer&&${page}.ticketAnswer(${JSON.stringify(answer)}); true;`
}
