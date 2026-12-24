/**
 * The system language model and the system translation engine of an Apple device (planning#1520). No model is
 * shipped or downloaded by the app: both engines are the system's own.
 *
 * OPTIONAL: `null` on Android, on web and on a binary built before the module existed. Reach it through
 * `src/plugins/kit-ai-apple.ts`, which never throws.
 *
 * Every answer is typed `unknown` on purpose: it comes from native code of another build and is parsed by
 * `src/plugins/kit-ai-apple-wire.ts` before anything relies on it. No function rejects with a message; a run that
 * fails resolves `{ status: 'failed', code }`.
 */
import { requireOptionalNativeModule } from 'expo'

export interface DominevoAppleAiSubscription {
  remove(): void
}

/** One prompt. `schemaJson` only with the verb `structured`. */
export interface DominevoAppleAiPromptRequest {
  readonly verb: 'generate' | 'stream' | 'structured'
  readonly prompt: string
  readonly instructions: string | null
  readonly maxOutputChars: number
  readonly schemaJson?: string
}

/** A text turn. Photos in a conversation need the iOS 27 SDK (planning#1286). */
export interface DominevoAppleAiChatTurn {
  readonly role: 'person' | 'assistant'
  readonly text: string
}

/** A whole conversation, oldest first; the last turn is the person's. Text so far arrives as for `stream`. */
export interface DominevoAppleAiChatRequest {
  readonly verb: 'chat'
  readonly turns: readonly DominevoAppleAiChatTurn[]
  readonly instructions: string | null
  readonly maxOutputChars: number
}

/** What `runModel` takes. */
export type DominevoAppleAiModelRequest = DominevoAppleAiPromptRequest | DominevoAppleAiChatRequest

export interface DominevoAppleAiTranslateRequest {
  readonly texts: readonly string[]
  readonly from: string
  readonly to: string
}

/** Each member is optional: an older binary may have the module without one of them. */
export interface DominevoAppleAiNative {
  /** The shape of the answers. The adapter serves only the version it was written for. */
  readonly protocolVersion?: unknown
  modelStatus?(): Promise<unknown>
  translatorStatus?(): Promise<unknown>
  /** Settles once, also after `cancelRun`. Text so far arrives as `onRunText` events `{ runId, text }`. */
  runModel?(runId: string, request: DominevoAppleAiModelRequest): Promise<unknown>
  translate?(runId: string, request: DominevoAppleAiTranslateRequest): Promise<unknown>
  cancelRun?(runId: string): Promise<unknown>
  /** `onRunText`, and `onStatusMayHaveChanged` (availability moved, or the app came back to the foreground). */
  addListener?(event: string, listener: (body: unknown) => void): DominevoAppleAiSubscription
}

export default requireOptionalNativeModule<DominevoAppleAiNative>('DominevoAppleAi')
