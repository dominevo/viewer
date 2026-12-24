/**
 * kit-ai-engines — which AI engines this runtime has (planning#1520), assembled once by the shell's owner
 * (`kit-ai-shell.ts`) the first time someone needs them.
 *
 * - iOS with the Apple module in the binary: the system model and the system translator.
 * - Anything else (the web, Android, an iOS binary built before the module): no device engine. The module is not
 *   even looked for off iOS.
 * - The hub, when `kit-ai-hub.ts` gives one. Its seam also says what a schema is as a document, which the Apple
 *   model is handed.
 *
 * With no engine at all the choice answers `unavailable: not-supported` by itself; nothing here throws.
 */
import { createAppleModelEngine, createAppleTranslatorEngine, type AppleAiEngine } from './kit-ai-apple.js'
import type { AiEngine, AiEnginePlace } from './kit-ai-engine.js'
import type { AiHubSeam } from './kit-ai-hub.js'
import { quietly, type AiLogSink } from './kit-ai-log.js'
import type { DominevoAppleAiNative } from '../../modules/dominevo-apple-ai/src/index.js'

/** The engines of one shell, and what their owner does with them besides running them. */
export interface AiShellEngines<TSchema> {
  readonly engines: readonly AiEngine<TSchema>[]
  /** Called after the status of any engine changed. Returns the way to stop. */
  subscribe(listener: () => void): () => void
  /**
   * The places the person's choice lets a run go to (`aiPlacesInUse`). An engine that pays for knowing its status
   * (the hub: a call) reads nothing while its place is not among them.
   */
  use(places: readonly AiEnginePlace[]): void
  /** Stops listening to the system. */
  dispose(): void
}

export interface AiEnginesDeps<TSchema> {
  /** `Platform.OS`. */
  readonly os: string
  /** The Apple module of this binary, or `null`. Called at most once, and only on iOS. */
  readonly loadNative: () => DominevoAppleAiNative | null
  readonly hub: AiHubSeam<TSchema> | null
  /** Where the Apple engines write the reason behind a bare `error`: closed words only, never a text. */
  readonly log: AiLogSink | null
}

function appleEngines<TSchema>(deps: AiEnginesDeps<TSchema>): readonly AppleAiEngine<TSchema>[] {
  if (deps.os !== 'ios') return []
  const native = deps.loadNative()
  if (native === null) return []
  return [createAppleModelEngine<TSchema>(native, deps.log, deps.hub?.document ?? null, deps.hub?.fit ?? null), createAppleTranslatorEngine<TSchema>(native, deps.log)]
}

export function assembleAiEngines<TSchema>(deps: AiEnginesDeps<TSchema>): AiShellEngines<TSchema> {
  const apple = appleEngines(deps)
  const hub = deps.hub === null ? [] : [deps.hub.engine]
  return {
    engines: [...apple, ...hub],
    subscribe(listener) {
      // The hub engine listens from here on; it calls nothing until `use` names its place.
      const stops = [...apple.map((engine) => engine.subscribe(listener)), ...hub.map((engine) => engine.subscribe(listener))]
      return () => stops.forEach((stop) => quietly(stop))
    },
    use(places) {
      hub.forEach((engine) => quietly(() => engine.want(places.includes(engine.place))))
    },
    dispose() {
      apple.forEach((engine) => quietly(() => engine.dispose()))
      hub.forEach((engine) => quietly(() => engine.dispose()))
    },
  }
}
