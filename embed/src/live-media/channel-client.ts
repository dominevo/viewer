/**
 * channel-client: the page's half of `src/live/page-channel.ts`. It gives the host a ticket and an offer and waits for
 * the hub's answer; whoever asked has a time limit of its own.
 */
import {
  CHANNEL_REQUEST_MESSAGE,
  type ChannelRequest,
  coerceChannelAnswer,
} from '../../../src/live/page-channel'

export interface ChannelClient {
  /** `null`: refused. The host has written down why. */
  readonly ask: (ticket: string, offer: string) => Promise<string | null>
  /** Untrusted input. An answer nobody waits for is dropped. */
  readonly answer: (raw: unknown) => void
}

export function createChannelClient(post: (request: ChannelRequest) => void): ChannelClient {
  let asked = 0
  const waiting = new Map<string, (answer: string | null) => void>()
  return {
    ask: (ticket, offer) =>
      new Promise((resolve) => {
        asked += 1
        const requestId = `channel-${asked}`
        waiting.set(requestId, resolve)
        post({ type: CHANNEL_REQUEST_MESSAGE, requestId, ticket, offer })
      }),
    answer: (raw) => {
      const answer = coerceChannelAnswer(raw)
      if (answer === null) return
      const give = waiting.get(answer.requestId)
      waiting.delete(answer.requestId)
      give?.('answer' in answer ? answer.answer : null)
    },
  }
}
