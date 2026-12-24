/**
 * kit-ai-hub-engine — the hub as an AI engine of the shell (planning#1520), over the `ai-assist` capability.
 *
 * NOTHING HAPPENS BEFORE `subscribe()`. Making the engine calls nothing, arms nothing and listens to nothing; the
 * shell's owner subscribes when it starts (`kit-ai-shell.ts`), and it never starts while the Assistant page is not
 * offered (`kit-ai.ts`). `dispose()` makes it quiet again.
 *
 * STATUS. `status()` is a snapshot of the last read of `getAvailability`, a query with an empty input: no text
 * can travel in it. The read is made when the engine is subscribed, when the link changes (connected, another
 * hub, another person), after a run that says the hub's facts moved, and again when someone asks and the last one
 * is older than `AI_HUB_STATUS_FRESH_MS`. `status()` starts that read and answers the snapshot it has.
 * - not connected, or no client: `unavailable: hub-unreachable`, with no call;
 * - no such capability on the hub: `unavailable: not-supported`; refused by role: `unavailable: hub-not-permitted`;
 * - the hub's own answer otherwise (`hub-not-configured` is also what a cloud model answers while the
 *   administrator has not allowed an online service);
 * - a read that failed or did not answer within `AI_HUB_STATUS_TIMEOUT_MS` is `unknown`, never "not configured",
 *   and is tried again by itself after `AI_HUB_STATUS_RETRY_MS`. After `AI_HUB_STATUS_ATTEMPTS` failures in a row
 *   it is `unavailable: hub-unreachable` and the engine stops trying until it is asked again: nobody waits for
 *   ever on a hub that does not answer, and nothing polls one.
 * A run never changes the status by itself: only a read does (the engine rule of `kit-ai-engine.ts`).
 *
 * RUNS. Each carries an id made here and the reach the person accepted; the hub refuses, unrun, when its reach is
 * wider. `stream` is `generate`: the hub answers in one piece and the runner hands that piece to the listener.
 * Every outcome is a value: a rejected call is read by its error (`kit-ai-hub-wire.ts`), never thrown on.
 * `cancel()` settles the run as `cancelled` at once and tells the hub to stop that id, once. How long a run may
 * take is the runner's bound (`AI_RUN_TIMEOUT_MS`), which ends it through this same `cancel()`.
 *
 * LOGS. One line when the status read changes its answer, of closed words. Never a text, an id or an error message.
 */
import { AiSchema } from '@dominevo/types/client'
import type { AiSchema as AiSchemaShape } from '@dominevo/types'

import type { AiEngineOutcome, AiEngineRun, AiEngineTextRequest, AiHubEngine, AiHubEngineStatus, AiHubReach } from './kit-ai-engine.js'
import type { AiHubCalls } from './kit-ai-hub-calls.js'
import { sameAiHubLink, type AiHubClient, type AiHubLink, type AiHubLinkState } from './kit-ai-hub-link.js'
import {
  HUB_UNREACHABLE,
  hubFailureOfError,
  hubOutcomeIsNews,
  hubStatusOfError,
  hubTextOutcome,
  hubTranslateOutcome,
  hubValueOutcome,
  isAiHubReach,
  parseHubAvailability,
  HUB_NOT_SUPPORTED,
} from './kit-ai-hub-wire.js'
import { aiLogWriter, quietly, type AiLogSink } from './kit-ai-log.js'
import { promised, safeAiTimers, type AiTimerClear, type AiTimers } from './kit-ai-timers.js'
import type { AiFailure, AiLimits } from './kit-ai-types.js'

/** A read of the hub's availability that has not answered after this long counts as failed. */
export const AI_HUB_STATUS_TIMEOUT_MS = 8_000
/** A status older than this is read again when someone asks. */
export const AI_HUB_STATUS_FRESH_MS = 60_000
/** A read that failed is tried again after this long; one the hub answered `unknown`, when someone asks after it. */
export const AI_HUB_STATUS_RETRY_MS = 10_000
/** Failed reads in a row after which the engine stops saying `unknown` and says `hub-unreachable`. */
export const AI_HUB_STATUS_ATTEMPTS = 3

export interface AiHubEngineDeps {
  readonly link: AiHubLink
  readonly calls: AiHubCalls
  readonly timers: AiTimers
  readonly now: () => number
  /** A UUID for one run; the hub's `cancel` names it. May throw: the run is then `error` and nothing is sent. */
  readonly newRequestId: () => string
  readonly log: AiLogSink | null
}

/** What the owner of the engine does besides running it. */
export interface AiHubEngineControls {
  /** Starts the engine for this listener, called after `status()` changed. Returns the way to stop. */
  subscribe(listener: () => void): () => void
  /** Stops listening and reading. The engine answers `unknown` until it is subscribed again. */
  dispose(): void
}
export type AiHubShellEngine = AiHubEngine<AiSchemaShape> & AiHubEngineControls

interface Reading {
  readonly status: AiHubEngineStatus
  /** `null`: nothing was read for this link yet. */
  readonly at: number | null
}

const UNKNOWN: AiHubEngineStatus = { state: 'unknown' }
const UNREAD: Reading = { status: UNKNOWN, at: null }
const ERROR: AiFailure = { status: 'error' }
const NO_LIMITS: AiLimits = { contextTokens: null, maxInputChars: 0, maxOutputChars: 0, maxBatch: 0 }
const noop = (): void => undefined

const settled = <T>(outcome: AiEngineOutcome<T>): AiEngineRun<T> => ({ result: Promise.resolve(outcome), cancel: noop })

const statusWord = (status: AiHubEngineStatus): string => (status.state === 'unavailable' ? status.reason : status.state === 'ready' ? status.reach : status.state)

export function createAiHubEngine(deps: AiHubEngineDeps): AiHubShellEngine {
  const timers = safeAiTimers(deps.timers)
  const write = deps.log === null ? null : aiLogWriter(deps.log)
  let listeners: readonly (() => void)[] = []
  let stopLink: (() => void) | null = null
  /** The link the reading belongs to. */
  let seen: AiHubLinkState | null = null
  let reading = UNREAD
  let failures = 0
  /** The read in flight; a read whose number is not this one is dropped. */
  let reads = 0
  let inFlight = false
  let clearReadBound: AiTimerClear = noop
  let clearRetry: AiTimerClear = noop

  const clock = (): number => {
    try {
      const now = deps.now()
      return Number.isFinite(now) ? now : 0
    } catch {
      return 0
    }
  }
  const link = (): AiHubLinkState => deps.link.current()
  const reachable = (state: AiHubLinkState): state is AiHubLinkState & { readonly client: AiHubClient } => state.client !== null && state.connected
  const tell = (): void => {
    for (const listener of listeners) quietly(listener)
  }

  const forget = (): void => {
    reads += 1
    inFlight = false
    clearReadBound()
    clearReadBound = noop
    clearRetry()
    clearRetry = noop
    reading = UNREAD
    failures = 0
  }

  const take = (status: AiHubEngineStatus | null): void => {
    failures = status === null ? failures + 1 : 0
    const next = status ?? (failures >= AI_HUB_STATUS_ATTEMPTS ? HUB_UNREACHABLE : UNKNOWN)
    const before = statusWord(reading.status)
    reading = { status: next, at: clock() }
    const word = statusWord(next)
    // i18n-ok: a diagnostic log line of closed words, never shown to a person
    if (word !== before) write?.({ message: `ai-hub-status status=${word} read=${status === null ? 'failed' : 'answered'}`, data: { status: word, read: status === null ? 'failed' : 'answered' } })
    tell()
    // A failed read is tried again without being asked, a bounded number of times.
    if (status === null && failures < AI_HUB_STATUS_ATTEMPTS) clearRetry = timers.set(() => read(), AI_HUB_STATUS_RETRY_MS)
  }

  const read = (): void => {
    const state = link()
    if (stopLink === null || inFlight || !reachable(state)) return
    clearRetry()
    clearRetry = noop
    reads += 1
    const mine = reads
    inFlight = true
    const finish = (status: AiHubEngineStatus | null): void => {
      if (mine !== reads || !inFlight) return
      inFlight = false
      clearReadBound()
      clearReadBound = noop
      take(status)
    }
    clearReadBound = timers.set(() => finish(null), AI_HUB_STATUS_TIMEOUT_MS)
    promised(() => deps.calls.availability(state.client)).then(
      // `null` is the helper's word for a client with no such router.
      (answer) => finish(answer === null ? HUB_NOT_SUPPORTED : parseHubAvailability(answer)),
      (error: unknown) => finish(hubStatusOfError(error)),
    )
  }

  const onLink = (): void => {
    const next = link()
    if (seen !== null && sameAiHubLink(seen, next)) return
    seen = next
    forget()
    read()
    tell()
  }

  const stale = (): boolean => {
    if (reading.at === null) return true
    const keep = failures > 0 || reading.status.state === 'unknown' ? AI_HUB_STATUS_RETRY_MS : AI_HUB_STATUS_FRESH_MS
    return clock() - reading.at >= keep
  }

  const status = (): AiHubEngineStatus => {
    if (stopLink === null) return UNKNOWN
    const state = link()
    if (!reachable(state)) return HUB_UNREACHABLE
    // The link moved and its listener has not run yet: what was read belongs to another hub or person.
    if (seen === null || !sameAiHubLink(seen, state)) return UNKNOWN
    if (stale()) read()
    return reading.status
  }

  const limits = (): AiLimits => (reading.status.state === 'ready' ? reading.status.limits : NO_LIMITS)

  /** One run on the hub. `send` gets the client, the run's id and the accepted reach; `outcome` reads its answer. */
  function run<T>(
    asked: unknown,
    send: (client: AiHubClient, requestId: string, accepted: AiHubReach) => Promise<unknown>,
    outcome: (answer: unknown, accepted: AiHubReach, own: AiLimits) => AiEngineOutcome<T>,
  ): AiEngineRun<T> {
    const state = link()
    if (stopLink === null || !reachable(state)) return settled({ status: 'unavailable', reason: 'hub-unreachable' })
    // A text the person agreed to keep on the device is never sent, whatever asked for it.
    if (!isAiHubReach(asked)) return settled(ERROR)
    let requestId: string
    try {
      requestId = deps.newRequestId()
    } catch {
      return settled(ERROR)
    }
    const own = limits()
    let open = true
    let resolve: (value: AiEngineOutcome<T>) => void = noop
    const result = new Promise<AiEngineOutcome<T>>((done) => {
      resolve = done
    })
    const end = (value: AiEngineOutcome<T>): void => {
      if (!open) return
      open = false
      resolve(value)
      if (!hubOutcomeIsNews(value)) return
      // The hub's reach, policy or permission is not what was read: ask again, whatever the age of the reading.
      reading = { status: reading.status, at: null }
      read()
    }
    const read_ = (answer: unknown): AiEngineOutcome<T> => {
      try {
        return outcome(answer, asked, own)
      } catch {
        return ERROR
      }
    }
    promised(() => send(state.client, requestId, asked)).then(
      (answer) => end(read_(answer)),
      (error: unknown) => end(hubFailureOfError(error, reachable(link()))),
    )
    return {
      result,
      cancel() {
        if (!open) return
        end({ status: 'cancelled' })
        promised(() => deps.calls.cancel(state.client, requestId)).then(noop, noop)
      },
    }
  }

  const text = (request: AiEngineTextRequest, schema: AiSchemaShape | null): ((client: AiHubClient, requestId: string, accepted: AiHubReach) => Promise<unknown>) => {
    const maxOutputChars = Number.isFinite(request.maxOutputChars) ? Math.floor(request.maxOutputChars) : 0
    return (client, requestId, acceptedReach) =>
      deps.calls.generate(client, {
        requestId,
        acceptedReach,
        prompt: request.prompt,
        languages: [...request.languages],
        ...(request.instructions === null ? {} : { instructions: request.instructions }),
        ...(maxOutputChars >= 1 ? { maxOutputChars } : {}),
        ...(schema === null ? {} : { schema }),
      })
  }

  return {
    id: 'hub',
    place: 'hub',
    status,
    model: {
      generate: (request) => run(request.reach, text(request, null), hubTextOutcome),
      stream: (request) => run(request.reach, text(request, null), hubTextOutcome),
      structured: (request) => {
        // The schema is the app's: it is sent only as the closed subset the hub takes, read anew here.
        const schema = AiSchema.safeParse(request.schema)
        return schema.success ? run(request.reach, text(request, schema.data), hubValueOutcome) : settled(ERROR)
      },
    },
    translator: {
      translate: (request) =>
        run(
          request.reach,
          (client, requestId, acceptedReach) =>
            deps.calls.translate(client, {
              requestId,
              acceptedReach,
              texts: [...request.texts],
              from: request.from,
              to: request.to,
              ...(request.context === null ? {} : { context: request.context }),
            }),
          (answer, accepted, own) => hubTranslateOutcome(answer, accepted, own, request.texts.length),
        ),
    },
    subscribe(listener) {
      listeners = [...listeners, listener]
      if (stopLink === null) {
        stopLink = deps.link.subscribe(onLink)
        seen = link()
        forget()
        read()
      }
      return () => {
        listeners = listeners.filter((other) => other !== listener)
      }
    },
    dispose() {
      const stop = stopLink
      stopLink = null
      listeners = []
      seen = null
      forget()
      if (stop !== null) quietly(stop)
    },
  }
}
