/**
 * kit-ai-slots — who is running on the engines that take one run at a time (planning#1520). One instance for the
 * whole shell: two apps share the device's one model.
 *
 * A slot is held from the start of a run until the ENGINE has answered, not until the app got its result. A run
 * the app cancelled settles as `cancelled` at once, and the engine may still be working: the next run answers
 * `busy` until the engine's own result has settled.
 */
import type { AiEngineId } from './kit-ai-engine.js'

export interface AiEngineSlots {
  held(engine: AiEngineId): boolean
  /** Takes the engine; the answer gives it back, once. */
  take(engine: AiEngineId): () => void
}

interface SlotHolder {
  readonly engine: AiEngineId
}

export function createAiEngineSlots(): AiEngineSlots {
  let holders: readonly SlotHolder[] = []
  return {
    held: (engine) => holders.some((holder) => holder.engine === engine),
    take(engine) {
      const holder: SlotHolder = { engine }
      holders = [...holders, holder]
      return () => {
        holders = holders.filter((other) => other !== holder)
      }
    },
  }
}
