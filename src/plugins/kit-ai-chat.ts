/**
 * kit-ai-chat — what a chat asks of the runner (planning#1563): one answer to a whole conversation. The runner
 * (`kit-ai-run.ts`) fixes the engine, bounds the run and settles it, as for every other verb.
 *
 * - The WHOLE conversation counts: a photo in an old turn needs an engine that takes photos, because that turn is
 *   sent again. The requirement says so before an engine is chosen.
 * - What does not fit is left out in whole exchanges, the person's turn with the answers it got, oldest first. An
 *   answer without its question, or the reverse, would mislead the model. The last turn is never left out: when it
 *   alone does not fit, the run is `too-long`.
 * - Characters are the shell's measure, tokens the engine's. An engine that finds the conversation too long before
 *   it wrote anything is asked again without the oldest exchange. It is always the SAME engine: a conversation
 *   never moves to another one because it was long.
 * - WHO ANSWERS may be named by the app (`choice`). It is part of the requirement, so the choice, the question to the
 *   person and the run are about the same one. A photo in ANY turn makes it the pick for `pictures`. When the photos
 *   were left out because the conversation did not fit, what is sent has none, and the pick for `chat` holds.
 * - What the app sends along (`ext`) and the lines nobody here knows (`onLine`) pass through unread. Once a line was
 *   handed over the answer has begun: the engine is not asked again, or the app would hear it twice.
 * - TIME. A text, or a phase of the model's work, starts the wait for the next piece again. Asking again does not:
 *   it is the shell's doing and no sign that the model works. One ceiling covers every attempt.
 * - `done` says where the text really went: without its photos a chat may go to another place than the one chosen.
 * - The listener hears `thinking` once, when the run starts, then the whole text so far, and nothing after the end.
 */
import { aiHubModelChoice, aiHubModelsOf } from './kit-ai-chat-pick.js'
import type { AiChatRuns, AiEngineChatRequest, AiEngineChatTurn, AiEngineRun } from './kit-ai-engine.js'
import { parseHubModelName } from './kit-ai-hub-offer.js'
import { parseAiChatExt } from './kit-ai-json.js'
import { quietly } from './kit-ai-log.js'
import { field, isAiReach, parseChatTurns, parseOutputAsk } from './kit-ai-parse.js'
import { AI_ERROR, checkText, cut, reject, type RunPlan } from './kit-ai-run-text.js'
import { AI_CHAT_CEILING_MS } from './kit-ai-timers.js'
import type { AiCapabilities, AiChatInput, AiChatLine, AiChatProgress, AiChatResult, AiLimits } from './kit-ai-types.js'

/** A turn of the person and the answers it got. A conversation that starts with an answer has it alone, first. */
type Exchange = readonly AiEngineChatTurn[]

function exchangesOf(turns: readonly AiEngineChatTurn[]): readonly Exchange[] {
  return turns.reduce<readonly Exchange[]>((all, turn) => {
    const last = all.at(-1)
    return turn.role === 'person' || last === undefined ? [...all, [turn]] : [...all.slice(0, -1), [...last, turn]]
  }, [])
}

const charsOf = (turns: readonly AiEngineChatTurn[]): number => turns.reduce((sum, turn) => sum + turn.text.length, 0)
const imagesOf = (turns: readonly AiEngineChatTurn[]): number => turns.reduce((sum, turn) => sum + turn.images.length, 0)

/** The newest exchanges that fit, or `null` when the last one alone does not. */
function fit(exchanges: readonly Exchange[], instructionChars: number, limits: AiLimits, capabilities: AiCapabilities): readonly Exchange[] | null {
  const fits = (kept: readonly Exchange[]): boolean =>
    instructionChars + charsOf(kept.flat()) <= limits.maxInputChars && imagesOf(kept.flat()) <= (capabilities.images?.maxPerRun ?? 0)
  const from = exchanges.findIndex((_exchange, index) => fits(exchanges.slice(index)))
  return from === -1 ? null : exchanges.slice(from)
}

interface ChatAttempts {
  readonly runs: AiChatRuns
  readonly kept: readonly Exchange[]
  readonly request: Omit<AiEngineChatRequest, 'turns' | 'onText' | 'onHeard' | 'onLine'>
  readonly onText: (textSoFar: string) => void
  readonly onLine: ((line: AiChatLine) => void) | null
  /** A piece of the answer came: a text, or a phase of the model's work. */
  readonly heard: () => void
  /** The exchanges the engine is being asked with, each time it is asked. */
  readonly onAsk: (kept: readonly Exchange[]) => void
}

/** The engine's runs of one chat, as one run: asked again with less while it says `too-long` and gave nothing. */
function chatAttempts({ runs, kept, request, onText, onLine, heard, onAsk }: ChatAttempts): AiEngineRun<unknown> {
  let stopped = false
  /** The app got a text or a line of this answer. */
  let began = false
  const ask = (exchanges: readonly Exchange[]): AiEngineRun<unknown> => {
    onAsk(exchanges)
    let over = false
    const run = runs.chat({
      ...request,
      turns: exchanges.flat(),
      onText: (textSoFar) => {
        // A word of an attempt that has ended is not part of the next one's answer.
        if (over || typeof textSoFar !== 'string' || textSoFar === '') return
        began = true
        heard()
        onText(textSoFar)
      },
      onLine:
        onLine === null
          ? null
          : (line) => {
              if (over) return
              began = true
              onLine(line)
            },
      onHeard: () => {
        if (!over) heard()
      },
    })
    return {
      result: Promise.resolve(run.result).then((outcome) => {
        over = true
        return outcome
      }),
      cancel: () => run.cancel(),
    }
  }
  // The first one starts here and not in a promise: what the engine throws on its start is the runner's to see.
  let current = ask(kept)
  const settle = async (): Promise<Awaited<AiEngineRun<unknown>['result']>> => {
    let left = kept
    for (;;) {
      const outcome = await current.result
      if (stopped || began || left.length <= 1 || field(outcome, 'status') !== 'too-long') return outcome
      left = left.slice(1)
      current = ask(left)
    }
  }
  return {
    result: settle(),
    cancel() {
      stopped = true
      current.cancel()
    },
  }
}

/** `null`: the input is not a chat. */
export function chatPlan<TSchema>(input: AiChatInput): RunPlan<TSchema, AiChatResult> | null {
  const turns = parseChatTurns(input)
  const asked = parseOutputAsk(input.maxOutputChars)
  if (turns === null || asked === null || typeof input.onProgress !== 'function') return null
  const { instructions, languages, onProgress, onLine, reach, choice } = input
  if ((choice !== undefined && (typeof choice !== 'object' || choice === null)) || (onLine !== undefined && typeof onLine !== 'function')) return null
  const ext = input.ext === undefined ? null : parseAiChatExt(input.ext)
  // Something the app wants the hub to know that cannot travel: sending the chat without it would hide that.
  if (input.ext !== undefined && ext === null) return null
  const models = aiHubModelsOf(choice)
  const exchanges = exchangesOf(turns)
  const instructionChars = instructions?.length ?? 0
  const images = imagesOf(turns)
  const max = (limits: AiLimits): number => Math.min(asked ?? limits.maxOutputChars, limits.maxOutputChars)

  let droppedTurns = 0
  /** The last text the listener got. */
  let delivered = ''
  const deliver = (progress: AiChatProgress): void => {
    delivered = progress.text
    // A listener that throws loses that piece, not the run.
    quietly(() => onProgress(progress))
  }

  return {
    requirement: { task: 'chat', languages, ...(images === 0 ? {} : { images: true }), ...(reach === undefined ? {} : { reach }), ...(choice === undefined ? {} : { choice }) },
    inputChars: instructionChars + charsOf(turns),
    batch: 1,
    tooLong: (limits, capabilities) => fit(exchanges, instructionChars, limits, capabilities) === null,
    ceilingMs: AI_CHAT_CEILING_MS,
    launch: (engine, chosen, isOpen, heard) => {
      const kept = fit(exchanges, instructionChars, chosen.limits, chosen.capabilities)
      if (engine.chat === null || kept === null) return null
      deliver({ phase: 'thinking', text: '' })
      // Stopped by its own listener: nothing is sent.
      if (!isOpen()) return null
      return chatAttempts({
        runs: engine.chat,
        kept,
        request: { instructions: instructions ?? null, languages, maxOutputChars: max(chosen.limits), reach: chosen.reach, agreed: chosen.chatAgreed, models, ext },
        onText: (textSoFar) => {
          if (isOpen()) deliver({ phase: 'writing', text: cut(textSoFar, max(chosen.limits)) })
        },
        onLine:
          onLine === undefined
            ? null
            : (line) => {
                if (isOpen()) quietly(() => onLine(line))
              },
        heard,
        onAsk: (left) => {
          droppedTurns = turns.length - left.flat().length
        },
      })
    },
    check: (value, chosen) => {
      const checked = checkText(value, max(chosen.limits))
      if (!checked.ok) return checked
      const went = field(value, 'reach')
      // A place that is not one: nobody could say where the text has been.
      if (went !== undefined && !isAiReach(went)) return reject(AI_ERROR)
      // The last progress is the answer, also from an engine that gave it in one piece.
      if (checked.value.text !== delivered) deliver({ phase: 'writing', text: checked.value.text })
      const by = parseHubModelName(field(value, 'model'))
      const more = {
        ...(ext === null ? {} : { ext: field(value, 'extSent') === true ? ('sent' as const) : ('not-taken' as const) }),
        ...(by === null ? {} : { answeredBy: { id: aiHubModelChoice(by.id), label: by.label } }),
      }
      return { ...checked, value: { ...checked.value, droppedTurns, ...more }, ...(went === undefined ? {} : { reach: went }) }
    },
    chatFacts: () => ({ turns: turns.length, droppedTurns, images }),
  }
}
