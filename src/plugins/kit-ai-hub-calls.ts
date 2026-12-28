/**
 * kit-ai-hub-calls — the ONLY module of the shell's AI that calls the hub (planning#1520): the methods of the
 * `ai-assist` capability a person may use, through the typed helpers of `data/cap-query.ts`, and the hub's chat
 * route (planning#1563), whose answer is streamed over plain HTTP.
 *
 * - Every call REJECTS when it fails. The helpers that answer `null` for a failure are not used for a read or a
 *   run: a hub without the capability, a refusal by role and a hub that did not answer are three different
 *   answers for the person, and the engine tells them apart by the error (`kit-ai-hub-wire.ts`).
 * - Answers leave here as `unknown`. The generated type is a compile-time promise about a hub of another version;
 *   the engine parses every answer field by field before it believes it.
 * - The chat goes through `expo/fetch`: the platform's own fetch on a device hands over an answer only when it is
 *   whole. A redirect is refused: the conversation goes to the hub's address and to no other.
 * - Nothing is logged here, and `capMutateOrThrow` logs nothing of its own: a run's input is a person's text.
 *   The read's input is empty and a cancel carries an id, so the lines the helpers write for those two hold no text.
 */
import { fetch } from 'expo/fetch'

import { capMutate, capMutateOrThrow, capQuery } from '../data/cap-query.js'
import type { CapInput } from '../data/cap-types.js'
import { pluginCapMutate } from './kit-cap-client.js'
import type { AiDestinationMark, AiHomeAnswer } from './kit-ai-engine.js'
import { aiHubAccess } from './kit-ai-hub-access.js'
import type { HubChatReply } from './kit-ai-hub-chat.js'
import type { HubChatBody } from './kit-ai-hub-chat-wire.js'
import type { AiHubClient } from './kit-ai-hub-link.js'

/** The online ones the person agreed to by name. In no published type yet; only a hub that reads it is sent it. */
interface AiHubNames {
  readonly accepted?: readonly AiDestinationMark[]
}
export type AiHubGenerateCall = CapInput<'aiAssist', 'generate'> & AiHubNames
export type AiHubTranslateCall = CapInput<'aiAssist', 'translate'> & AiHubNames

export interface AiHubCalls {
  /** What the hub offers this person. Its input is empty: no text can travel in it. `null`: no such router. */
  availability(client: AiHubClient): Promise<unknown>
  generate(client: AiHubClient, input: AiHubGenerateCall): Promise<unknown>
  translate(client: AiHubClient, input: AiHubTranslateCall): Promise<unknown>
  /** Sends one chat, once. Resolves when the answer begins; closing the request (`signal`) stops the run on the hub. */
  chat(client: AiHubClient, body: HubChatBody, signal: AbortSignal): Promise<HubChatReply>
  /** What the person said about the data of the house, for each of these. The hub keeps it. */
  answerHome(client: AiHubClient, destinations: readonly AiDestinationMark[], answer: AiHomeAnswer): Promise<unknown>
  /** Stops the caller's own run on the hub. Never rejects; `false`: the hub was not told (the call failed). */
  cancel(client: AiHubClient, requestId: string): Promise<boolean>
}

const HUB_CHAT_PATH = '/addon/ai/chat'

async function chat(client: AiHubClient, body: HubChatBody, signal: AbortSignal): Promise<HubChatReply> {
  const address = aiHubAccess.address(client, HUB_CHAT_PATH)
  if (address === null) throw new Error('no address for this hub')
  const response = await fetch(address.uri, {
    method: 'POST',
    headers: { ...address.headers, 'Content-Type': body.contentType, Accept: 'application/x-ndjson' },
    body: body.bytes,
    redirect: 'error',
    signal,
  })
  const reader = response.body?.getReader() ?? null
  return {
    status: response.status,
    async read() {
      if (reader === null) return null
      const { done, value } = await reader.read()
      return done ? null : value
    },
  }
}

export const aiHubCalls: AiHubCalls = {
  chat,
  availability: (client) => capQuery(client, 'aiAssist', 'getAvailability', {}, { rethrow: true }),
  generate: (client, input) => capMutateOrThrow(client, 'aiAssist', 'generate', input),
  translate: (client, input) => capMutateOrThrow(client, 'aiAssist', 'translate', input),
  // By name, as the kit's own calls: the published types still have the form for one destination.
  answerHome: (client, destinations, answer) => pluginCapMutate(client, 'aiAssist', 'answerHomeConsent', { destinations, answer }),
  // The method answers nothing; the helper's `null` is its word for a call that failed.
  cancel: async (client, requestId) => (await capMutate(client, 'aiAssist', 'cancel', { requestId })) !== null,
}
