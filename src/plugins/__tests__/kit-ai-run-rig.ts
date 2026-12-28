/** A runner over three fake engines, for the run specs. */
import type { AiShellSettings } from '../kit-ai-choice.js'
import { createAiEngineReader, type AiEngine, type AiEngineReader } from '../kit-ai-engine.js'
import type { AiLogSink } from '../kit-ai-log.js'
import { createAiRunner, type AiRunner } from '../kit-ai-run.js'
import { createAiEngineSlots, type AiEngineSlots } from '../kit-ai-slots.js'
import type { AiGenerateInput } from '../kit-ai-types.js'
import { fakeAiTimers, type FakeAiTimers } from './kit-ai-fake-timers.js'
import {
  deviceReady,
  fakeAiLog,
  fakeDeviceEngine,
  fakeHubEngine,
  hubReady,
  languages,
  NO_CHAT_CONSENT,
  PHOTO_GRANT,
  TEXT_GRANT,
  type FakeAiLog,
  type FakeDeviceEngine,
  type FakeHubEngine,
  type FakeSchema,
} from './kit-ai-fakes.js'

export const ALL_AGREED: AiShellSettings = { enabled: true, engineChoice: 'automatic', consent: { loaded: true, granted: ['hub-cloud', TEXT_GRANT, PHOTO_GRANT] } }
export const PROMPT: AiGenerateInput = { prompt: 'Wie geht es dir', languages: ['de'] }
export const OBJECT_SCHEMA: FakeSchema = { accepts: 'object' }
export const GUT = { status: 'done', value: { text: 'Gut', truncated: false } } as const

export interface Rig {
  readonly runner: AiRunner<FakeSchema>
  readonly device: FakeDeviceEngine
  readonly translator: FakeDeviceEngine
  readonly hub: FakeHubEngine
  readonly log: FakeAiLog
  /** The time of the bounds: a spec moves it by hand. */
  readonly time: FakeAiTimers
  /** The messages written so far. */
  messages(): readonly string[]
  set(settings: AiShellSettings): void
  tick(ms: number): void
}

export interface RigOptions {
  readonly device?: FakeDeviceEngine
  readonly hub?: FakeHubEngine
  readonly slots?: AiEngineSlots
  readonly reader?: AiEngineReader
  readonly time?: FakeAiTimers
  readonly settings?: AiShellSettings
  /** A sink of the spec's own, in place of the recording one. */
  readonly sink?: AiLogSink
}

export function rig(options: RigOptions = {}): Rig {
  const device = options.device ?? fakeDeviceEngine('device-model', deviceReady(), { translator: false })
  const translator = fakeDeviceEngine('device-translator', deviceReady({ languages: languages('it', 'de') }), { model: false })
  const hub = options.hub ?? fakeHubEngine(hubReady())
  const log = fakeAiLog()
  const time = options.time ?? fakeAiTimers()
  let settings = options.settings ?? ALL_AGREED
  let now = 1000
  const engines: readonly AiEngine<FakeSchema>[] = [device.engine, translator.engine, hub.engine]
  const runner = createAiRunner<FakeSchema>({
    engines,
    settings: () => settings,
    chatConsent: NO_CHAT_CONSENT,
    validate: (schema, value) => schema.accepts === 'object' && typeof value === 'object' && value !== null,
    now: () => now,
    log: options.sink ?? log.sink,
    timers: time.timers,
    slots: options.slots ?? createAiEngineSlots(),
    reader: options.reader ?? createAiEngineReader(),
  })
  return {
    runner,
    device,
    translator,
    hub,
    log,
    time,
    messages: () => log.lines.map((line) => line.message),
    set(next) {
      settings = next
    },
    tick(ms) {
      now += ms
    },
  }
}
