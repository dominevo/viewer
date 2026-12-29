/**
 * page-channel: how a player page opens its media connection where a browser opens no encrypted socket, at an http
 * address (planning#1368). The connection is then a WebRTC data channel, and the page makes the offer of it.
 *
 * The page never signs in to the hub for it. It gives its host the ticket it got (`page-ticket.ts`) and the offer,
 * `channelRequest {requestId, ticket, offer}`. The host spends the ticket in one signed-in call and hands back the hub's
 * answer on the page object, `__dominevoEmbedPage.channelAnswer`. In a browser the same two messages travel between the
 * frames.
 *
 * A host says that it does this by putting `mediaChannel: true` in the page's configuration. A page without it cannot
 * use the media connection at such an address. Neither side writes a ticket, an offer or an answer to a log.
 */

export const CHANNEL_REQUEST_MESSAGE = 'channelRequest'

/** `MEDIA_CHANNEL_OFFER_MAX_CHARS` of `@dominevo/types/media-protocol`, whose schemas the app's own bundle does without. */
export const CHANNEL_OFFER_MAX_CHARS = 8_192

export interface ChannelRequest {
  readonly type: typeof CHANNEL_REQUEST_MESSAGE
  readonly requestId: string
  readonly ticket: string
  readonly offer: string
}

export type ChannelAnswer =
  | { readonly requestId: string; readonly answer: string }
  /** `refused`: the hub's word, or the host's own. */
  | { readonly requestId: string; readonly refused: string }

/** The answer as a command for the page in a browser frame. */
export interface ChannelAnswerCommand {
  readonly kind: 'channelAnswer'
  readonly value: ChannelAnswer
}

const isText = (value: unknown): value is string => typeof value === 'string' && value !== ''

/** Validate an already-parsed page message (web `postMessage`); `null` for anything else. */
export function coerceChannelRequest(data: unknown): ChannelRequest | null {
  if (typeof data !== 'object' || data === null) return null
  if (Reflect.get(data, 'type') !== CHANNEL_REQUEST_MESSAGE) return null
  const requestId: unknown = Reflect.get(data, 'requestId')
  const ticket: unknown = Reflect.get(data, 'ticket')
  const offer: unknown = Reflect.get(data, 'offer')
  if (!isText(requestId) || !isText(ticket) || !isText(offer) || offer.length > CHANNEL_OFFER_MAX_CHARS) return null
  return { type: CHANNEL_REQUEST_MESSAGE, requestId, ticket, offer }
}

/** The same validator for the native host's JSON string form. */
export function parseChannelRequest(raw: string): ChannelRequest | null {
  if (!raw.includes(`"${CHANNEL_REQUEST_MESSAGE}"`)) return null
  try {
    return coerceChannelRequest(JSON.parse(raw))
  } catch {
    return null
  }
}

/** Validate an answer in the page. */
export function coerceChannelAnswer(data: unknown): ChannelAnswer | null {
  if (typeof data !== 'object' || data === null) return null
  const requestId: unknown = Reflect.get(data, 'requestId')
  if (typeof requestId !== 'string') return null
  const answer: unknown = Reflect.get(data, 'answer')
  if (isText(answer)) return { requestId, answer }
  const refused: unknown = Reflect.get(data, 'refused')
  return { requestId, refused: typeof refused === 'string' ? refused : 'unreadable' }
}

/** The answer as the script the native host injects. */
export function channelAnswerScript(answer: ChannelAnswer): string {
  const page = 'window.__dominevoEmbedPage'
  return `${page}&&${page}.channelAnswer&&${page}.channelAnswer(${JSON.stringify(answer)}); true;`
}
