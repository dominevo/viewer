/**
 * kit-ai-hub — THE place where the hub becomes an AI engine of the shell (planning#1520), and where the schema of
 * a structured answer gets its one meaning.
 *
 * The seam is three things, all from the hub's published types (`@dominevo/types`, `ai-assist`):
 * - the ENGINE (`kit-ai-hub-engine.ts`) over the typed cap calls of `kit-ai-hub-calls.ts`, the only module of the
 *   assistant that calls the hub. Making it here calls nothing: it is quiet until the shell's owner subscribes,
 *   and the owner assembles no engine while the Assistant page is not offered (`kit-ai.ts`);
 * - the VALIDATOR of a structured answer, the same function the hub checks a model's answer with, so "the schema
 *   said X" means one thing on every engine;
 * - the DOCUMENT of a schema: the closed subset as standard JSON Schema, which is what a device engine hands its
 *   system model, and the FIT of that model's answer; both settle where the device reads a schema differently
 *   (`kit-ai-schema-device.ts`).
 *
 * A schema arrives from an app the shell did not build, so its type is not believed: it is parsed again wherever
 * it is used. One that is not of the subset validates nothing and has no document.
 */
import { AiSchema, toJsonSchema, validateAgainstAiSchema } from '@dominevo/types/client'
import type { AiSchema as AiSchemaShape } from '@dominevo/types'
import * as ExpoCrypto from 'expo-crypto'

import { signalUnauthorized } from '../auth/unauthorized-signal.js'
import { log } from '../lib/logger.js'
import { aiHubCalls } from './kit-ai-hub-calls.js'
import type { AiHubEngine } from './kit-ai-engine.js'
import { createAiHubEngine, type AiHubEngineControls } from './kit-ai-hub-engine.js'
import { aiHubLink } from './kit-ai-hub-link.js'
import { aiRequestId } from './kit-ai-request-id.js'
import { cutToSchema, withDistinctEnumValues } from './kit-ai-schema-device.js'
import type { AiSchemaValidator } from './kit-ai-run.js'

/**
 * The schema of a structured answer as an app writes it: the hub's closed subset. A root object of leaves
 * (`string`, `enum`, `integer`, `number`, `boolean`), arrays of leaves, and one more object level; every property
 * is required and an unknown keyword is refused.
 */
export type KitAiSchema = AiSchemaShape

/** A schema as standard JSON Schema, or `null` when it is not of the subset. */
export type AiSchemaDocument<TSchema> = (schema: TSchema) => Readonly<Record<string, unknown>> | null

/** A device engine's structured answer, brought to the schema's count of a string's length. */
export type AiSchemaFit<TSchema> = (schema: TSchema, value: unknown) => unknown

export interface AiHubSeam<TSchema> {
  readonly engine: AiHubEngine<TSchema> & AiHubEngineControls
  /** Checks a structured answer against the schema, on every engine. */
  readonly validate: AiSchemaValidator<TSchema>
  readonly document: AiSchemaDocument<TSchema>
  readonly fit: AiSchemaFit<TSchema>
}

const validate: AiSchemaValidator<KitAiSchema> = (schema, value) => {
  const parsed = AiSchema.safeParse(schema)
  return parsed.success && validateAgainstAiSchema(value, parsed.data).ok
}

const document: AiSchemaDocument<KitAiSchema> = (schema) => {
  const parsed = AiSchema.safeParse(schema)
  return parsed.success ? toJsonSchema(withDistinctEnumValues(parsed.data)) : null
}

const fit: AiSchemaFit<KitAiSchema> = (schema, value) => {
  const parsed = AiSchema.safeParse(schema)
  return parsed.success ? cutToSchema(parsed.data, value) : value
}

/** A UUID for one run, also where the runtime has no ready one (`kit-ai-request-id.ts`). Never throws. */
function newRequestId(): string {
  return aiRequestId({
    // The module's own first; on the web it is the browser's, which a page on an insecure origin does not have.
    uuids: [() => ExpoCrypto.randomUUID(), () => globalThis.crypto.randomUUID()],
    fills: [(bytes) => ExpoCrypto.getRandomValues(bytes), (bytes) => globalThis.crypto.getRandomValues(bytes)],
    random: Math.random,
  })
}

const realTimers = {
  set(run: () => void, ms: number): () => void {
    const timer = setTimeout(run, ms)
    return () => clearTimeout(timer)
  },
}

export const AI_HUB_SEAM: AiHubSeam<KitAiSchema> = {
  engine: createAiHubEngine({
    link: aiHubLink,
    calls: aiHubCalls,
    timers: realTimers,
    now: () => Date.now(),
    newRequestId,
    // The scope of `kit-ai.ts` (`AI_LOG_SCOPE`); named here because that module imports this one.
    log: (message, data) => log.info('ai', message, data),
    // The shell keeps no photos of a chat yet, so this engine takes none, whatever the hub could look at.
    photos: null,
    renewSession: signalUnauthorized,
  }),
  validate,
  document,
  fit,
}
