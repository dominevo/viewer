/**
 * kit-ai-hub-chat-wire — the hub's chat as it travels (planning#1563): the body of the request and the
 * lines of the answer. What the hub offers is `kit-ai-hub-offer.ts`. Pure: nothing is called, nothing is logged.
 *
 * - THE REQUEST is `multipart/form-data` built here from bytes in memory: the runtime's own form data takes files
 *   by address, and the photos of a chat are not files the hub could be pointed at.
 * - THE ANSWER is one JSON object per line. It is cut at the line end BYTE, which is never part of another
 *   character in UTF-8, and only a whole line is decoded: a chunk may end in the middle of a line or a character.
 * - A line of a kind this build does not know is no part of the text: that is how the hub adds kinds. It is handed on
 *   for the app that may know it (planning#1665). A line that is not JSON
 *   is not one of the hub's, and the run is an `error`.
 */
import type { AiChatAccepted } from './kit-ai-consent-items.js'
import type { AiDestinationMark, AiEngineChatConsent, AiEngineChatTurn, AiEngineHomeConsent, AiHubModelName, AiHubReach } from './kit-ai-engine.js'
import { HUB_CHAT_PHOTO_TYPE, hubReachOf, isAiHubReach, parseCandidates, parseHomeCandidates, parseHubModelName } from './kit-ai-hub-offer.js'
import { hubFailure, isHubRunReason } from './kit-ai-hub-wire.js'
import { parseAiJsonObject } from './kit-ai-json.js'
import { field, parseHomeLeftOut } from './kit-ai-parse.js'
import type { AiChatLine, AiFailure, AiHomeLeftOut, AiJsonObject, AiLimits } from './kit-ai-types.js'

/** A line longer than this is not one of the hub's. */
export const HUB_CHAT_LINE_BYTES = 1024 * 1024

const LINE_END = 0x0a

/** One photo of a turn, read. */
export interface HubChatPhoto {
  /** The turn it belongs to, by its place in the conversation. */
  readonly turn: number
  readonly bytes: Uint8Array
}

export interface HubChatAsk {
  readonly requestId: string
  readonly instructions: string | null
  readonly turns: readonly AiEngineChatTurn[]
  readonly languages: readonly string[]
  readonly maxOutputChars: number
  /** Where the person agreed this chat may go: for its photos when it has any, for its texts when it has none. */
  readonly agreed: AiChatAccepted
  /** The online ones the person agreed to for the texts of this chat, whoever its photos go to. */
  readonly textMarks: readonly AiDestinationMark[]
  readonly photos: readonly HubChatPhoto[]
  /** A model the hub listed. `null`: the hub's own default, and no word of it in the request. */
  readonly model: string | null
  /** The app's own name for the conversation. `null`: it gave none, and the request says nothing of it. */
  readonly conversation: string | null
  /** `null`: nothing to send, or a hub that did not say it reads it. */
  readonly ext: AiJsonObject | null
}

export interface HubChatBody {
  readonly contentType: string
  readonly bytes: Uint8Array<ArrayBuffer>
}

function joined(parts: readonly Uint8Array[]): Uint8Array<ArrayBuffer> {
  const all = new Uint8Array(parts.reduce((sum, part) => sum + part.byteLength, 0))
  let at = 0
  for (const part of parts) {
    all.set(part, at)
    at += part.byteLength
  }
  return all
}

const photoName = (index: number): string => `photo-${index + 1}`

/** The most the hub takes in one list. */
const MARKS = 20

/**
 * Who may be given the texts of this request. Those of one with photos go to whoever its photos go to as well: the sheet
 * of the photos says so. That is so for this request alone, and is never kept as a yes to the texts.
 */
function acceptedOf({ agreed, photos, textMarks }: HubChatAsk): readonly AiDestinationMark[] {
  if (photos.length === 0) return agreed.marks
  const others = textMarks.filter((one) => !agreed.marks.some((mark) => mark.destinationId === one.destinationId))
  return [...others.slice(0, MARKS - agreed.marks.length), ...agreed.marks]
}

/** The request as the hub reads it: strict, so nothing is in it that the contract does not name. */
function requestOf(ask: HubChatAsk): Readonly<Record<string, unknown>> {
  const turns = ask.turns.map((turn, place) => {
    const names = ask.photos.flatMap((photo, index) => (photo.turn === place ? [photoName(index)] : []))
    return { role: turn.role, text: turn.text, ...(names.length === 0 ? {} : { images: names }) }
  })
  const accepted = acceptedOf(ask)
  return {
    requestId: ask.requestId,
    ...(ask.instructions === null ? {} : { instructions: ask.instructions }),
    turns,
    languages: [...ask.languages],
    ...(ask.maxOutputChars >= 1 ? { maxOutputChars: ask.maxOutputChars } : {}),
    acceptedReach: accepted.length === 0 ? 'hub-local' : 'hub-cloud',
    accepted,
    acceptedImages: ask.photos.length === 0 ? [] : ask.agreed.marks,
    // Only to a hub that offers a chat as a list, or that offered them: any other refuses a request with a field it does not know.
    ...(ask.model === null ? {} : { model: ask.model }),
    ...(ask.conversation === null ? {} : { conversation: ask.conversation }),
    ...(ask.ext === null ? {} : { ext: ask.ext }),
  }
}

/** The body: the part `request`, then one part per photo, named by the turn that uses it. */
export function hubChatBody(ask: HubChatAsk): HubChatBody {
  const encoder = new TextEncoder()
  // The id is a fresh UUID: it is in no photo, and in the request part only as a JSON value, never after a dash line.
  const boundary = `dominevo-chat-${ask.requestId}`
  const head = (name: string, extra: string, type: string): Uint8Array =>
    encoder.encode(`--${boundary}\r\nContent-Disposition: form-data; name="${name}"${extra}\r\nContent-Type: ${type}\r\n\r\n`)
  const end = encoder.encode('\r\n')
  const photos = ask.photos.flatMap((photo, index) => {
    const name = photoName(index)
    return [head(name, `; filename="${name}.jpg"`, HUB_CHAT_PHOTO_TYPE), photo.bytes, end]
  })
  return {
    contentType: `multipart/form-data; boundary=${boundary}`,
    bytes: joined([head('request', '', 'application/json'), encoder.encode(JSON.stringify(requestOf(ask))), end, ...photos, encoder.encode(`--${boundary}--\r\n`)]),
  }
}

/** Cuts the bytes of an answer into whole lines, whatever the pieces they arrive in. */
export interface HubLineReader {
  /** The lines that ended in this piece. `null`: a line is longer than any of the hub's. */
  push(piece: Uint8Array): readonly string[] | null
  /** What came after the last line end: an answer may end without one. `null`: nothing. */
  rest(): string | null
}

export function hubLineReader(): HubLineReader {
  const decoder = new TextDecoder()
  let held: readonly Uint8Array[] = []
  let heldBytes = 0
  const takeHeld = (last: Uint8Array): string => {
    const line = decoder.decode(joined([...held, last]))
    held = []
    heldBytes = 0
    return line
  }
  return {
    push(piece) {
      const lines: string[] = []
      let from = 0
      for (let at = piece.indexOf(LINE_END); at !== -1; at = piece.indexOf(LINE_END, from)) {
        // Before it is put together: a line whose end is already here is no shorter for it.
        if (heldBytes + (at - from) > HUB_CHAT_LINE_BYTES) return null
        lines.push(takeHeld(piece.subarray(from, at)))
        from = at + 1
      }
      const left = piece.slice(from)
      if (left.byteLength > 0) held = [...held, left]
      heldBytes += left.byteLength
      return heldBytes > HUB_CHAT_LINE_BYTES ? null : lines
    },
    rest() {
      return held.length === 0 ? null : takeHeld(new Uint8Array(0))
    },
  }
}

export interface HubChatText {
  readonly kind: 'text'
  readonly delta: string
}
export interface HubChatDone {
  readonly kind: 'done'
  readonly truncated: boolean
  readonly reach: AiHubReach
  /** The model that answered. `null`: the hub did not say. */
  readonly model: AiHubModelName | null
  /** `null`: nothing of the house was left out. */
  readonly homeLeftOut: AiHomeLeftOut | null
}
export interface HubChatFailed {
  readonly kind: 'failed'
  /** A consent that is missing names everybody it is about, so that the shell can ask. */
  readonly failure: AiFailure | AiEngineChatConsent | AiEngineHomeConsent
}
/** The model is at work on this answer: it counts as a piece of it, with no text. Which phase it is, is not used. */
export interface HubChatPhase {
  readonly kind: 'phase'
}
/** A kind this build does not know. */
export interface HubChatOther {
  readonly kind: 'other'
  readonly line: AiChatLine
}
/** Says only that the hub is there: a `ping`, an empty line, a line that names no kind. */
export interface HubChatAlive {
  readonly kind: 'alive'
}
export type HubChatLine = HubChatText | HubChatDone | HubChatFailed | HubChatPhase | HubChatOther | HubChatAlive

const PHASE: HubChatPhase = { kind: 'phase' }
const ALIVE: HubChatAlive = { kind: 'alive' }
const BROKEN: HubChatFailed = { kind: 'failed', failure: { status: 'error' } }

/** The hub stopped before somebody who was not agreed to. Only the form with the whole list is understood. */
function parseChatConsent(value: unknown): HubChatFailed['failure'] {
  const what = field(value, 'for')
  const listed = field(value, 'destinations')
  if (what === 'home') {
    const destinations = parseHomeCandidates(listed)
    return destinations.length === 0 ? BROKEN.failure : { status: 'consent-needed', for: what, reach: hubReachOf(destinations), destinations }
  }
  const destinations = parseCandidates(listed)
  if (destinations.length === 0) return BROKEN.failure
  return what === 'text' || what === 'images' ? { status: 'consent-needed', for: what, reach: hubReachOf(destinations), destinations } : BROKEN.failure
}

/** The failure of an `error` line, or of the body of a refused request. */
export function parseHubChatFailure(value: unknown, limits: AiLimits): HubChatFailed {
  const word = field(value, 'failure')
  if (word === 'images-not-supported' || isHubRunReason(word)) return { kind: 'failed', failure: { status: 'unavailable', reason: word } }
  if (word === 'consent-needed') return { kind: 'failed', failure: parseChatConsent(value) }
  const said = { status: word, by: field(value, 'by'), reason: field(value, 'reason'), limits: field(value, 'limits'), retryAfterMs: field(value, 'retryAfterMs'), retryAt: field(value, 'retryAt'), limit: field(value, 'limit') }
  return { kind: 'failed', failure: hubFailure(said, limits) }
}

function parsed(text: string): unknown {
  try {
    const value: unknown = JSON.parse(text)
    return value
  } catch {
    return undefined
  }
}

/** The JSON of a refused request's body; `undefined` when it is not JSON. */
export const hubChatJson = parsed

function otherLine(value: unknown): HubChatOther | HubChatAlive {
  const type = field(value, 'type')
  const line = parseAiJsonObject(value)
  return typeof type === 'string' && type !== '' && line !== null ? { kind: 'other', line: { ...line, type } } : ALIVE
}

export function parseHubChatLine(line: string, limits: AiLimits): HubChatLine {
  if (line.trim() === '') return ALIVE
  const value = parsed(line)
  if (typeof value !== 'object' || value === null) return BROKEN
  switch (field(value, 'type')) {
    case 'text': {
      const delta = field(value, 'delta')
      return typeof delta === 'string' ? { kind: 'text', delta } : BROKEN
    }
    case 'done': {
      const truncated = field(value, 'truncated')
      const reach = field(value, 'reach')
      return typeof truncated === 'boolean' && isAiHubReach(reach) ? { kind: 'done', truncated, reach, model: parseHubModelName(field(value, 'model')), homeLeftOut: parseHomeLeftOut(field(value, 'homeLeftOut')) } : BROKEN
    }
    case 'error':
      return parseHubChatFailure(value, limits)
    case 'phase':
      return PHASE
    case 'ping':
      return ALIVE
    default:
      return otherLine(value)
  }
}

/** What a refused request is when its body does not say it in the hub's words. */
export function hubChatFailureOfStatus(status: number, limits: AiLimits): AiFailure {
  switch (status) {
    // The sign-in ran out, as it does after a sleep. It says nothing about what this person may do.
    case 401:
      return { status: 'unavailable', reason: 'hub-session-renewing' }
    case 403:
      return { status: 'unavailable', reason: 'hub-not-permitted' }
    // No such route: the hub changed under the reading that offered it.
    case 404:
      return { status: 'unavailable', reason: 'not-supported' }
    case 413:
      return { status: 'too-long', limits }
    case 429:
      return { status: 'limit-reached', retryAfterMs: null }
    // A proxy in front of the hub that did not reach it.
    case 502:
    case 503:
    case 504:
      return { status: 'unavailable', reason: 'hub-unreachable' }
    default:
      return { status: 'error' }
  }
}
