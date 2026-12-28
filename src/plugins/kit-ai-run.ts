/**
 * kit-ai-run — every AI run of the shell goes through here (planning#1520). No engine is called from anywhere else.
 *
 * - A run never throws and its promise never rejects, whatever the engine, the app, the log sink or the clock do:
 *   an engine that throws, rejects, answers nothing or answers nonsense is `error`, and so is an input that is not
 *   what the verb takes. What an engine answers is read field by field (`kit-ai-parse.ts`); none of its own text
 *   reaches the app or the log.
 * - The engine is chosen ONCE, before the run starts (`kit-ai-choice.ts`). Whatever that engine answers is the
 *   answer: a refusal, a failure or a broken engine is never retried on another engine.
 * - `cancel()` settles the run as `cancelled` at once, tells the engine to stop once, and whatever the engine says
 *   afterwards is dropped (and logged, without content). `cancelAll()` does it for every run of this runner: the
 *   hook calls it when the app is hidden, goes to the background or unmounts.
 * - An engine that takes one run at a time answers `busy` for a second one, until the ENGINE's result has settled:
 *   a cancelled run is over for the app, not for an engine that could not stop (`kit-ai-slots.ts`).
 * - Nothing waits for ever while the injected timer source works (`kit-ai-timers.ts`; one that throws when a
 *   timer is set leaves that wait unbounded): a run that has not settled within `AI_RUN_TIMEOUT_MS` is ended
 *   as `error` and its engine told to stop; an engine told to stop that has not settled within
 *   `AI_ENGINE_SETTLE_TIMEOUT_MS` is given to the next run. Every timer is cleared when what it bounds settles.
 *   A CHAT is ended the same way, by two bounds: `AI_RUN_TIMEOUT_MS` without a piece of the answer (a text or a
 *   phase of the model's work, never a mere sign of life), and `AI_CHAT_CEILING_MS` for all of it. Neither runs while
 *   the person is being asked something in the middle of it: that wait has a bound of its own, `AI_CONSENT_HOLD_MS`,
 *   and then the chat goes on without an answer.
 * - The input is measured before the engine is called (`too-long`, with the limits), and the output the app asks
 *   for is reduced to the engine's own limit. An output limit that is not a positive number is `error`.
 * - A translation is all or nothing. A structured answer is checked on every engine by the injected validator: its
 *   schema type and rule belong to the hub's published types, which this module must not copy.
 * - Streaming snapshots reach the listener in the order the engine gave them, the last one is the final text, and
 *   none arrives after the end.
 * - The log gets the verb, the engine, the reach, the outcome, the duration and lengths. Never a text.
 */
import { chatPlan, type AiChatConsentPort } from './kit-ai-chat.js'
import { aiChatChoices, type AiAbilityChoiceFacts } from './kit-ai-chat-choices.js'
import { chooseAiEngine, type AiChoice, type AiChosenEngine, type AiShellSettings } from './kit-ai-choice.js'
import type { AiEngine, AiEngineId, AiEngineReader, AiEngineReading, AiEngineRun, AiEngineSnapshot, AiEngineTextRequest } from './kit-ai-engine.js'
import { parseHubModelName } from './kit-ai-hub-offer.js'
import { AI_RUN_TIMED_OUT, aiEngineLogLine, aiFailureDetail, aiLogWriter, aiRunEventLine, aiRunLogLine } from './kit-ai-log.js'
import type { AiChatLogFacts, AiLogSink, AiRunEvent, AiRunLogOutcome } from './kit-ai-log.js'
import { field, isTranslateInput, outcomeWord, parseAiFailure, parseAiTranslation, parseAiValue } from './kit-ai-parse.js'
import { AI_ERROR, checkText, cut, refusalOf, reject, textPlan, type AiRunPace, type RunPlan } from './kit-ai-run-text.js'
import type { AiEngineSlots } from './kit-ai-slots.js'
import { AI_CONSENT_HOLD_MS, AI_ENGINE_SETTLE_TIMEOUT_MS, AI_RUN_TIMEOUT_MS, safeAiTimers, type AiTimerClear, type AiTimers } from './kit-ai-timers.js'
import type {
  AiAvailability,
  AiChatInput,
  AiChatRequirement,
  AiChatResult,
  AiDone,
  AiDoneHead,
  AiFailure,
  AiGenerateInput,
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

export interface AiRunnerDeps<TSchema> {
  readonly engines: readonly AiEngine<TSchema>[]
  /** Read at the start of every run and of every `availability`. */
  readonly settings: () => AiShellSettings
  /** How a chat asks the person, and says where a conversation is answered. */
  readonly chatConsent: AiChatConsentPort
  readonly validate: AiSchemaValidator<TSchema>
  readonly now: () => number
  readonly log: AiLogSink
  readonly timers: AiTimers
  /** The ONE of the shell, shared by every runner: two apps share the device's one model. */
  readonly slots: AiEngineSlots
  /** The ONE of the shell: with its own, a runner would hand the hub a text the device refused in another app. */
  readonly reader: AiEngineReader
}

export interface AiRunner<TSchema> {
  availability(requirement: AiRequirement): AiAvailability
  /** The choice behind `availability`, for `requestConsent`. Throws nothing: a broken read is `unknown`. */
  choice(requirement: AiRequirement): AiChoice
  /** Who may answer a chat, as an app's picker lists them. Throws nothing. */
  chatChoices(requirement: AiChatRequirement): readonly AiAbilityChoiceFacts[]
  generate(input: AiGenerateInput): AiRun<AiTextResult>
  structured(input: AiStructuredInput<TSchema>): AiRun<AiValueResult>
  stream(input: AiStreamInput): AiRun<AiTextResult>
  translate(input: AiTranslateInput): AiRun<AiTranslateResult>
  chat(input: AiChatInput): AiRun<AiChatResult>
  /** Ends every run this runner started. */
  cancelAll(): void
  /** How many runs of this runner have not settled. */
  running(): number
}

interface Prepared<TSchema, T> {
  readonly plan: RunPlan<TSchema, T>
  readonly choice: AiChoice
}

const ERROR = AI_ERROR
const UNKNOWN: AiChoice = { availability: { state: 'unknown' }, chosen: null }
const noop = (): void => undefined

type Names = Pick<AiEngineTextRequest, 'accepted'>
const namesOf = ({ named }: AiChosenEngine): Names => (named === null ? {} : { accepted: named })

type AnsweredBy = Pick<AiDoneHead, 'answeredBy'>
/** The model of the hub that answered, whatever the verb. */
function answeredByOf(outcome: unknown): AnsweredBy {
  const model = parseHubModelName(field(outcome, 'model'))
  return model === null ? {} : { answeredBy: model }
}

export function createAiRunner<TSchema>(deps: AiRunnerDeps<TSchema>): AiRunner<TSchema> {
  const { slots, reader } = deps
  const timers = safeAiTimers(deps.timers)
  const write = aiLogWriter(deps.log)
  /** The `cancel` of every run that has not settled. */
  let live: readonly (() => void)[] = []
  /** The engines whose status could not be read at the last look: a line is written when this changes. */
  let failed: readonly AiEngineId[] = []

  const clock = (): number => {
    try {
      const now = deps.now()
      return Number.isFinite(now) ? now : 0
    } catch {
      return 0
    }
  }

  const noteFailed = (readings: readonly AiEngineReading[]): void => {
    const now = readings.filter((reading) => reading.failed).map((reading) => reading.snapshot.id)
    for (const engine of now) if (!failed.includes(engine)) write(aiEngineLogLine({ engine, status: 'failed' }))
    for (const engine of failed) if (!now.includes(engine)) write(aiEngineLogLine({ engine, status: 'answering' }))
    failed = now
  }

  const look = (): readonly AiEngineSnapshot[] => {
    const readings = deps.engines.map((engine) => reader.read(engine))
    noteFailed(readings)
    return readings.map((reading) => reading.snapshot)
  }
  const chooseFrom = (engines: readonly AiEngineSnapshot[], requirement: AiRequirement): AiChoice => chooseAiEngine({ ...deps.settings(), engines, requirement })
  const choose = (requirement: AiRequirement): AiChoice => chooseFrom(look(), requirement)

  const choice = (requirement: AiRequirement): AiChoice => {
    try {
      return choose(requirement)
    } catch {
      return UNKNOWN
    }
  }

  const chatChoices = (requirement: AiChatRequirement): readonly AiAbilityChoiceFacts[] => {
    try {
      // The app's: another task has nobody to list.
      if (field(requirement, 'task') !== 'chat') return []
      const engines = look()
      return aiChatChoices(engines, requirement, (one) => {
        try {
          return chooseFrom(engines, one).availability
        } catch {
          return UNKNOWN.availability
        }
      })
    } catch {
      return []
    }
  }

  function start<T>(verb: AiVerb, build: () => RunPlan<TSchema, T> | null): AiRun<T> {
    const startedAt = clock()
    let inputChars = 0
    let batch = 1
    let chatFacts: () => AiChatLogFacts | null = () => null
    const say = (outcome: AiRunLogOutcome, chosen: AiChosenEngine | null, outputChars: number, detail: string | null): void =>
      write(
        aiRunLogLine({
          verb,
          engine: chosen?.id ?? null,
          reach: chosen?.reach ?? null,
          outcome,
          detail,
          durationMs: clock() - startedAt,
          inputChars,
          outputChars,
          batch,
          chat: chatFacts(),
        }),
      )
    const refuse = (failure: AiFailure, chosen: AiChosenEngine | null): AiRun<T> => {
      say(failure.status, chosen, 0, aiFailureDetail(failure))
      return { result: Promise.resolve(failure), cancel: noop }
    }

    /** Everything that reads the app's input, the settings and the engines' statuses: any of it may throw. */
    const prepare = (): Prepared<TSchema, T> | null => {
      try {
        const plan = build()
        if (plan === null) return null
        inputChars = plan.inputChars
        batch = plan.batch
        chatFacts = plan.chatFacts ?? chatFacts
        return { plan, choice: choose(plan.requirement) }
      } catch {
        return null
      }
    }
    const prepared = prepare()
    if (prepared === null) return refuse(ERROR, null)
    const { plan } = prepared
    const { chosen, availability } = prepared.choice
    if (availability.state !== 'available' || chosen === null) return refuse(refusalOf(availability, chosen), chosen)
    const engine = deps.engines.find((candidate) => candidate.id === chosen.id)
    if (engine === undefined) return refuse(ERROR, chosen)
    if (plan.tooLong(chosen.limits, chosen.capabilities)) return refuse({ status: 'too-long', limits: chosen.limits }, chosen)
    if (chosen.oneRunAtATime && slots.held(chosen.id)) return refuse({ status: 'busy' }, chosen)

    const release = chosen.oneRunAtATime ? slots.take(chosen.id) : noop
    let open = true
    const isOpen = (): boolean => open
    let engineRun: AiEngineRun<unknown> | null = null
    let launched = false
    let engineDone = false
    /** Stop the bound on the run, and the bound on the engine's settling after it was told to stop. */
    let clearRunBound: AiTimerClear = noop
    let clearCeiling: AiTimerClear = noop
    let clearFreeBound: AiTimerClear = noop
    let resolve: (outcome: AiDone<T> | AiFailure) => void = noop
    const result = new Promise<AiDone<T> | AiFailure>((settled) => {
      resolve = settled
    })

    const event = (what: AiRunEvent, late: string | null): void => write(aiRunEventLine({ verb, engine: chosen.id, reach: chosen.reach, event: what, late }))
    /** Gives the engine back. Called when the ENGINE is done with this run, which a cancel alone is not. */
    const engineEnded = (): void => {
      engineDone = true
      clearFreeBound()
      release()
    }
    /** The run is over for the app and the engine may still be working: tell it to stop, and bound its answer. */
    const abandon = (): void => {
      try {
        engineRun?.cancel()
      } catch {
        // The app's run has settled; the engine stays taken until its own result does, or the bound below.
        event('cancel-failed', null)
      }
      if (!chosen.oneRunAtATime || engineDone) return
      // An engine that cannot stop is not taken for ever: after the bound the next run may try it.
      clearFreeBound = timers.set(() => {
        if (engineDone) return
        release()
        event('engine-freed-unsettled', null)
      }, AI_ENGINE_SETTLE_TIMEOUT_MS)
    }
    /** `reach`: where the text went. The choice's, unless the engine said another with its answer. */
    const settle = (outcome: AiDone<T> | AiFailure, outputChars: number, detail: string | null, reach: AiReach = chosen.reach): void => {
      if (!open) return
      open = false
      clearRunBound()
      clearCeiling()
      live = live.filter((other) => other !== cancel)
      say(outcome.status, { ...chosen, reach }, outputChars, detail)
      resolve(outcome)
    }
    const fail = (failure: AiFailure): void => settle(failure, 0, aiFailureDetail(failure))
    const cancel = (): void => {
      if (!open) return
      fail({ status: 'cancelled' })
      // Cancelled from inside the engine's own start: there is no run to stop yet; the launch below does it.
      if (launched) abandon()
    }
    /** The engine never started, or what it handed back is not a run: nothing is working, so it is free. */
    const neverRan = (): AiRun<T> => {
      engineEnded()
      fail(ERROR)
      return { result, cancel }
    }
    live = [...live, cancel]

    const timedOut = (): void => {
      if (!isOpen()) return
      settle(ERROR, 0, AI_RUN_TIMED_OUT)
      abandon()
    }
    const bound = (): void => {
      clearRunBound()
      clearRunBound = timers.set(timedOut, AI_RUN_TIMEOUT_MS)
    }
    const boundAll = (): void => {
      bound()
      clearCeiling()
      if (plan.ceilingMs !== undefined) clearCeiling = timers.set(timedOut, plan.ceilingMs)
    }
    // Before the launch is over there is no wait to start again: it starts below.
    const paced = (then: () => void) => (): void => {
      if (plan.ceilingMs !== undefined && launched && isOpen()) then()
    }
    const pace: AiRunPace = {
      heard: paced(bound),
      hold: (over) =>
        paced(() => {
          clearRunBound()
          clearCeiling()
          clearRunBound = timers.set(over, AI_CONSENT_HOLD_MS)
        })(),
      go: paced(boundAll),
    }

    let answered: Promise<unknown>
    try {
      engineRun = plan.launch(engine, chosen, isOpen, pace)
      if (engineRun === null || typeof field(field(engineRun, 'result'), 'then') !== 'function') return neverRan()
      // `Promise.resolve` takes a broken thenable too: one whose `then` throws becomes a rejection.
      answered = Promise.resolve(engineRun.result)
    } catch {
      return neverRan()
    }
    launched = true
    if (!isOpen()) abandon()
    else boundAll()

    const onAnswer = (outcome: unknown): void => {
      engineEnded()
      if (!isOpen()) {
        // `cancelled` after a cancel is the engine doing as it was told: nothing was dropped.
        const word = outcomeWord(outcome)
        if (word !== 'cancelled') event('late-result-dropped', word)
        return
      }
      try {
        if (field(outcome, 'status') !== 'done') return fail(parseAiFailure(outcome, chosen.limits))
        const checked = plan.check(field(outcome, 'value'), chosen)
        if (!checked.ok) return fail(checked.failure)
        const reach = checked.reach ?? chosen.reach
        settle({ status: 'done', reach, ...answeredByOf(outcome), ...checked.value }, checked.outputChars, null, reach)
      } catch {
        fail(ERROR)
      }
    }
    answered.then(onAnswer, () => {
      engineEnded()
      if (isOpen()) fail(ERROR)
      else event('late-result-dropped', 'malformed')
    })
    return { result, cancel }
  }

  /** The last line of defence: whatever a verb throws before it has a run, the app gets a value. */
  function run<T>(verb: AiVerb, build: () => RunPlan<TSchema, T> | null): AiRun<T> {
    try {
      return start(verb, build)
    } catch {
      write(aiRunLogLine({ verb, engine: null, reach: null, outcome: 'error', detail: null, durationMs: 0, inputChars: 0, outputChars: 0, batch: 1, chat: null }))
      return { result: Promise.resolve(ERROR), cancel: noop }
    }
  }

  return {
    choice,
    availability: (requirement) => choice(requirement).availability,
    chatChoices,

    generate: (input) =>
      run<AiTextResult>('generate', () => {
        const text = textPlan(input)
        if (text === null) return null
        return {
          ...text,
          launch: (engine, chosen) =>
            engine.model?.generate({
              instructions: input.instructions ?? null,
              prompt: input.prompt,
              languages: input.languages,
              maxOutputChars: text.max(chosen.limits),
              reach: chosen.reach,
              ...namesOf(chosen),
            }) ?? null,
          check: (value, chosen) => checkText(value, text.max(chosen.limits)),
        }
      }),

    structured: (input) =>
      run<AiValueResult>('structured', () => {
        const text = textPlan(input)
        if (text === null) return null
        return {
          ...text,
          launch: (engine, chosen) =>
            engine.model?.structured({
              instructions: input.instructions ?? null,
              prompt: input.prompt,
              languages: input.languages,
              maxOutputChars: text.max(chosen.limits),
              reach: chosen.reach,
              ...namesOf(chosen),
              schema: input.schema,
            }) ?? null,
          check: (value) => {
            const parsed = parseAiValue(value)
            if (parsed === null) return reject(ERROR)
            return deps.validate(input.schema, parsed.value) === true ? { ok: true, value: parsed, outputChars: 0 } : reject({ status: 'invalid-output' })
          },
        }
      }),

    stream: (input) =>
      run<AiTextResult>('stream', () => {
        const text = textPlan(input)
        if (text === null || typeof input.onText !== 'function') return null
        /** The last snapshot the listener got; `null` before the first. */
        let delivered: string | null = null
        const deliver = (snapshot: string): void => {
          delivered = snapshot
          try {
            input.onText(snapshot)
          } catch {
            // A listener that throws loses that piece, not the run.
          }
        }
        return {
          ...text,
          launch: (engine, chosen, isOpen) =>
            engine.model?.stream({
              instructions: input.instructions ?? null,
              prompt: input.prompt,
              languages: input.languages,
              maxOutputChars: text.max(chosen.limits),
              reach: chosen.reach,
              ...namesOf(chosen),
              onText: (textSoFar) => {
                if (isOpen() && typeof textSoFar === 'string') deliver(cut(textSoFar, text.max(chosen.limits)))
              },
            }) ?? null,
          check: (value, chosen) => {
            const checked = checkText(value, text.max(chosen.limits))
            // The listener's last snapshot is the final text, also from an engine that gave it in one piece.
            if (checked.ok && checked.value.text !== delivered) deliver(checked.value.text)
            return checked
          },
        }
      }),

    translate: (input) =>
      run<AiTranslateResult>('translate', () => {
        if (!isTranslateInput(input)) return null
        const chars = input.texts.reduce((sum, item) => sum + item.length, input.context?.length ?? 0)
        return {
          requirement: { task: 'translate', from: input.from, to: input.to, ...(input.reach === undefined ? {} : { reach: input.reach }) },
          inputChars: chars,
          batch: input.texts.length,
          tooLong: (limits) => input.texts.length > limits.maxBatch || chars > limits.maxInputChars,
          launch: (engine, chosen) =>
            engine.translator?.translate({ texts: input.texts, from: input.from, to: input.to, context: input.context ?? null, reach: chosen.reach, ...namesOf(chosen) }) ?? null,
          // One translation per text, or none at all.
          check: (value) => {
            const parsed = parseAiTranslation(value, input.texts.length)
            if (parsed === null) return reject(ERROR)
            return { ok: true, value: parsed, outputChars: parsed.texts.reduce((sum, item) => sum + item.length, 0) }
          },
        }
      }),

    chat: (input) => run<AiChatResult>('chat', () => chatPlan<TSchema>(input, deps.chatConsent)),

    cancelAll: () => {
      for (const cancel of live) cancel()
    },
    running: () => live.length,
  }
}
