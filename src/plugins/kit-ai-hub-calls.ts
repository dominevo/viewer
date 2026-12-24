/**
 * kit-ai-hub-calls — the ONLY module of the shell's AI that calls the hub (planning#1520): the four methods of the
 * `ai-assist` capability a person may use, through the typed helpers of `data/cap-query.ts`.
 *
 * - Every call REJECTS when it fails. The helpers that answer `null` for a failure are not used for a read or a
 *   run: a hub without the capability, a refusal by role and a hub that did not answer are three different
 *   answers for the person, and the engine tells them apart by the error (`kit-ai-hub-wire.ts`).
 * - Answers leave here as `unknown`. The generated type is a compile-time promise about a hub of another version;
 *   the engine parses every answer field by field before it believes it.
 * - Nothing is logged here, and `capMutateOrThrow` logs nothing of its own: a run's input is a person's text.
 *   The read's input is empty and a cancel carries an id, so the lines the helpers write for those two hold no text.
 */
import { capMutate, capMutateOrThrow, capQuery } from '../data/cap-query.js'
import type { CapInput } from '../data/cap-types.js'
import type { AiHubClient } from './kit-ai-hub-link.js'

export type AiHubGenerateCall = CapInput<'aiAssist', 'generate'>
export type AiHubTranslateCall = CapInput<'aiAssist', 'translate'>

export interface AiHubCalls {
  /** What the hub offers this person. Its input is empty: no text can travel in it. `null`: no such router. */
  availability(client: AiHubClient): Promise<unknown>
  generate(client: AiHubClient, input: AiHubGenerateCall): Promise<unknown>
  translate(client: AiHubClient, input: AiHubTranslateCall): Promise<unknown>
  /** Stops the caller's own run on the hub. Never rejects; `false`: the hub was not told (the call failed). */
  cancel(client: AiHubClient, requestId: string): Promise<boolean>
}

export const aiHubCalls: AiHubCalls = {
  availability: (client) => capQuery(client, 'aiAssist', 'getAvailability', {}, { rethrow: true }),
  generate: (client, input) => capMutateOrThrow(client, 'aiAssist', 'generate', input),
  translate: (client, input) => capMutateOrThrow(client, 'aiAssist', 'translate', input),
  // The method answers nothing; the helper's `null` is its word for a call that failed.
  cancel: async (client, requestId) => (await capMutate(client, 'aiAssist', 'cancel', { requestId })) !== null,
}
