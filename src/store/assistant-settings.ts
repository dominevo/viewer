/**
 * assistant-settings — what the person set on the Assistant page (planning#1520): whether the assistant is on, and
 * where it works. Pure over a `KvStore`.
 *
 * DEVICE level, one copy per hub AND signed-in person (`<prefix><server>:<user>`, the scheme of a plugin app's own
 * entries in `plugins/kit-storage-model.ts`): what a device can run differs from one device to the next, and two
 * people on one device must not share the choice. The stored value is parsed field by field and never trusted.
 */
import type { KvStore } from '../connection/server-store.js'
import type { AiEngineChoice } from '../plugins/kit-ai-types.js'

/** The family the choices live in; declared in `storage-levels.ts`. */
export const ASSISTANT_SETTINGS_KEY_PREFIX = 'dominevo.v2.assistant-settings.'

export interface AssistantSettings {
  readonly enabled: boolean
  readonly engineChoice: AiEngineChoice
}

export const DEFAULT_ASSISTANT_SETTINGS: AssistantSettings = { enabled: true, engineChoice: 'automatic' }

/** Top to bottom, as the page lists them. */
export const ASSISTANT_ENGINE_CHOICES: readonly AiEngineChoice[] = ['automatic', 'device', 'hub']

/** Who the choices belong to. */
export interface AssistantSettingsScope {
  readonly serverId: string
  readonly userId: string
}

/**
 * The person as the shell's AI knows them (`plugins/kit-ai-shell.ts`): the hub AND the user, so the same user on
 * another hub is another person. Each part percent-encoded, so a `:` inside an id is never read as the separator.
 */
export function assistantPerson(scope: AssistantSettingsScope): string {
  return [scope.serverId, scope.userId].map(encodeURIComponent).join(':')
}

export function assistantSettingsKey(scope: AssistantSettingsScope): string {
  return `${ASSISTANT_SETTINGS_KEY_PREFIX}${assistantPerson(scope)}`
}

function parseJson(raw: string): unknown {
  try {
    const parsed: unknown = JSON.parse(raw)
    return parsed
  } catch {
    return null
  }
}

/** What the store gave back, field by field: an unknown value is that field's default. */
export function parseAssistantSettings(raw: string | null): AssistantSettings {
  const stored = raw === null ? null : parseJson(raw)
  if (typeof stored !== 'object' || stored === null) return DEFAULT_ASSISTANT_SETTINGS
  const enabled: unknown = 'enabled' in stored ? stored.enabled : undefined
  const engineChoice: unknown = 'engineChoice' in stored ? stored.engineChoice : undefined
  return {
    enabled: typeof enabled === 'boolean' ? enabled : DEFAULT_ASSISTANT_SETTINGS.enabled,
    engineChoice: ASSISTANT_ENGINE_CHOICES.find((choice) => choice === engineChoice) ?? DEFAULT_ASSISTANT_SETTINGS.engineChoice,
  }
}

export interface AssistantSettingsStore {
  /** Rejects when the storage does: a failed read is not "the defaults". */
  read(): Promise<AssistantSettings>
  write(settings: AssistantSettings): Promise<void>
}

export function createAssistantSettingsStore(kv: KvStore, scope: AssistantSettingsScope): AssistantSettingsStore {
  const people = createAssistantSettingsPort(kv)
  const person = assistantPerson(scope)
  return { read: () => people.read(person), write: (settings) => people.write(person, settings) }
}

/** The choices of every person of this device, by `assistantPerson`: what the shell's AI owner reads and writes. */
export interface AssistantSettingsPort {
  /** Rejects when the storage does. */
  read(person: string): Promise<AssistantSettings>
  write(person: string, settings: AssistantSettings): Promise<void>
}

export function createAssistantSettingsPort(kv: KvStore): AssistantSettingsPort {
  const key = (person: string): string => `${ASSISTANT_SETTINGS_KEY_PREFIX}${person}`
  return {
    read: async (person) => parseAssistantSettings(await kv.getItem(key(person))),
    write: async (person, settings) => kv.setItem(key(person), JSON.stringify({ enabled: settings.enabled, engineChoice: settings.engineChoice })),
  }
}
