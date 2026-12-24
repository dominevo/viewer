/**
 * assistant-engine-rows — what the three status rows of the Assistant page show (planning#1520), from the engines
 * as the shell's AI owner reads them. Pure.
 *
 * A row describes ONE engine, whatever the person chose and whether or not they agreed to its reach: the choice
 * and the consent are other parts of the page. An engine the shell does not have reads `not-supported`.
 *
 * The one exception is a hub that was NOT ASKED because the choice sends nothing there: its row says why (the
 * assistant is off, or the choice excludes it), never the loading look of an answer that is on its way.
 */
import type { AiEngineId, AiEngineSnapshot } from '../plugins/kit-ai-engine.js'
import type { AiAvailability } from '../plugins/kit-ai-types.js'

export interface AssistantEngineRows {
  readonly deviceText: AiAvailability
  readonly deviceTranslation: AiAvailability
  readonly hub: AiAvailability
  /** BCP 47 tags of the translator's languages that are on the device. */
  readonly translationTags: readonly string[]
}

const ABSENT: AiAvailability = { state: 'unavailable', reason: 'not-supported' }

function rowOf(engines: readonly AiEngineSnapshot[], id: AiEngineId, enabled: boolean): AiAvailability {
  const status = engines.find((engine) => engine.id === id)?.status
  if (status === undefined) return ABSENT
  if (status.state === 'ready') return { state: 'available', reach: status.reach, limits: status.limits, capabilities: status.capabilities }
  if (status.state === 'preparing') return { state: 'preparing', reach: 'device' }
  if (status.state === 'unavailable') return { state: 'unavailable', reason: status.reason }
  if (status.state === 'not-in-use') return { state: 'unavailable', reason: enabled ? 'excluded-by-choice' : 'switched-off' }
  return { state: 'unknown' }
}

function readyTags(engines: readonly AiEngineSnapshot[]): readonly string[] {
  const status = engines.find((engine) => engine.id === 'device-translator')?.status
  if (status?.state !== 'ready' || status.languages === null) return []
  return status.languages.filter((language) => language.state === 'ready').map((language) => language.tag)
}

/** `enabled`: the person's switch, which is why a hub that was not asked was not. */
export function assistantEngineRows(engines: readonly AiEngineSnapshot[], enabled: boolean): AssistantEngineRows {
  return {
    deviceText: rowOf(engines, 'device-model', enabled),
    deviceTranslation: rowOf(engines, 'device-translator', enabled),
    hub: rowOf(engines, 'hub', enabled),
    translationTags: readyTags(engines),
  }
}
