/** The hub's chat as it travels: the offer, the request body, the lines of the answer (planning#1563). */
import { describe, expect, it } from 'vitest'

import {
  HUB_CHAT_LINE_BYTES,
  hubChatBody,
  hubChatFailureOfStatus,
  hubLineReader,
  parseHubChatFailure,
  parseHubChatLine,
  type HubChatAsk,
} from '../kit-ai-hub-chat-wire.js'
import { parseHubChat } from '../kit-ai-hub-offer.js'
import { parseHubAvailability } from '../kit-ai-hub-wire.js'
import { HOME_ACCEPTED, LIMITS, PHOTO_DESTINATION, TEXT_DESTINATION } from './kit-ai-fakes.js'
import { HUB_CHAT_OFFER, HUB_LIMITS, hubAvailable } from './kit-ai-hub-fakes.js'

const bytes = (text: string): Uint8Array => new TextEncoder().encode(text)
const offer = (over: Readonly<Record<string, unknown>> = {}) => parseHubChat({ ...HUB_CHAT_OFFER, ...over }, HUB_LIMITS)

describe('what the hub offers for a chat', () => {
  it('is read with its own limits and who may answer', () => {
    expect(offer()).toEqual({
      limits: { contextTokens: HUB_LIMITS.contextTokens, maxInputChars: 1000, maxOutputChars: 500, maxBatch: 1 },
      maxTurns: 40,
      text: [TEXT_DESTINATION],
      images: { destination: { ...PHOTO_DESTINATION, reach: 'hub-cloud', provider: 'Online' }, ability: { maxPerRun: 4, maxBytes: 2048 }, maxTotalBytes: 4096 },
      models: [],
      takesExt: false,
    })
  })

  it('has the kind of provider only as a short word of one line, and is an offer without it', () => {
    const provider = (value: unknown) => offer({ text: [{ ...TEXT_DESTINATION, provider: value }] })?.text[0]?.provider
    expect(provider('  Online  ')).toBe('Online')
    expect(provider('x'.repeat(40))).toBe('x'.repeat(40))
    for (const value of [undefined, null, 7, '', '   ', 'x'.repeat(41), 'one\ntwo']) expect(provider(value)).toBeNull()
  })

  it('is in the status, and nothing there for a hub without chat', () => {
    expect(parseHubAvailability(hubAvailable('hub-local', HUB_CHAT_OFFER))).toMatchObject({ state: 'ready', chat: { maxTurns: 40 } })
    expect(parseHubAvailability(hubAvailable())).toMatchObject({ state: 'ready', chat: null })
    // An offer this build cannot use costs the chat, not the rest of the hub.
    expect(parseHubAvailability(hubAvailable('hub-local', { maxTurns: 40 }))).toMatchObject({ state: 'ready', chat: null })
  })

  it.each([
    ['cloud-not-allowed', { images: null, imagesUnavailable: 'cloud-not-allowed' }],
    ['no-vision-model', { images: null, imagesUnavailable: 'no-vision-model' }],
    ['another kind of picture only', { images: { ...HUB_CHAT_OFFER.images, mimeTypes: ['image/png'] } }],
    ['no destination', { images: { ...HUB_CHAT_OFFER.images, destinationId: '' } }],
    ['no total', { images: { ...HUB_CHAT_OFFER.images, maxTotalBytes: undefined } }],
  ])('takes no photos, and still the text: %s', (_name, over) => {
    expect(offer(over)).toMatchObject({ images: null, text: [{ destinationId: 'model-t' }] })
  })

  it.each([
    ['no destination for the text', { text: [{ ...TEXT_DESTINATION, destinationId: '' }] }],
    ['a reach of the device', { text: [{ ...TEXT_DESTINATION, reach: 'device' }] }],
    ['no turns', { maxTurns: 0 }],
    ['no input', { maxTotalChars: null }],
    ['no output', { maxOutputChars: '500' }],
  ])('is no offer with %s', (_name, over) => {
    expect(offer(over)).toBeNull()
  })
})

const PAIR = { destinationId: 'model-p', usesYourData: true }
const ASK: HubChatAsk = {
  requestId: 'run-1',
  instructions: 'Kurz',
  turns: [
    { role: 'person', text: 'Was ist das', images: ['a', 'b'] },
    { role: 'assistant', text: 'Ein Haus', images: [] },
    { role: 'person', text: 'Und das', images: ['c'] },
  ],
  languages: ['de'],
  maxOutputChars: 40,
  agreed: { reach: 'hub-cloud', marks: [PAIR] },
  textMarks: [],
  photos: [
    { turn: 0, bytes: new Uint8Array([0xff, 0xd8, 0x0d, 0x0a, 0x00]) },
    { turn: 0, bytes: new Uint8Array([1]) },
    { turn: 2, bytes: new Uint8Array([0x2d, 0x2d]) },
  ],
  model: null,
  conversation: null,
  ext: null,
}

/** The reading half of a form: the app's own `FormData` type only writes. */
interface ReadForm {
  get(name: string): unknown
  keys(): Iterable<string>
}
const isReadForm = (form: object): form is ReadForm => 'get' in form && 'keys' in form

/** Reads a body back with the runtime's own multipart parser, which this build did not write. */
async function readBack(ask: HubChatAsk): Promise<ReadForm> {
  const { contentType, bytes: body } = hubChatBody(ask)
  const form: object = await new Response(body, { headers: { 'Content-Type': contentType } }).formData()
  if (!isReadForm(form)) throw new Error('not a form that can be read')
  return form
}
async function requestPart(ask: HubChatAsk): Promise<unknown> {
  const part = (await readBack(ask)).get('request')
  const value: unknown = JSON.parse(typeof part === 'string' ? part : '')
  return value
}

describe('the request', () => {
  it('has the part `request`, where each turn names its own photos', async () => {
    expect(await requestPart(ASK)).toEqual({
      requestId: 'run-1',
      instructions: 'Kurz',
      turns: [
        { role: 'person', text: 'Was ist das', images: ['photo-1', 'photo-2'] },
        { role: 'assistant', text: 'Ein Haus' },
        { role: 'person', text: 'Und das', images: ['photo-3'] },
      ],
      languages: ['de'],
      maxOutputChars: 40,
      acceptedReach: 'hub-cloud',
      accepted: [PAIR],
      acceptedImages: [PAIR],
    })
  })

  it('with photos, names who was agreed to for the texts and whoever the photos go to, each once and with the mark of now', async () => {
    const mark = (destinationId: string, usesYourData = false) => ({ destinationId, usesYourData })
    const both = async (textMarks: HubChatAsk['textMarks'], agreed = ASK.agreed) => requestPart({ ...ASK, textMarks, agreed })
    expect(await both([mark('a'), mark('b', true)])).toMatchObject({ acceptedReach: 'hub-cloud', accepted: [mark('a'), mark('b', true), PAIR], acceptedImages: [PAIR] })
    expect(await both([mark(PAIR.destinationId), mark('b')])).toMatchObject({ accepted: [mark('b'), PAIR] })
    // The hub takes twenty: the one the photos go to is always among them.
    const many = Object(await both(Array.from({ length: 20 }, (_, index) => mark(`d-${index}`)))).accepted
    expect(many).toHaveLength(20)
    expect(many).toContainEqual(PAIR)
    // Photos for a model at home: the texts keep what was agreed to for them, the photos name nobody online.
    expect(await both([mark('a')], HOME_ACCEPTED)).toMatchObject({ acceptedReach: 'hub-cloud', accepted: [mark('a')], acceptedImages: [] })
    expect(await both([], HOME_ACCEPTED)).toMatchObject({ acceptedReach: 'hub-local', accepted: [], acceptedImages: [] })
  })

  it('has one JPEG part per photo, byte for byte', async () => {
    const form = await readBack(ASK)
    expect([...form.keys()]).toEqual(['request', 'photo-1', 'photo-2', 'photo-3'])
    for (const [index, photo] of ASK.photos.entries()) {
      const part = form.get(`photo-${index + 1}`)
      if (!(part instanceof Blob)) throw new Error('not a file')
      expect(part.type).toBe('image/jpeg')
      expect(new Uint8Array(await part.arrayBuffer())).toEqual(photo.bytes)
    }
  })

  it('names nothing the hub’s strict reading would refuse: no empty instructions, no kit id, no pair for a run at home', async () => {
    const local = await requestPart({ ...ASK, instructions: null, photos: [], maxOutputChars: 0, agreed: HOME_ACCEPTED })
    expect(Object.keys(local ?? {})).toEqual(['requestId', 'turns', 'languages', 'acceptedReach', 'accepted', 'acceptedImages'])
    expect(local).toMatchObject({ acceptedReach: 'hub-local', accepted: [], acceptedImages: [], turns: [{ role: 'person', text: 'Was ist das' }, { role: 'assistant', text: 'Ein Haus' }, { role: 'person', text: 'Und das' }] })
  })
})

describe('the bytes of the answer cut into lines', () => {
  it('gives the same lines wherever the pieces are cut, inside a character too', () => {
    const lines = ['{"a":"Grüße 🏠"}', '{"b":"è"}']
    const all = bytes(`${lines.join('\n')}\n`)
    for (let at = 0; at <= all.byteLength; at++) {
      const reader = hubLineReader()
      expect([...(reader.push(all.slice(0, at)) ?? []), ...(reader.push(all.slice(at)) ?? [])]).toEqual(lines)
      expect(reader.rest()).toBeNull()
    }
    const reader = hubLineReader()
    expect([...all].flatMap((byte) => reader.push(new Uint8Array([byte])) ?? [])).toEqual(lines)
  })

  it('keeps a piece it was handed also when the transport uses the same memory again', () => {
    const reader = hubLineReader()
    const piece = bytes('abc')
    reader.push(piece)
    piece.fill(0x78)
    expect(reader.push(bytes('\n'))).toEqual(['abc'])
  })

  it('has what came after the last line end, and refuses a line longer than any of the hub’s', () => {
    const reader = hubLineReader()
    expect(reader.push(bytes('one\ntwo'))).toEqual(['one'])
    expect(reader.rest()).toBe('two')
    const endless = hubLineReader()
    expect(endless.push(new Uint8Array(HUB_CHAT_LINE_BYTES))).toEqual([])
    expect(endless.push(new Uint8Array(1))).toBeNull()
  })

  it('refuses a line that is too long also when its end is already there, in one piece or in two', () => {
    const lineOf = (length: number): Uint8Array => {
      const line = new Uint8Array(length + 1).fill(0x61)
      line[length] = 0x0a
      return line
    }
    expect(hubLineReader().push(lineOf(HUB_CHAT_LINE_BYTES))?.map((line) => line.length)).toEqual([HUB_CHAT_LINE_BYTES])
    expect(hubLineReader().push(lineOf(HUB_CHAT_LINE_BYTES + 1))).toBeNull()
    const inTwo = hubLineReader()
    expect(inTwo.push(new Uint8Array(HUB_CHAT_LINE_BYTES).fill(0x61))).toEqual([])
    expect(inTwo.push(lineOf(1))).toBeNull()
  })
})

describe('one line', () => {
  const line = (value: unknown) => parseHubChatLine(JSON.stringify(value), LIMITS)

  it('is text, or the end with where the text went', () => {
    expect(line({ type: 'text', delta: 'Gu' })).toEqual({ kind: 'text', delta: 'Gu' })
    expect(line({ type: 'done', truncated: true, reach: 'hub-cloud', usage: { input: 3 } })).toEqual({ kind: 'done', truncated: true, reach: 'hub-cloud', model: null, homeLeftOut: null })
  })

  it('says the model is at work for a phase', () => {
    for (const phase of ['thinking', 'writing', 'a phase of a later hub']) expect(line({ type: 'phase', phase })).toEqual({ kind: 'phase' })
  })

  it('hands on a kind of a later hub as it is: it is no failure and no text', () => {
    expect(line({ type: 'tool-call', name: 'x' })).toEqual({ kind: 'other', line: { type: 'tool-call', name: 'x' } })
  })

  it('only says the hub is there for a ping, an empty line and a line that names no kind', () => {
    for (const value of [{ type: 'ping' }, {}, { type: 4 }, { type: '' }, []]) expect(line(value)).toEqual({ kind: 'alive' })
    expect(parseHubChatLine('', LIMITS)).toEqual({ kind: 'alive' })
    expect(parseHubChatLine('\r', LIMITS)).toEqual({ kind: 'alive' })
  })

  it('is a failed run when it is not JSON or is a known kind without its fields', () => {
    const broken = { kind: 'failed', failure: { status: 'error' } }
    for (const text of ['<html>', '7', 'null', '{"type":"text"}', '{"type":"done","truncated":false}', '{"type":"done","truncated":false,"reach":"device"}']) expect(parseHubChatLine(text, LIMITS)).toEqual(broken)
  })
})

describe('a failure in the hub’s words', () => {
  const failure = (value: Readonly<Record<string, unknown>>) => parseHubChatFailure(value, LIMITS)

  it.each([
    ['hub-not-configured', { status: 'unavailable', reason: 'hub-not-configured' }],
    ['hub-not-permitted', { status: 'unavailable', reason: 'hub-not-permitted' }],
    ['language-not-supported', { status: 'unavailable', reason: 'language-not-supported' }],
    ['images-not-supported', { status: 'unavailable', reason: 'images-not-supported' }],
    ['busy', { status: 'busy' }],
    ['cancelled', { status: 'cancelled' }],
    ['a word of a later hub', { status: 'error' }],
    // The shell's own reading of a 401, never a word of the hub.
    ['hub-session-renewing', { status: 'error' }],
  ])('%s', (word, expected) => {
    expect(failure({ failure: word })).toEqual({ kind: 'failed', failure: expected })
  })

  it('keeps when to try again, who refused and the limits', () => {
    expect(failure({ failure: 'limit-reached', retryAfterMs: 5000 }).failure).toEqual({ status: 'limit-reached', retryAfterMs: 5000 })
    expect(failure({ failure: 'refused', by: 'model' }).failure).toEqual({ status: 'refused', by: 'model' })
    expect(failure({ failure: 'too-long', limits: HUB_LIMITS }).failure).toEqual({ status: 'too-long', limits: HUB_LIMITS })
  })

  it('keeps that the free quotas rest, and until when', () => {
    expect(failure({ failure: 'limit-reached', reason: 'quotas-resting', retryAt: 99 }).failure).toEqual({ status: 'limit-reached', retryAfterMs: null, reason: 'quotas-resting', retryAt: 99 })
    expect(failure({ failure: 'limit-reached', reason: 'quotas-resting', retryAt: null }).failure).toEqual({ status: 'limit-reached', retryAfterMs: null, reason: 'quotas-resting', retryAt: null })
  })

  it('consent-needed says for what and names the whole list; any other form is not understood', () => {
    const now = { ...TEXT_DESTINATION, reach: 'hub-cloud', destinationId: 'model-n' } as const
    const said = (over: Readonly<Record<string, unknown>>) => failure({ failure: 'consent-needed', for: 'text', destinations: [{ ...now, isNew: true }], ...over }).failure
    expect(said({})).toEqual({ status: 'consent-needed', for: 'text', reach: 'hub-cloud', destinations: [now] })
    expect(said({ for: 'home' })).toEqual({ status: 'consent-needed', for: 'home', reach: 'hub-cloud', destinations: [{ ...now, isNew: true }] })
    for (const destinations of [undefined, [], [{ destinationId: 'model-n' }]]) expect(said({ for: 'home', destinations })).toEqual({ status: 'error' })
    for (const broken of [{ for: undefined }, { for: 'voice' }, { destinations: undefined }, { destinations: [] }, { destinations: [{ destinationId: 'model-n' }] }]) expect(said(broken)).toEqual({ status: 'error' })
  })

  it('is guessed from the HTTP status only as far as the status says it', () => {
    const word = (status: number): string => {
      const said = hubChatFailureOfStatus(status, LIMITS)
      return said.status === 'unavailable' ? said.reason : said.status
    }
    // 401: the sign-in ran out, which is no word about what this person may do. 403 is.
    expect([401, 403, 404, 413, 429, 502, 503, 504, 400, 500].map(word)).toEqual([
      'hub-session-renewing',
      'hub-not-permitted',
      'not-supported',
      'too-long',
      'limit-reached',
      'hub-unreachable',
      'hub-unreachable',
      'hub-unreachable',
      'error',
      'error',
    ])
  })
})
