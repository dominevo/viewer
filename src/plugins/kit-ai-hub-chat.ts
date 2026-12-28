/**
 * kit-ai-hub-chat — one chat on the hub, from its turns to its outcome (planning#1563). The transport, the photos
 * and the timers are given; nothing is logged, and nothing here remembers a run once it has ended.
 *
 * - WHERE IT GOES. The turns that are really sent decide: with a photo it is the destination for photos, without one
 *   the destination for text. The person's agreement for THAT destination travels with the request, and the hub
 *   refuses, unrun, when it would go elsewhere (`consent-needed`). The offer given here is already that of the model
 *   that serves these turns, and an answer of another model than the picked one is not handed over.
 * - What the hub would refuse by its bounds is answered here with no call. `too-long` lets the chat verb ask again
 *   without the oldest exchange (`kit-ai-chat.ts`). It is also the answer when leaving out the photos has left a text
 *   the person did not agree to send: asking again could never end that, and nothing is sent.
 * - A photo that cannot be read ends the run as `error`: an answer to a conversation without it would mislead.
 * - THE ANSWER ends with a line that says so. One that stops without it is a broken connection: the run is
 *   `unavailable: hub-unreachable`, the text shown so far stays with the app, and nothing is ever sent again.
 * - The hub writes something every ten seconds. After `AI_HUB_CHAT_SILENCE_MS` without a byte the connection counts
 *   as broken. A `ping` is such a byte and no more: how long the MODEL may take is the runner's to bound, before the
 *   first byte and after it. A phase of its work is told on (`onHeard`), like its text, and a `ping` is not.
 * - 401 is a sign-in that ran out, whatever the body says: the hub cannot know what somebody it does not recognise may
 *   do. The run ends as `hub-session-renewing`; who has it renewed is `kit-ai-hub-engine.ts`.
 * - `cancel()` settles the run at once and closes the request; closing it is what stops the model on the hub.
 */
import type { AiChatDestination, AiChatGrant } from './kit-ai-consent.js'
import type { AiEngineChatRequest, AiEngineChatResult, AiEngineOutcome, AiHubChat } from './kit-ai-engine.js'
import {
  hubChatBody,
  hubChatFailureOfStatus,
  hubChatJson,
  hubLineReader,
  HUB_CHAT_LINE_BYTES,
  parseHubChatFailure,
  parseHubChatLine,
  type HubChatBody,
  type HubChatPhoto,
} from './kit-ai-hub-chat-wire.js'
import { AI_HUB_BOUNDS, hubReachCovered, isHubLanguageTag } from './kit-ai-hub-wire.js'
import { quietly } from './kit-ai-log.js'
import { field } from './kit-ai-parse.js'
import { promised, type AiTimerClear, type AiTimers } from './kit-ai-timers.js'
import type { AiFailure } from './kit-ai-types.js'

/** Three of the hub's signs of life missed in a row. */
export const AI_HUB_CHAT_SILENCE_MS = 30_000

/** Where the photos of a chat are read from. */
export interface AiChatPhotoSource {
  /** The JPEG of a kit image id. `null`: there is no such photo any more. */
  bytes(id: string): Promise<Uint8Array | null>
}

/** The hub's answer to a chat, as it arrives. */
export interface HubChatReply {
  /** The HTTP status. */
  readonly status: number
  /** The next piece of the body, `null` at its end. Rejects when the connection broke or the request was closed. */
  read(): Promise<Uint8Array | null>
}

export interface HubChatDeps {
  /** Sends the request, once. Resolves when the answer begins; aborting the signal closes the request. */
  readonly send: (body: HubChatBody, signal: AbortSignal) => Promise<HubChatReply>
  /** `null`: this shell has no photos to send. */
  readonly photos: AiChatPhotoSource | null
  readonly timers: AiTimers
}

export interface HubChatEnd {
  readonly outcome: AiEngineOutcome<AiEngineChatResult>
  /** Where the hub says this chat would go now, when that is not what the person agreed to. */
  readonly moved: AiChatDestination | null
}

export interface HubChatRun {
  readonly result: Promise<HubChatEnd>
  cancel(): void
}

/** One chat for one model. */
export interface HubChatRequest extends Omit<AiEngineChatRequest, 'models'> {
  /** The hub's model that was picked for what these turns carry. `null`: the hub's own. */
  readonly model: string | null
}

const ERROR: AiFailure = { status: 'error' }
const BROKEN_CONNECTION: AiFailure = { status: 'unavailable', reason: 'hub-unreachable' }
const noop = (): void => undefined

/** The agreement this request travels under, or what it is answered without being sent. */
function agreementFor(request: HubChatRequest, offer: AiHubChat): AiChatGrant | AiFailure {
  const { instructions, turns, languages, agreed } = request
  if (!languages.every(isHubLanguageTag)) return { status: 'unavailable', reason: 'language-not-supported' }
  if (agreed === null) return ERROR
  const tooLong: AiFailure = { status: 'too-long', limits: offer.limits }
  const instructionChars = instructions?.length ?? 0
  if (instructionChars > AI_HUB_BOUNDS.instructionsChars || turns.length > offer.maxTurns) return tooLong
  // It was fitted to the model for photos; without its photos another one may answer, with limits of its own.
  if (instructionChars + turns.reduce((sum, turn) => sum + turn.text.length, 0) > offer.limits.maxInputChars) return tooLong
  const photos = turns.reduce((sum, turn) => sum + turn.images.length, 0)
  if (photos === 0) return agreed.text ?? tooLong
  if (offer.images === null) return { status: 'unavailable', reason: 'images-not-supported' }
  return photos > offer.images.ability.maxPerRun ? tooLong : (agreed.images ?? tooLong)
}

async function readPhotos(request: HubChatRequest, offer: AiHubChat, source: AiChatPhotoSource | null): Promise<readonly HubChatPhoto[] | AiFailure> {
  const wanted = request.turns.flatMap((turn, place) => turn.images.map((id) => ({ turn: place, id })))
  if (wanted.length === 0) return []
  if (source === null || offer.images === null) return ERROR
  const read = await Promise.all(wanted.map(async ({ turn, id }) => ({ turn, bytes: await source.bytes(id) })))
  const photos = read.flatMap(({ turn, bytes }) => (bytes === null || bytes.byteLength === 0 ? [] : [{ turn, bytes }]))
  if (photos.length !== wanted.length) return ERROR
  const { ability, maxTotalBytes } = offer.images
  const total = photos.reduce((sum, { bytes }) => sum + bytes.byteLength, 0)
  const fits = total <= maxTotalBytes && photos.every(({ bytes }) => bytes.byteLength <= ability.maxBytes)
  return fits ? photos : { status: 'too-long', limits: offer.limits }
}

const isFailure = (value: object): value is AiFailure => 'status' in value

export function runHubChat(deps: HubChatDeps, requestId: string, request: HubChatRequest, offer: AiHubChat): HubChatRun {
  const closing = new AbortController()
  let open = true
  let clearSilence: AiTimerClear = noop
  let resolve: (end: HubChatEnd) => void = noop
  const result = new Promise<HubChatEnd>((done) => {
    resolve = done
  })
  const end = (outcome: AiEngineOutcome<AiEngineChatResult>, moved: AiChatDestination | null = null): void => {
    if (!open) return
    open = false
    clearSilence()
    resolve({ outcome, moved })
    // However it ended, nothing more is read: the request is closed and the hub has nobody left to work for.
    quietly(() => closing.abort())
  }
  const isOpen = (): boolean => open
  const heard = (): void => {
    clearSilence()
    clearSilence = deps.timers.set(() => end(BROKEN_CONNECTION), AI_HUB_CHAT_SILENCE_MS)
  }

  /** The body of a refused request, as long as it is one the hub could have written. */
  const refusal = async (reply: HubChatReply): Promise<string> => {
    const lines = hubLineReader()
    let text = ''
    for (let piece = await reply.read(); piece !== null; piece = await reply.read()) {
      heard()
      const whole = lines.push(piece)
      if (whole === null || text.length > HUB_CHAT_LINE_BYTES) return ''
      text += whole.join('\n')
    }
    return text + (lines.rest() ?? '')
  }

  const fail = (value: unknown, agreed: AiChatGrant): void => {
    const { failure, destination } = parseHubChatFailure(value, offer.limits)
    end(failure, destination === null ? null : { ...destination, images: agreed.images })
  }

  /** A hub that did not say it reads one is not sent it: it would refuse the whole request. */
  const ext = offer.takesExt ? request.ext : null
  let soFar = ''
  /** `false`: this line was the last one that counts. */
  const take = (line: string, agreed: AiChatGrant): void => {
    const said = parseHubChatLine(line, offer.limits)
    switch (said.kind) {
      case 'alive':
        return
      case 'phase':
        return quietly(request.onHeard)
      case 'text':
        if (said.delta === '') return
        soFar += said.delta
        quietly(() => request.onText(soFar))
        return
      case 'other':
        return quietly(() => request.onLine?.(said.line))
      case 'done':
        // A text that went further than the person accepted is not handed over as if nothing had happened.
        // Neither is an answer of another model than the picked one.
        return end(hubReachCovered(agreed.reach, said.reach) && (request.model === null || said.model === null || said.model.id === request.model) ? { status: 'done', value: { text: soFar, truncated: said.truncated, reach: said.reach, ...(ext === null ? {} : { extSent: true }), ...(said.model === null ? {} : { model: said.model }) } } : ERROR)
      case 'failed':
        return end(said.failure, said.destination === null ? null : { ...said.destination, images: agreed.images })
    }
  }

  const follow = async (reply: HubChatReply, agreed: AiChatGrant): Promise<void> => {
    const lines = hubLineReader()
    for (let piece = await reply.read(); open && piece !== null; piece = await reply.read()) {
      heard()
      const whole = lines.push(piece)
      if (whole === null) return end(ERROR)
      for (const line of whole) if (isOpen()) take(line, agreed)
      if (!isOpen()) return
    }
    // The last line may have no line end. Half a line is what a broken connection leaves, not a word of the hub.
    const rest = lines.rest()
    if (rest !== null && isOpen() && hubChatJson(rest) !== undefined) take(rest, agreed)
    end(BROKEN_CONNECTION)
  }

  const go = async (): Promise<void> => {
    const agreed = agreementFor(request, offer)
    if (isFailure(agreed)) return end(agreed)
    const photos = await readPhotos(request, offer, deps.photos).catch(() => ERROR)
    if (isFailure(photos)) return end(photos)
    // Stopped while the photos were read: nothing is sent.
    if (!isOpen()) return
    const { instructions, turns, languages } = request
    const maxOutputChars = Number.isFinite(request.maxOutputChars) ? Math.floor(Math.min(request.maxOutputChars, offer.limits.maxOutputChars)) : 0
    const body = hubChatBody({ requestId, instructions, turns, languages, maxOutputChars, agreed, photos, model: request.model, ext })
    // From here every rejection is the transport's: the hub's own answers are all values.
    try {
      const reply = await promised(() => deps.send(body, closing.signal))
      if (!isOpen()) return
      heard()
      if (reply.status === 200) return await follow(reply, agreed)
      if (reply.status === 401) return end(hubChatFailureOfStatus(reply.status, offer.limits))
      const said = hubChatJson(await refusal(reply).catch(() => ''))
      if (field(said, 'failure') === undefined) end(hubChatFailureOfStatus(reply.status, offer.limits))
      else fail(said, agreed)
    } catch {
      end(BROKEN_CONNECTION)
    }
  }
  go().catch(() => end(ERROR))

  return { result, cancel: () => end({ status: 'cancelled' }) }
}
