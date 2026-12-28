/** Test doubles for the hub engine specs: the hub's calls driven by hand, a link, and the hub's own answers. */
import { CommandOutcomeUnknownError, HubNotConnectedError } from '@dominevo/sdk'
import { TRPCClientError } from '@trpc/client'

import type { AiDestinationMark, AiEngineTextRequest, AiEngineTranslateRequest, AiHomeAnswer } from '../kit-ai-engine.js'
import type { AiHubCalls } from '../kit-ai-hub-calls.js'
import type { AiChatPhotoSource, HubChatReply } from '../kit-ai-hub-chat.js'
import type { HubChatBody } from '../kit-ai-hub-chat-wire.js'
import { createAiHubEngine, type AiHubShellEngine } from '../kit-ai-hub-engine.js'
import { createAiHubLinkStore, type AiHubClient, type AiHubLinkStore } from '../kit-ai-hub-link.js'
import { fakeAiTimers, type FakeAiTimers } from './kit-ai-fake-timers.js'
import { fakeAiLog, type FakeAiLog } from './kit-ai-fakes.js'

export const HUB_LIMITS = { contextTokens: 4096, maxInputChars: 100, maxOutputChars: 50, maxBatch: 3 }

/** What `getAvailability` answers for a hub that has a model. Without `chat` it serves none. */
export function hubAvailable(reach: 'hub-local' | 'hub-cloud' = 'hub-local', chat?: unknown): unknown {
  return {
    state: 'available',
    reach,
    limits: HUB_LIMITS,
    capabilities: { structured: 'validated', incremental: false, offline: false },
    languages: null,
    ...(chat === undefined ? {} : { chat }),
  }
}

/** The `chat` of the availability, as the contract writes it. */
export const HUB_CHAT_OFFER = {
  maxTurns: 40,
  maxTotalChars: 1000,
  maxOutputChars: 500,
  text: [{ reach: 'hub-local', destinationId: 'model-t', provider: 'Local', usesYourData: false, owner: 'house', resting: false, restingUntil: null }],
  images: {
    maxPerRun: 4,
    maxBytes: 2048,
    maxTotalBytes: 4096,
    mimeTypes: ['image/jpeg'],
    reach: 'hub-cloud',
    destinationId: 'model-p',
    provider: 'Online',
    usesYourData: false,
    owner: 'house',
    resting: false,
    restingUntil: null,
  },
  tools: [],
} as const

const bytesOf = (text: string): Uint8Array => new TextEncoder().encode(text)

/** A chat the engine sent. The spec answers it, piece by piece. */
export interface FakeHubChat {
  readonly client: AiHubClient
  readonly body: HubChatBody
  readonly signal: AbortSignal
  /** The body as text: a photo's bytes are not text, so only a spec that knows them should look. */
  text(): string
  /** The part `request`, parsed. */
  request(): unknown
  /** The answer begins. */
  begin(status?: number): void
  /** The next bytes of the answer: a text is written as it is, an object as one line. */
  write(piece: string | Uint8Array | Readonly<Record<string, unknown>>): void
  /** The body ends. */
  close(): void
  /** The connection breaks: before the answer began, or in the middle of it. */
  drop(): void
}

interface Waiting {
  readonly resolve: (piece: Uint8Array | null) => void
  readonly reject: (error: Error) => void
}

function fakeHubChat(client: AiHubClient, body: HubChatBody, signal: AbortSignal): { readonly chat: FakeHubChat; readonly reply: Promise<HubChatReply> } {
  let pieces: readonly (Uint8Array | null)[] = []
  let waiting: Waiting | null = null
  let broken = false
  let answer: (reply: HubChatReply) => void = () => undefined
  let refuse: (error: Error) => void = () => undefined
  const reply = new Promise<HubChatReply>((resolve, reject) => {
    answer = resolve
    refuse = reject
  })
  const push = (piece: Uint8Array | null): void => {
    const reader = waiting
    waiting = null
    if (reader === null) pieces = [...pieces, piece]
    else reader.resolve(piece)
  }
  const drop = (): void => {
    broken = true
    refuse(new Error('connection lost'))
    waiting?.reject(new Error('connection lost'))
    waiting = null
  }
  signal.addEventListener('abort', drop)
  const read = (): Promise<Uint8Array | null> => {
    const [next, ...rest] = pieces
    if (next !== undefined) {
      pieces = rest
      return Promise.resolve(next)
    }
    if (broken) return Promise.reject(new Error('connection lost'))
    return new Promise((resolve, reject) => {
      waiting = { resolve, reject }
    })
  }
  const text = (): string => new TextDecoder().decode(body.bytes)
  return {
    reply,
    chat: {
      client,
      body,
      signal,
      text,
      request: () => {
        const part = text().split('\r\n\r\n')[1]?.split('\r\n')[0]
        const value: unknown = JSON.parse(part ?? '')
        return value
      },
      begin: (status = 200) => answer({ status, read }),
      write: (piece) => push(piece instanceof Uint8Array ? piece : bytesOf(typeof piece === 'string' ? piece : `${JSON.stringify(piece)}\n`)),
      close: () => push(null),
      drop,
    },
  }
}

export const FORBIDDEN = { message: 'refused', data: { code: 'FORBIDDEN' } }
export const NO_PROCEDURE = { message: 'refused', data: { code: 'NOT_FOUND' } }
export const NO_PROVIDER = { message: 'refused', data: { code: 'PRECONDITION_FAILED', capRouteReason: 'no-provider' } }
/** What a call that was sent is rejected with when its socket goes before the answer: it may have run. */
export const SOCKET_CLOSED = new CommandOutcomeUnknownError()
/** What a call that never reached the socket is rejected with: it did not run and never will. */
export const NEVER_SENT = new HubNotConnectedError()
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
  readonly chat: FakeHubChat[]
  /** The ids the engine told the hub to stop. */
  readonly cancels: string[]
  /** What the hub was told about the data of the house. */
  readonly homeAnswers: { readonly destinations: readonly AiDestinationMark[]; readonly answer: AiHomeAnswer }[]
  /** While on, such an answer is refused by the hub. */
  refuseHomeAnswers(on: boolean): void
  /** While on, a cancel is asked for and does not reach the hub. */
  loseCancels(on: boolean): void
  /** Every call that could carry a person's text. */
  runs(): number
}

export function fakeHubCalls(): FakeHubCalls {
  const availability: FakeHubCall[] = []
  const generate: FakeHubCall[] = []
  const translate: FakeHubCall[] = []
  const chat: FakeHubChat[] = []
  const cancels: string[] = []
  const homeAnswers: { readonly destinations: readonly AiDestinationMark[]; readonly answer: AiHomeAnswer }[] = []
  const lost = { on: false }
  const refused = { on: false }
  const record = (into: FakeHubCall[], client: AiHubClient, input: unknown): Promise<unknown> =>
    new Promise<unknown>((answer, reject) => {
      into.push({ client, input, answer, reject })
    })
  return {
    availability,
    generate,
    translate,
    chat,
    cancels,
    homeAnswers,
    refuseHomeAnswers(on) {
      refused.on = on
    },
    loseCancels(on) {
      lost.on = on
    },
    runs: () => generate.length + translate.length + chat.length,
    calls: {
      chat: (client, body, signal) => {
        const made = fakeHubChat(client, body, signal)
        chat.push(made.chat)
        return made.reply
      },
      availability: (client) => record(availability, client, {}),
      generate: (client, input) => record(generate, client, input),
      translate: (client, input) => record(translate, client, input),
      answerHome: async (_client, destinations, answer) => {
        if (refused.on) throw new Error('refused')
        homeAnswers.push({ destinations, answer })
      },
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
  /** How many times the engine asked for the sign-in to be renewed. */
  renewals(): number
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
  /** None unless given, as in the shell today. */
  readonly photos?: AiChatPhotoSource
}

export function hubRig(options: HubRigOptions = {}): HubRig {
  const hub = fakeHubCalls()
  const link = createAiHubLinkStore()
  const time = fakeAiTimers()
  const log = fakeAiLog()
  let now = 1_000
  let told = 0
  let renewals = 0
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
    photos: options.photos ?? null,
    renewSession: () => {
      renewals += 1
    },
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
    renewals: () => renewals,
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
