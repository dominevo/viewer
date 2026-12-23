/**
 * kit-ai-hub — THE place where the hub becomes an AI engine of the shell (planning#1520). It is empty on purpose.
 *
 * The hub's side is a capability whose types (`@dominevo/types`, ai-assist) are not published yet. Until they are,
 * there is no hub engine at all: `AI_HUB_SEAM` is `null`, the shell assembles only the engines of this device, and
 * every request that only the hub could serve answers `unavailable: not-supported`. Nothing here pretends to work,
 * and nothing calls the hub untyped.
 *
 * To add the hub: build an `AiHubEngine` over the typed cap calls (`capQuery` / `capMutate`), take the schema type
 * and its validator from the published types, and make this constant that pair. Nothing else in the shell changes:
 * `kit-ai.ts` hands the seam to `assembleAiEngines` and its validator to the shell.
 */
import type { AiHubEngine } from './kit-ai-engine.js'
import type { AiSchemaValidator } from './kit-ai-run.js'

/**
 * The schema of a structured answer as an app writes it: a JSON Schema object. The published types will narrow it.
 */
export type KitAiSchema = Readonly<Record<string, unknown>>

export interface AiHubSeam<TSchema> {
  readonly engine: AiHubEngine<TSchema>
  /** Checks a `validated` answer against the schema; the hub's types bring it. */
  readonly validate: AiSchemaValidator<TSchema>
}

export const AI_HUB_SEAM: AiHubSeam<KitAiSchema> | null = null
