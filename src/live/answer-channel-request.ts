/**
 * answer-channel-request: the host's half of `page-channel.ts`. It spends the page's ticket on a data channel to the live
 * connection of the hub, and nothing else, and tells the page. A "no" is an answer too, and says which.
 *
 * What the page does with a "no" is what it does with a socket that was refused: it stays, and tries again. Its next
 * question for a ticket (`answer-ticket-request.ts`) has the hub asked whether the live connection is switched off.
 */
import type { System } from '@dominevo/sdk'

import { log } from '../lib/logger.js'
import { LIVE_SOCKET } from '../connection/live-plane/live-plane.js'
import type { ChannelAnswer, ChannelRequest } from './page-channel.js'

const SCOPE = 'live:channel'
/** Of the codes the hub refuses with. What follows is the word: `address`, `busy`, … */
const HUB_WORDS = 'auth.media-channel-'

const field = (value: unknown, name: string): unknown =>
  typeof value === 'object' && value !== null ? Reflect.get(value, name) : undefined

/** One word, for the page and the log: a message of the hub's could name an address. */
function refusalOf(error: unknown): string {
  const data = field(error, 'data')
  const said = field(field(data, 'i18n'), 'code')
  if (typeof said === 'string' && said.startsWith(HUB_WORDS)) return said.slice(HUB_WORDS.length).slice(0, 40)
  const code = field(data, 'code')
  return typeof code === 'string' ? code.slice(0, 40) : 'failed'
}

export async function answerChannelRequest(
  { requestId, ticket, offer }: ChannelRequest,
  system: Pick<System, 'trpcClient'> | null,
  send: (answer: ChannelAnswer) => void,
): Promise<void> {
  const refuse = (refused: string): void => {
    log.warn(SCOPE, 'no data channel for the live connection', { refused })
    send({ requestId, refused })
  }
  if (system === null) return refuse('no-hub')
  try {
    const { answer } = await system.trpcClient.auth.openMediaChannel.mutate({ ...LIVE_SOCKET, ticket, offer })
    send({ requestId, answer })
  } catch (error) {
    refuse(refusalOf(error))
  }
}
