/**
 * kit-ai-hub-engine — the hub as an AI engine of the shell (planning#1520), over the `ai-assist` capability.
 *
 * NOTHING HAPPENS BEFORE `subscribe()` AND `want(true)`. Making the engine calls nothing, arms nothing and listens
 * to nothing; the shell's owner subscribes when it starts (`kit-ai-shell.ts`), and it never starts while the
 * Assistant page is not offered (`kit-ai.ts`). A subscribed engine still reads nothing until the owner says the
 * person's choice lets a run go to the hub: with the assistant switched off, or "only this device", the hub is not
 * asked anything, and the status is `not-in-use`, which is not `unknown`: no answer is on its way. A run that is
 * on the hub when the choice turns away from it is cancelled then, and the hub is told to stop it: that cancel
 * is the only call made after the choice. `dispose()` makes it quiet again.
 *
 * STATUS. `status()` is a snapshot of the last read of `getAvailability`, a query with an empty input: no text
 * can travel in it. The read is made when the engine is subscribed and wanted, when the link changes (connected, another
 * hub, another person), after a run that says the hub's facts moved, and again when someone asks and the last one
 * is older than `AI_HUB_STATUS_FRESH_MS`. `status()` starts that read and answers the snapshot it has.
 * - not connected, or no client: `unavailable: hub-unreachable`, with no call;
 * - no such capability on the hub: `unavailable: not-supported`, kept for as long as the link is the same one (a
 *   hub gains a capability by restarting, which is a new link), so a hub without it is asked once and not again;
 * - refused by role: `unavailable: hub-not-permitted`;
 * - the hub's own answer otherwise (`hub-not-configured` is also what a cloud model answers while the
 *   administrator has not allowed an online service);
 * - a read that failed or did not answer within `AI_HUB_STATUS_TIMEOUT_MS` is `unknown`, never "not configured",
 *   and is tried again by itself after `AI_HUB_STATUS_RETRY_MS`. After `AI_HUB_STATUS_ATTEMPTS` failures in a row
 *   it is `unavailable: hub-unreachable` and the engine stops trying until it is asked again: nobody waits for
 *   ever on a hub that does not answer, and nothing polls one.
 * A run never changes the status by itself: only a read does (the engine rule of `kit-ai-engine.ts`). The one
 * exception is a chat the hub refuses, unrun, naming where it would go now (`consent-needed`): that destination
 * replaces the one that was read, at once, because the person's next tap must ask about it and not the old one.
 *
 * RUNS. Each carries an id made here and the reach the person accepted; the hub refuses, unrun, when its reach is
 * wider. `stream` is `generate`: the hub answers a text in one piece and the runner hands that piece to the listener.
 * Every outcome is a value: a rejected call is read by its error (`kit-ai-hub-wire.ts`), never thrown on.
 * `cancel()` settles the run as `cancelled` at once and tells the hub to stop that id, once. How long a run may
 * take is the runner's bound (`AI_RUN_TIMEOUT_MS`), which ends it through this same `cancel()`.
 *
 * A RUN THE CONNECTION DROPPED. The transport fails a call in flight the moment its socket closes, BEFORE the
 * connection state says so, and never sends it again. Such a rejection carries no answer of the hub and is
 * `unavailable: hub-unreachable` whatever the link says at that instant. The hub may still be working on it, so
 * its id is kept (`AI_HUB_ORPHANS_KEPT` at most), and so is the id of a run cancelled while the hub could not be
 * told. The hub is told to stop each, once it was told, when the connection is there again for the same person
 * (or at the first read it answers, on a connection whose state never moved). That does not wait for the hub to be
 * in use again. The run itself is NEVER sent again.
 *
 * A CHAT (planning#1563) is another road: a plain HTTP request whose answer is streamed (`kit-ai-hub-chat.ts`).
 * Closing the request is what stops it on the hub, so a chat has no `cancel` call and leaves no id behind. A hub
 * whose availability says nothing of chat is an older one: `not-supported`, with no call. One whose availability was
 * not read yet is not: that chat ends as every run asked for while the status is `unknown`. Its time has two bounds
 * of the runner, one for each wait and one for all of it.
 * A chat the hub refused because the sign-in ran out (`hub-session-renewing`) has the app renew it (`renewSession`),
 * and is NEVER sent again by itself: the person does, and the request then carries the new token.
 *
 * WHAT IS NOT SENT. What the hub would refuse by the shape of its input is answered here, as the contract's value
 * and with no call (`hubTextRefusal`, `hubTranslateRefusal`): a text over the hub's fixed bound is `too-long`, a
 * language tag the hub cannot read is `language-not-supported`. An empty text needs no translation: it is not
 * sent and comes back empty at its place.
 *
 * LOGS. One line when the status read changes its answer, of closed words. Never a text, an id or an error message.
 */
import { AiSchema } from '@dominevo/types/client'
import type { AiSchema as AiSchemaShape } from '@dominevo/types'

import { hubChatFor } from './kit-ai-chat-pick.js'
import type { AiChatDestination } from './kit-ai-consent.js'
import type { AiEngineChatRequest, AiEngineChatResult, AiEngineOutcome, AiEngineRun, AiEngineTextRequest, AiHubEngine, AiHubEngineStatus, AiHubReach } from './kit-ai-engine.js'
import type { AiHubCalls } from './kit-ai-hub-calls.js'
import { runHubChat, type AiChatPhotoSource } from './kit-ai-hub-chat.js'
import { sameAiHubLink, type AiHubClient, type AiHubLink, type AiHubLinkState } from './kit-ai-hub-link.js'
import { isAiHubReach } from './kit-ai-hub-offer.js'
import {
  HUB_UNREACHABLE,
  hubFailureOfError,
  isHubUnanswered,
  hubOutcomeIsNews,
  hubStatusOfError,
  hubTextOutcome,
  hubTextRefusal,
  hubTranslateOutcome,
  hubTranslateRefusal,
  hubTranslationsInPlace,
  hubValueOutcome,
  parseHubAvailability,
  HUB_NOT_SUPPORTED,
} from './kit-ai-hub-wire.js'
import { aiLogWriter, quietly, type AiLogSink } from './kit-ai-log.js'
import { promised, safeAiTimers, type AiTimerClear, type AiTimers } from './kit-ai-timers.js'
import type { AiFailure, AiLimits, AiTranslateResult } from './kit-ai-types.js'

/** A read of the hub's availability that has not answered after this long counts as failed. */
export const AI_HUB_STATUS_TIMEOUT_MS = 8_000
/** A status older than this is read again when someone asks. */
export const AI_HUB_STATUS_FRESH_MS = 60_000
/** A read that failed is tried again after this long; one the hub answered `unknown`, when someone asks after it. */
export const AI_HUB_STATUS_RETRY_MS = 10_000
/** Failed reads in a row after which the engine stops saying `unknown` and says `hub-unreachable`. */
export const AI_HUB_STATUS_ATTEMPTS = 3
/** Runs the connection dropped whose ids are kept to tell the hub to stop them; the oldest is forgotten first. */
export const AI_HUB_ORPHANS_KEPT = 8

export interface AiHubEngineDeps {
  readonly link: AiHubLink
  readonly calls: AiHubCalls
  readonly timers: AiTimers
  readonly now: () => number
  /** A UUID for one run; the hub's `cancel` names it. May throw: the run is then `error` and nothing is sent. */
  readonly newRequestId: () => string
  readonly log: AiLogSink | null
  /** Where the photos of a chat are read from. `null`: this engine takes no photos. */
  readonly photos: AiChatPhotoSource | null
  /** Has the app renew the sign-in the hub refused. The app makes one renewal of many calls; nobody waits for it. */
  readonly renewSession: () => void
}

/** What the owner of the engine does besides running it. */
export interface AiHubEngineControls {
  /** Starts the engine for this listener, called after `status()` changed. Returns the way to stop. */
  subscribe(listener: () => void): () => void
  /**
   * Whether the person's choice lets a run go to the hub. `false` (also the answer before anyone said): the hub
   * is asked nothing and the status is `not-in-use`. Turning to `false` cancels the runs that are on the hub.
   */
  want(wanted: boolean): void
  /** Stops listening and reading. The engine answers `unknown` until it is subscribed again. */
  dispose(): void
}
export type AiHubShellEngine = AiHubEngine<AiSchemaShape> & AiHubEngineControls

interface Reading {
  readonly status: AiHubEngineStatus
  /** `null`: nothing was read for this link yet. */
  readonly at: number | null
}

/** A run whose call ended with no answer of the hub: the hub may still be working on it. */
interface Orphan {
  readonly person: string | null
  readonly requestId: string
}

const UNKNOWN: AiHubEngineStatus = { state: 'unknown' }
const NOT_IN_USE: AiHubEngineStatus = { state: 'not-in-use' }
const UNREAD: Reading = { status: UNKNOWN, at: null }
const ERROR: AiFailure = { status: 'error' }
const NO_LIMITS: AiLimits = { contextTokens: null, maxInputChars: 0, maxOutputChars: 0, maxBatch: 0 }
const noop = (): void => undefined

const settled = <T>(outcome: AiEngineOutcome<T>): AiEngineRun<T> => ({ result: Promise.resolve(outcome), cancel: noop })

const statusWord = (status: AiHubEngineStatus): string => (status.state === 'unavailable' ? status.reason : status.state === 'ready' ? status.reach : status.state)

/** A hub that looks at photos is of no use to an engine that has none to send: the status must not promise it. */
const withoutPhotos = (status: AiHubEngineStatus | null): AiHubEngineStatus | null =>
  status?.state === 'ready' && status.chat !== null ? { ...status, chat: { ...status.chat, images: null, models: status.chat.models.map((model) => ({ ...model, images: null })) } } : status

export function createAiHubEngine(deps: AiHubEngineDeps): AiHubShellEngine {
  const parse = (answer: unknown): AiHubEngineStatus | null => (deps.photos === null ? withoutPhotos(parseHubAvailability(answer)) : parseHubAvailability(answer))
  const timers = safeAiTimers(deps.timers)
  const write = deps.log === null ? null : aiLogWriter(deps.log)
  let listeners: readonly (() => void)[] = []
  let stopLink: (() => void) | null = null
  let wanted = false
  let orphans: readonly Orphan[] = []
  /** The way to cancel every run that has not ended. */
  let live: readonly (() => void)[] = []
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

  const keep = (orphan: Orphan): void => {
    if (orphans.some((other) => other.requestId === orphan.requestId)) return
    orphans = [...orphans, orphan].slice(-AI_HUB_ORPHANS_KEPT)
  }

  /** Tells the hub to stop a run. One that could not be told is kept, to be told when the hub is there again. */
  const stopOnHub = (client: AiHubClient, orphan: Orphan): void => {
    promised(() => deps.calls.cancel(client, orphan.requestId)).then(
      (told) => {
        if (told !== true) keep(orphan)
      },
      () => keep(orphan),
    )
  }

  /** The hub is there for this person again: the runs it could not be told to stop are stopped, each told once. */
  const stopOrphans = (): void => {
    const state = link()
    if (stopLink === null || orphans.length === 0 || !reachable(state)) return
    const mine = orphans.filter((orphan) => orphan.person === state.person)
    orphans = []
    for (const orphan of mine) stopOnHub(state.client, orphan)
  }

  const take = (status: AiHubEngineStatus | null): void => {
    failures = status === null ? failures + 1 : 0
    const next = status ?? (failures >= AI_HUB_STATUS_ATTEMPTS ? HUB_UNREACHABLE : UNKNOWN)
    const before = statusWord(reading.status)
    reading = { status: next, at: clock() }
    if (status !== null) stopOrphans()
    const word = statusWord(next)
    // i18n-ok: a diagnostic log line of closed words, never shown to a person
    if (word !== before) write?.({ message: `ai-hub-status status=${word} read=${status === null ? 'failed' : 'answered'}`, data: { status: word, read: status === null ? 'failed' : 'answered' } })
    tell()
    // A failed read is tried again without being asked, a bounded number of times.
    if (status === null && failures < AI_HUB_STATUS_ATTEMPTS) clearRetry = timers.set(() => read(), AI_HUB_STATUS_RETRY_MS)
  }

  const read = (): void => {
    const state = link()
    if (stopLink === null || !wanted || inFlight || !reachable(state)) return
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
      (answer) => finish(answer === null ? HUB_NOT_SUPPORTED : parse(answer)),
      (error: unknown) => finish(hubStatusOfError(error)),
    )
  }

  const onLink = (): void => {
    const next = link()
    if (seen !== null && sameAiHubLink(seen, next)) return
    seen = next
    forget()
    // Not a read: the runs left on the hub are stopped whether or not the hub is in use.
    stopOrphans()
    read()
    tell()
  }

  const stale = (): boolean => {
    if (reading.at === null) return true
    // A hub without the capability gains it by restarting, which is another link: it is not asked again on this one.
    if (reading.status.state === 'unavailable' && reading.status.reason === 'not-supported') return false
    const keep = failures > 0 || reading.status.state === 'unknown' ? AI_HUB_STATUS_RETRY_MS : AI_HUB_STATUS_FRESH_MS
    return clock() - reading.at >= keep
  }

  const status = (): AiHubEngineStatus => {
    if (stopLink === null) return UNKNOWN
    if (!wanted) return NOT_IN_USE
    const state = link()
    if (!reachable(state)) return HUB_UNREACHABLE
    // The link moved and its listener has not run yet: what was read belongs to another hub or person.
    if (seen === null || !sameAiHubLink(seen, state)) return UNKNOWN
    if (stale()) read()
    return reading.status
  }

  const limits = (): AiLimits => (reading.status.state === 'ready' ? reading.status.limits : NO_LIMITS)

  /** The hub's reach, policy or permission is not what was read: ask again, whatever the age of the reading. */
  const readAgainAfter = (outcome: AiEngineOutcome<unknown>): void => {
    // Nothing is read for a hub that is no longer in use.
    if (!wanted || !hubOutcomeIsNews(outcome)) return
    reading = { status: reading.status, at: null }
    read()
  }

  /** The hub named where a chat with this model goes now: the next question to the person is about that. */
  const move = (to: AiChatDestination, model: string | null): void => {
    const now = reading.status
    if (now.state !== 'ready' || now.chat === null) return
    const { chat } = now
    if (model !== null) {
      // A picked model has one destination, with photos and without.
      const models = chat.models.map((other) =>
        other.id === model ? { ...other, text: { ...to, images: false }, images: other.images === null ? null : { ...other.images, destination: { ...to, images: true } } } : other,
      )
      reading = { ...reading, status: { ...now, chat: { ...chat, models } } }
      return tell()
    }
    const images = to.images && chat.images !== null ? { ...chat.images, destination: to } : chat.images
    reading = { ...reading, status: { ...now, chat: { ...chat, images, text: to.images ? chat.text : to } } }
    tell()
  }

  const startChat = (request: AiEngineChatRequest): AiEngineRun<AiEngineChatResult> => {
    const state = link()
    if (stopLink === null || !wanted || !reachable(state)) return settled({ status: 'unavailable', reason: 'hub-unreachable' })
    const known = status()
    if (known.state === 'unavailable') return settled({ status: 'unavailable', reason: known.reason })
    // Not read yet, as right after the connection moved: nobody can say that this hub serves no chat.
    if (known.state !== 'ready') return settled(ERROR)
    if (known.chat === null) return settled({ status: 'unavailable', reason: 'not-supported' })
    // Gone since it was chosen: the hub's default never answers in its place.
    // By what is sent now, not by what the app asked with: the photos may have been left out to make it fit.
    const withPhoto = request.turns.some((turn) => turn.images.length > 0)
    const { models, ...rest } = request
    const model = withPhoto ? models.images : models.text
    const offer = hubChatFor(known.chat, model, withPhoto)
    if (offer === null) return settled({ status: 'unavailable', reason: 'model-not-available' })
    let requestId: string
    try {
      requestId = deps.newRequestId()
    } catch {
      return settled(ERROR)
    }
    const { client } = state
    const chat = runHubChat({ send: (body, signal) => deps.calls.chat(client, body, signal), photos: deps.photos, timers }, requestId, { ...rest, model }, offer)
    live = [...live, chat.cancel]
    const result = chat.result.then(({ outcome, moved }) => {
      live = live.filter((other) => other !== chat.cancel)
      // What was read for another hub or person since is not this run's to change.
      if (seen !== null && sameAiHubLink(seen, state)) {
        if (outcome.status === 'unavailable' && outcome.reason === 'hub-session-renewing') quietly(deps.renewSession)
        if (moved !== null) move(moved, model)
        readAgainAfter(outcome)
      }
      return outcome
    })
    return { result, cancel: chat.cancel }
  }

  /**
   * One run on the hub. `before` answers what needs no call (a refusal by the hub's fixed bounds, or a result
   * there is nothing to ask for); `send` gets the client, the run's id and the accepted reach; `outcome` reads
   * its answer.
   */
  function run<T>(
    asked: unknown,
    before: (own: AiLimits) => AiEngineOutcome<T> | null,
    send: (client: AiHubClient, requestId: string, accepted: AiHubReach) => Promise<unknown>,
    outcome: (answer: unknown, accepted: AiHubReach, own: AiLimits) => AiEngineOutcome<T>,
  ): AiEngineRun<T> {
    const state = link()
    if (stopLink === null || !wanted || !reachable(state)) return settled({ status: 'unavailable', reason: 'hub-unreachable' })
    // A text the person agreed to keep on the device is never sent, whatever asked for it.
    if (!isAiHubReach(asked)) return settled(ERROR)
    const own = limits()
    let early: AiEngineOutcome<T> | null
    try {
      early = before(own)
    } catch {
      return settled(ERROR)
    }
    if (early !== null) return settled(early)
    let requestId: string
    try {
      requestId = deps.newRequestId()
    } catch {
      return settled(ERROR)
    }
    const orphan: Orphan = { person: state.person, requestId }
    const client = state.client
    let open = true
    /** The hub was asked to stop this run; whether it heard is the business of `stopOnHub`. */
    let stopAsked = false
    let resolve: (value: AiEngineOutcome<T>) => void = noop
    const result = new Promise<AiEngineOutcome<T>>((done) => {
      resolve = done
    })
    const end = (value: AiEngineOutcome<T>): void => {
      if (!open) return
      open = false
      live = live.filter((other) => other !== cancel)
      resolve(value)
      readAgainAfter(value)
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
      (error: unknown) => {
        // A run that was cancelled first is not kept here: its cancel says by itself whether the hub heard it.
        if (isHubUnanswered(error) && !stopAsked) keep(orphan)
        end(hubFailureOfError(error, reachable(link())))
      },
    )
    function cancel(): void {
      if (!open) return
      end({ status: 'cancelled' })
      stopAsked = true
      // Without a connection there is nobody to tell now: the id waits for one.
      if (reachable(link())) stopOnHub(client, orphan)
      else keep(orphan)
    }
    live = [...live, cancel]
    return { result, cancel }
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
    // Whether this hub serves one is in its status: a candidate whose offer is `null` says `not-supported`.
    chat: { takesImages: deps.photos !== null, chat: startChat },
    model: {
      generate: (request) => run(request.reach, (own) => hubTextRefusal(request, own), text(request, null), hubTextOutcome),
      stream: (request) => run(request.reach, (own) => hubTextRefusal(request, own), text(request, null), hubTextOutcome),
      structured: (request) => {
        // The schema is the app's: it is sent only as the closed subset the hub takes, read anew here.
        const schema = AiSchema.safeParse(request.schema)
        return schema.success ? run(request.reach, (own) => hubTextRefusal(request, own), text(request, schema.data), hubValueOutcome) : settled(ERROR)
      },
    },
    translator: {
      translate: (request) => {
        // An empty text needs no translation: it is not sent, and comes back empty at its place.
        const sent = request.texts.filter((item) => item !== '')
        const inPlace = (translated: readonly string[]): AiEngineOutcome<AiTranslateResult> => ({
          status: 'done',
          value: { texts: hubTranslationsInPlace(request.texts, translated), engine: 'model' },
        })
        return run<AiTranslateResult>(
          request.reach,
          (own) => hubTranslateRefusal(request, own) ?? (sent.length === 0 ? inPlace([]) : null),
          (client, requestId, acceptedReach) =>
            deps.calls.translate(client, {
              requestId,
              acceptedReach,
              texts: sent,
              from: request.from,
              to: request.to,
              ...(request.context === null ? {} : { context: request.context }),
            }),
          (answer, accepted, own) => {
            const outcome = hubTranslateOutcome(answer, accepted, own, sent.length)
            return outcome.status === 'done' ? inPlace(outcome.value.texts) : outcome
          },
        )
      },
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
    want(next) {
      if (wanted === next) return
      wanted = next
      // The choice turned away from the hub: what is running there is stopped, and nothing else is called.
      if (!next) for (const cancel of live) quietly(cancel)
      forget()
      read()
      tell()
    },
    dispose() {
      const stop = stopLink
      stopLink = null
      listeners = []
      seen = null
      wanted = false
      orphans = []
      live = []
      forget()
      if (stop !== null) quietly(stop)
    },
  }
}
