/** Test doubles for the hub engine specs: the hub's calls driven by hand, a link, and the hub's own answers. */
import { TRPCClientError } from '@trpc/client'

import type { AiEngineTextRequest, AiEngineTranslateRequest } from '../kit-ai-engine.js'
import type { AiHubCalls } from '../kit-ai-hub-calls.js'
import { createAiHubEngine, type AiHubShellEngine } from '../kit-ai-hub-engine.js'
import { createAiHubLinkStore, type AiHubClient, type AiHubLinkStore } from '../kit-ai-hub-link.js'
import { fakeAiTimers, type FakeAiTimers } from './kit-ai-fake-timers.js'
import { fakeAiLog, type FakeAiLog } from './kit-ai-fakes.js'

export const HUB_LIMITS = { contextTokens: 4096, maxInputChars: 100, maxOutputChars: 50, maxBatch: 3 }

/** What `getAvailability` answers for a hub that has a model. */
export function hubAvailable(reach: 'hub-local' | 'hub-cloud' = 'hub-local'): unknown {
  return { state: 'available', reach, limits: HUB_LIMITS, capabilities: { structured: 'validated', incremental: false, offline: false }, languages: null }
}

export const FORBIDDEN = { message: 'refused', data: { code: 'FORBIDDEN' } }
export const NO_PROCEDURE = { message: 'refused', data: { code: 'NOT_FOUND' } }
export const NO_PROVIDER = { message: 'refused', data: { code: 'PRECONDITION_FAILED', capRouteReason: 'no-provider' } }
/** What the transport rejects a call in flight with when its socket closes: its own error, no answer of the hub. */
export const SOCKET_CLOSED = TRPCClientError.from({ type: 'close', code: 1006, reason: '', wasClean: false })
/** The same transport's error for an answer it could not read: a failure on this side, with no code either. */
export const UNREADABLE_ANSWER = TRPCClientError.from(new Error('Unable to transform response from server'))
export const BROKEN = { message: 'the call broke', data: { code: 'INTERNAL_SERVER_ERROR' } }

/** One call the engine made. The spec answers it. */
export interface FakeHubCall {
  readonly client: AiHubClient
  readonly input: unknown
  answer(value: unknown): void
  reject(error: unknown): void
}

export interface FakeHubCalls {
  readonly calls: AiHubCalls
  readonly availability: FakeHubCall[]
  readonly generate: FakeHubCall[]
  readonly translate: FakeHubCall[]
  /** The ids the engine told the hub to stop. */
  readonly cancels: string[]
  /** While on, a cancel is asked for and does not reach the hub. */
  loseCancels(on: boolean): void
  /** Every call that could carry a person's text. */
  runs(): number
}

export function fakeHubCalls(): FakeHubCalls {
  const availability: FakeHubCall[] = []
  const generate: FakeHubCall[] = []
  const translate: FakeHubCall[] = []
  const cancels: string[] = []
  const lost = { on: false }
  const record = (into: FakeHubCall[], client: AiHubClient, input: unknown): Promise<unknown> =>
    new Promise<unknown>((answer, reject) => {
      into.push({ client, input, answer, reject })
    })
  return {
    availability,
    generate,
    translate,
    cancels,
    loseCancels(on) {
      lost.on = on
    },
    runs: () => generate.length + translate.length,
    calls: {
      availability: (client) => record(availability, client, {}),
      generate: (client, input) => record(generate, client, input),
      translate: (client, input) => record(translate, client, input),
      cancel: async (_client, requestId) => {
        cancels.push(requestId)
        return !lost.on
      },
    },
  }
}

export const CLIENT: AiHubClient = { name: 'client-a' }
export const OTHER_CLIENT: AiHubClient = { name: 'client-b' }

export interface HubRig {
  readonly engine: AiHubShellEngine
  readonly hub: FakeHubCalls
  readonly link: AiHubLinkStore
  readonly time: FakeAiTimers
  readonly log: FakeAiLog
  /** How many times the engine said its status changed. */
  told(): number
  /** Moves the engine's clock and its timers together. */
  pass(ms: number): void
  /** Subscribes, and says the person's choice lets a run go to the hub. */
  start(): void
  /** Connects, starts and answers the first read. */
  ready(answer?: unknown): Promise<void>
}

export interface HubRigOptions {
  /** Ids handed to the runs, in order. A missing one makes `newRequestId` throw. */
  readonly ids?: readonly string[]
}

export function hubRig(options: HubRigOptions = {}): HubRig {
  const hub = fakeHubCalls()
  const link = createAiHubLinkStore()
  const time = fakeAiTimers()
  const log = fakeAiLog()
  let now = 1_000
  let told = 0
  let ids = options.ids ?? ['run-1', 'run-2', 'run-3']
  const engine = createAiHubEngine({
    link,
    calls: hub.calls,
    timers: time.timers,
    now: () => now,
    newRequestId: () => {
      const [next, ...rest] = ids
      if (next === undefined) throw new Error('no id')
      ids = rest
      return next
    },
    log: log.sink,
  })
  const start = (): void => {
    engine.subscribe(() => {
      told += 1
    })
    engine.want(true)
  }
  const pass = (ms: number): void => {
    now += ms
    time.advance(ms)
  }
  return {
    engine,
    hub,
    link,
    time,
    log,
    told: () => told,
    pass,
    start,
    async ready(answer = hubAvailable()) {
      link.set({ client: CLIENT, connected: true, person: 'person-a' })
      start()
      hub.availability[0]?.answer(answer)
      for (let i = 0; i < 30; i++) await Promise.resolve()
    },
  }
}

export function textRequest(over: Partial<AiEngineTextRequest> = {}): AiEngineTextRequest {
  return { instructions: null, prompt: 'A short question', languages: ['en'], maxOutputChars: 40, reach: 'hub-local', ...over }
}

export function translateRequest(over: Partial<AiEngineTranslateRequest> = {}): AiEngineTranslateRequest {
  return { texts: ['first', 'second'], from: 'en', to: 'it', context: null, reach: 'hub-local', ...over }
}
