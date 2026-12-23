/**
 * kit-ai-run — every AI run of the shell goes through here (planning#1520). No engine is called from anywhere else.
 *
 * - A run never throws and its promise never rejects: an engine that throws, rejects or answers nonsense is `error`.
 * - The engine is chosen ONCE, before the run starts (`kit-ai-choice.ts`). Whatever that engine answers is the
 *   answer: a refusal, a failure or a broken engine is never retried on another engine.
 * - `cancel()` settles the run as `cancelled` at once, tells the engine to stop once, and whatever the engine says
 *   afterwards is dropped. `cancelAll()` does it for every run of this runner: the hook calls it when the app is
 *   hidden, goes to the background or unmounts.
 * - An engine that takes one run at a time answers `busy` for a second one. The slot is given back when the run
 *   settles, a cancel included: an engine that is still winding down answers `busy` itself.
 * - The input is measured before the engine is called (`too-long`, with the limits), and the output the app asks
 *   for is reduced to the engine's own limit.
 * - A translation is all or nothing. A structured answer is checked on every engine by the injected validator: its
 *   schema type and rule belong to the hub's published types, which this module must not copy.
 * - Streaming snapshots reach the listener in the order the engine gave them, the last one is the final text, and
 *   none arrives after the end.
 * - The log gets the verb, the engine, the reach, the outcome, the duration and lengths. Never a text.
 */
import { chooseAiEngine, type AiChoice, type AiChosenEngine, type AiShellSettings } from './kit-ai-choice.js'
import { snapshotAiEngine, type AiEngine, type AiEngineId, type AiEngineRun } from './kit-ai-engine.js'
import { aiFailureDetail, aiRunLogLine, type AiLogSink } from './kit-ai-log.js'
import type {
  AiAvailability,
  AiDone,
  AiFailure,
  AiGenerateInput,
  AiLimits,
  AiReach,
  AiRequirement,
  AiRun,
  AiStreamInput,
  AiStructuredInput,
  AiTextResult,
  AiTranslateInput,
  AiTranslateResult,
  AiValueResult,
  AiVerb,
} from './kit-ai-types.js'

/** Whether a value fits a schema. The real one is the hub's, injected by the hook. */
export type AiSchemaValidator<TSchema> = (schema: TSchema, value: unknown) => boolean

/** Who is running on the engines that take one run at a time. One instance for the whole shell. */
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

export interface AiRunnerDeps<TSchema> {
  readonly engines: readonly AiEngine<TSchema>[]
  /** Read at the start of every run and of every `availability`. */
  readonly settings: () => AiShellSettings
  readonly validate: AiSchemaValidator<TSchema>
  readonly now: () => number
  readonly log: AiLogSink
  /** Shared by every runner of the shell; a runner without one limits only itself. */
  readonly slots?: AiEngineSlots
}

export interface AiRunner<TSchema> {
  availability(requirement: AiRequirement): AiAvailability
  generate(input: AiGenerateInput): AiRun<AiTextResult>
  structured(input: AiStructuredInput<TSchema>): AiRun<AiValueResult>
  stream(input: AiStreamInput): AiRun<AiTextResult>
  translate(input: AiTranslateInput): AiRun<AiTranslateResult>
  /** Ends every run this runner started. */
  cancelAll(): void
}

/** What a run did with the engine's answer: the payload for the app, or a failure. */
interface Accepted<T> {
  readonly ok: true
  readonly value: T
  readonly outputChars: number
}
interface Rejected {
  readonly ok: false
  readonly failure: AiFailure
}
type Checked<T> = Accepted<T> | Rejected

interface RunPlan<TSchema, T> {
  readonly verb: AiVerb
  readonly requirement: AiRequirement
  readonly inputChars: number
  readonly batch: number
  readonly tooLong: (limits: AiLimits) => boolean
  /** Starts the engine. `null`: this engine has no such run. `isOpen` is false once the run has settled. */
  readonly launch: (engine: AiEngine<TSchema>, chosen: AiChosenEngine, isOpen: () => boolean) => AiEngineRun<T> | null
  /** Runs while the run is still open, before it settles. */
  readonly check: (value: T, chosen: AiChosenEngine) => Checked<T>
}

const ERROR: AiFailure = { status: 'error' }
const noop = (): void => undefined
const reject = (failure: AiFailure): Rejected => ({ ok: false, failure })

function requirementOf(input: AiGenerateInput): AiRequirement {
  return { task: 'generate', languages: input.languages, ...(input.reach === undefined ? {} : { reach: input.reach }) }
}

function refusalOf(availability: AiAvailability): AiFailure {
  if (availability.state === 'consent-needed') return { status: 'consent-needed', reach: availability.reach }
  if (availability.state === 'unavailable') return { status: 'unavailable', reason: availability.reason }
  // Still preparing, or not known: the contract has no status for a run in that state. The app reads `availability`.
  return ERROR
}

/** The output the engine is asked for: what the app wants, never more than the engine gives. */
function outputLimit(asked: number | undefined, limits: AiLimits): number {
  if (asked === undefined || !Number.isFinite(asked) || asked < 1) return limits.maxOutputChars
  return Math.min(Math.floor(asked), limits.maxOutputChars)
}

/** Cut to `max` characters without leaving half of a surrogate pair at the end. */
function cut(text: string, max: number): string {
  if (text.length <= max) return text
  const last = text.charCodeAt(max - 1)
  return text.slice(0, last >= 0xd800 && last <= 0xdbff ? max - 1 : max)
}

function checkText(result: AiTextResult, max: number): Checked<AiTextResult> {
  const text = cut(result.text, max)
  return { ok: true, value: { text, truncated: result.truncated || text.length < result.text.length }, outputChars: text.length }
}

const textLength = (input: AiGenerateInput): number => (input.instructions?.length ?? 0) + input.prompt.length

export function createAiRunner<TSchema>(deps: AiRunnerDeps<TSchema>): AiRunner<TSchema> {
  const slots = deps.slots ?? createAiEngineSlots()
  /** The `cancel` of every run that has not settled. */
  let live: readonly (() => void)[] = []

  const choose = (requirement: AiRequirement): AiChoice => chooseAiEngine({ ...deps.settings(), engines: deps.engines.map(snapshotAiEngine), requirement })

  function start<T>(plan: RunPlan<TSchema, T>): AiRun<T> {
    const startedAt = deps.now()
    const say = (outcome: AiDone<T> | AiFailure, engine: AiEngineId | null, reach: AiReach | null, outputChars: number, detail: string | null): void => {
      const line = aiRunLogLine({
        verb: plan.verb,
        engine,
        reach,
        outcome: outcome.status,
        detail,
        durationMs: deps.now() - startedAt,
        inputChars: plan.inputChars,
        outputChars,
        batch: plan.batch,
      })
      deps.log(line.message, line.data)
    }
    const refuse = (failure: AiFailure, chosen: AiChosenEngine | null): AiRun<T> => {
      say(failure, chosen?.id ?? null, chosen?.reach ?? null, 0, aiFailureDetail(failure))
      return { result: Promise.resolve(failure), cancel: noop }
    }

    let choice: AiChoice
    try {
      choice = choose(plan.requirement)
    } catch {
      return refuse(ERROR, null)
    }
    const { chosen } = choice
    if (choice.availability.state !== 'available' || chosen === null) return refuse(refusalOf(choice.availability), null)
    const engine = deps.engines.find((candidate) => candidate.id === chosen.id)
    if (engine === undefined) return refuse(ERROR, chosen)
    if (plan.tooLong(chosen.limits)) return refuse({ status: 'too-long', limits: chosen.limits }, chosen)
    if (chosen.oneRunAtATime && slots.held(chosen.id)) return refuse({ status: 'busy' }, chosen)

    const release = chosen.oneRunAtATime ? slots.take(chosen.id) : noop
    let open = true
    const isOpen = (): boolean => open
    let engineRun: AiEngineRun<T> | null = null
    let resolve: (outcome: AiDone<T> | AiFailure) => void = noop
    const result = new Promise<AiDone<T> | AiFailure>((settled) => {
      resolve = settled
    })

    const stopEngine = (): void => {
      try {
        engineRun?.cancel()
      } catch {
        // The run has settled; an engine that cannot stop is its own problem.
      }
    }
    const settle = (outcome: AiDone<T> | AiFailure, outputChars: number, detail: string | null): void => {
      if (!open) return
      open = false
      release()
      live = live.filter((other) => other !== cancel)
      say(outcome, chosen.id, chosen.reach, outputChars, detail)
      resolve(outcome)
    }
    const fail = (failure: AiFailure): void => settle(failure, 0, aiFailureDetail(failure))
    const cancel = (): void => {
      if (!open) return
      fail({ status: 'cancelled' })
      stopEngine()
    }
    live = [...live, cancel]

    try {
      engineRun = plan.launch(engine, chosen, isOpen)
    } catch {
      fail(ERROR)
      return { result, cancel }
    }
    if (engineRun === null) {
      fail(ERROR)
      return { result, cancel }
    }
    // Cancelled from inside the engine's own start (a listener called `cancel`): the engine was not told yet.
    if (!isOpen()) stopEngine()
    engineRun.result.then(
      (outcome) => {
        if (!isOpen()) return
        if (outcome.status !== 'done') return fail(outcome)
        try {
          const checked = plan.check(outcome.value, chosen)
          if (!checked.ok) return fail(checked.failure)
          settle({ status: 'done', reach: chosen.reach, ...checked.value }, checked.outputChars, null)
        } catch {
          fail(ERROR)
        }
      },
      () => fail(ERROR),
    )
    return { result, cancel }
  }

  return {
    availability: (requirement) => {
      try {
        return choose(requirement).availability
      } catch {
        return { state: 'unknown' }
      }
    },

    generate: (input) =>
      start<AiTextResult>({
        verb: 'generate',
        requirement: requirementOf(input),
        inputChars: textLength(input),
        batch: 1,
        tooLong: (limits) => textLength(input) > limits.maxInputChars,
        launch: (engine, chosen) =>
          engine.model?.generate({
            instructions: input.instructions ?? null,
            prompt: input.prompt,
            languages: input.languages,
            maxOutputChars: outputLimit(input.maxOutputChars, chosen.limits),
            reach: chosen.reach,
          }) ?? null,
        check: (value, chosen) => checkText(value, outputLimit(input.maxOutputChars, chosen.limits)),
      }),

    structured: (input) =>
      start<AiValueResult>({
        verb: 'structured',
        requirement: requirementOf(input),
        inputChars: textLength(input),
        batch: 1,
        tooLong: (limits) => textLength(input) > limits.maxInputChars,
        launch: (engine, chosen) =>
          engine.model?.structured({
            instructions: input.instructions ?? null,
            prompt: input.prompt,
            languages: input.languages,
            maxOutputChars: outputLimit(input.maxOutputChars, chosen.limits),
            reach: chosen.reach,
            schema: input.schema,
          }) ?? null,
        check: (value) => (deps.validate(input.schema, value.value) ? { ok: true, value, outputChars: 0 } : reject({ status: 'invalid-output' })),
      }),

    stream: (input) => {
      /** The last snapshot the listener got; `null` before the first. */
      let delivered: string | null = null
      const deliver = (text: string): void => {
        delivered = text
        try {
          input.onText(text)
        } catch {
          // A listener that throws loses that piece, not the run.
        }
      }
      return start<AiTextResult>({
        verb: 'stream',
        requirement: requirementOf(input),
        inputChars: textLength(input),
        batch: 1,
        tooLong: (limits) => textLength(input) > limits.maxInputChars,
        launch: (engine, chosen, isOpen) => {
          const max = outputLimit(input.maxOutputChars, chosen.limits)
          return (
            engine.model?.stream({
              instructions: input.instructions ?? null,
              prompt: input.prompt,
              languages: input.languages,
              maxOutputChars: max,
              reach: chosen.reach,
              onText: (textSoFar) => {
                if (isOpen()) deliver(cut(textSoFar, max))
              },
            }) ?? null
          )
        },
        check: (value, chosen) => {
          const checked = checkText(value, outputLimit(input.maxOutputChars, chosen.limits))
          // The listener's last snapshot is the final text, also from an engine that gave it in one piece.
          if (checked.ok && checked.value.text !== delivered) deliver(checked.value.text)
          return checked
        },
      })
    },

    translate: (input) => {
      const chars = input.texts.reduce((sum, text) => sum + text.length, input.context?.length ?? 0)
      return start<AiTranslateResult>({
        verb: 'translate',
        requirement: { task: 'translate', from: input.from, to: input.to, ...(input.reach === undefined ? {} : { reach: input.reach }) },
        inputChars: chars,
        batch: input.texts.length,
        tooLong: (limits) => input.texts.length > limits.maxBatch || chars > limits.maxInputChars,
        launch: (engine, chosen) =>
          engine.translator?.translate({ texts: input.texts, from: input.from, to: input.to, context: input.context ?? null, reach: chosen.reach }) ?? null,
        // One translation per text, or none at all.
        check: (value) =>
          value.texts.length === input.texts.length
            ? { ok: true, value, outputChars: value.texts.reduce((sum, text) => sum + text.length, 0) }
            : reject(ERROR),
      })
    },

    cancelAll: () => {
      for (const cancel of live) cancel()
    },
  }
}
