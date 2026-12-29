/** One chat on the hub, from its turns to its outcome (planning#1563): what is sent, what is not, and how it ends. */
import { describe, expect, it } from 'vitest'

import type { AiEngineChatOutcome, AiEngineChatRequest, AiEngineChatTurn, AiHubChat } from '../kit-ai-engine.js'
import { AI_HUB_CHAT_SILENCE_MS, runHubChat, type AiChatPhotoSource, type HubChatReply } from '../kit-ai-hub-chat.js'
import { HUB_CHAT_LINE_BYTES } from '../kit-ai-hub-chat-wire.js'
import { AI_HUB_BOUNDS } from '../kit-ai-hub-wire.js'
import { fakeAiTimers } from './kit-ai-fake-timers.js'
import { HOME_ACCEPTED, LIMITS, PHOTO_DESTINATION, TEXT_DESTINATION, flush, hubChat } from './kit-ai-fakes.js'
import { CLIENT, fakeHubCalls, type FakeHubChat } from './kit-ai-hub-fakes.js'

const person = (text: string, images: readonly string[] = []): AiEngineChatTurn => ({ role: 'person', text, images })
const DONE_LINE = { type: 'done', truncated: false, reach: 'hub-local' }
const BROKEN_CONNECTION = { status: 'unavailable', reason: 'hub-unreachable' }
const TOO_LONG = { status: 'too-long', limits: LIMITS }

/** Photos by id; an id that is not here is a photo that is gone. */
const album = (photos: Readonly<Record<string, Uint8Array>>): AiChatPhotoSource => ({ bytes: async (id) => photos[id] ?? null })
const JPEG = new Uint8Array([0xff, 0xd8, 0xff])
const ALBUM = album({ a: JPEG, b: JPEG, c: JPEG, big: new Uint8Array(1001), wide: new Uint8Array(900), empty: new Uint8Array(0) })

interface Options {
  readonly request?: Partial<AiEngineChatRequest>
  readonly offer?: AiHubChat
  readonly photos?: AiChatPhotoSource | null
}

async function started({ request = {}, offer = hubChat(), photos = ALBUM }: Options = {}) {
  const hub = fakeHubCalls()
  const time = fakeAiTimers()
  const seen: string[] = []
  /** One entry per `onHeard`: how many texts had been shown by then. */
  const phases: number[] = []
  const run = runHubChat(
    { send: (body, signal) => hub.calls.chat(CLIENT, body, signal), photos, timers: time.timers },
    'run-1',
    {
      instructions: null,
      turns: [person('Hallo')],
      languages: ['de'],
      maxOutputChars: 40,
      reach: 'hub-local',
      agreed: { text: HOME_ACCEPTED, images: HOME_ACCEPTED, textMarks: [] },
      model: null,
      conversation: null,
      ext: null,
      onLine: null,
      onText: (text) => void seen.push(text),
      onHeard: () => void phases.push(seen.length),
      ...request,
    },
    { ...offer, model: request.model ?? null },
  )
  await flush()
  const sent = (): FakeHubChat => {
    const [only] = hub.chat
    if (only === undefined) throw new Error('nothing was sent')
    return only
  }
  return { hub, time, seen, phases, run, sent }
}

/** How a run ends that must not have been sent. */
async function unsent(options: Options): Promise<AiEngineChatOutcome> {
  const { run, hub } = await started(options)
  const outcome = await run.result
  expect(hub.chat).toHaveLength(0)
  return outcome
}

describe('the answer', () => {
  it('is the pieces put together, shown as they come, whatever else is between them', async () => {
    const { run, sent, seen } = await started()
    sent().begin()
    sent().write({ type: 'phase', phase: 'thinking' })
    sent().write({ type: 'text', delta: 'Gu' })
    await flush()
    // Shown before the end is known.
    expect(seen).toEqual(['Gu'])
    sent().write({ type: 'ping' })
    sent().write({ type: 'citation', of: 'a later hub' })
    sent().write({ type: 'text', delta: 't' })
    sent().write({ ...DONE_LINE, truncated: true })
    expect(await run.result).toEqual({ status: 'done', value: { text: 'Gut', truncated: true, reach: 'hub-local' } })
    expect(seen).toEqual(['Gu', 'Gut'])
  })

  it('tells of each phase of the model’s work, and never of a mere sign of life', async () => {
    const { run, sent, phases } = await started()
    sent().begin()
    sent().write({ type: 'phase', phase: 'thinking' })
    for (const nothing of [{ type: 'ping' }, '\n', { type: 'citation' }, { type: 'text', delta: '' }]) sent().write(nothing)
    sent().write({ type: 'text', delta: 'Gut' })
    sent().write({ type: 'phase', phase: 'writing' })
    await flush()
    expect(phases).toEqual([0, 1])
    sent().write(DONE_LINE)
    await run.result
    expect(phases).toEqual([0, 1])
  })

  it('says which of the two destinations it really used', async () => {
    const agreed = { text: HOME_ACCEPTED, images: { reach: 'hub-cloud', marks: [{ destinationId: 'model-p', usesYourData: false }] }, textMarks: [] } as const
    const { run, sent } = await started({ request: { agreed, turns: [person('Was', ['a'])], reach: 'hub-cloud' } })
    sent().begin()
    sent().write(DONE_LINE)
    expect(await run.result).toMatchObject({ value: { reach: 'hub-local' } })
  })

  it('may arrive cut inside a character, and end without a line end', async () => {
    const { run, sent, seen } = await started()
    const all = new TextEncoder().encode(`${JSON.stringify({ type: 'text', delta: 'Grüße 🏠' })}\n${JSON.stringify(DONE_LINE)}`)
    sent().begin()
    for (const byte of all) sent().write(new Uint8Array([byte]))
    sent().close()
    expect(await run.result).toEqual({ status: 'done', value: { text: 'Grüße 🏠', truncated: false, reach: 'hub-local' } })
    expect(seen).toEqual(['Grüße 🏠'])
  })

  it('without its last line is a broken connection, however it stopped, and nothing is sent again', async () => {
    const stops: readonly ((chat: FakeHubChat) => void)[] = [
      (chat) => chat.close(),
      (chat) => chat.drop(),
      (chat) => (chat.write('{"type":"done","trunc'), chat.close()),
    ]
    for (const stop of stops) {
      const { run, sent, seen, hub } = await started()
      sent().begin()
      sent().write({ type: 'text', delta: 'Gu' })
      await flush()
      stop(sent())
      expect(await run.result).toEqual(BROKEN_CONNECTION)
      await flush()
      expect(seen).toEqual(['Gu'])
      expect(hub.chat).toHaveLength(1)
    }
  })

  it('is an error when it is not the hub’s, or went further than the person agreed to', async () => {
    for (const line of ['<html>\n', { ...DONE_LINE, reach: 'hub-cloud' }]) {
      const { run, sent } = await started()
      sent().begin()
      sent().write(line)
      expect(await run.result).toEqual({ status: 'error' })
    }
  })

  it('is an error when a line is longer than any of the hub’s, and the rest is not read', async () => {
    const { run, sent, seen } = await started()
    sent().begin()
    sent().write(new Uint8Array(HUB_CHAT_LINE_BYTES + 1).fill(0x61))
    sent().write(`\n${JSON.stringify({ type: 'text', delta: 'late' })}\n${JSON.stringify(DONE_LINE)}\n`)
    expect(await run.result).toEqual({ status: 'error' })
    expect(sent().signal.aborted).toBe(true)
    await flush()
    expect(seen).toEqual([])
  })

  it('says nothing more once it ended, and the request is closed', async () => {
    const { run, sent, seen, time } = await started()
    sent().begin()
    sent().write(`${JSON.stringify(DONE_LINE)}\n${JSON.stringify({ type: 'text', delta: 'late' })}\n`)
    await run.result
    await flush()
    expect(seen).toEqual([])
    expect(sent().signal.aborted).toBe(true)
    expect(time.pending()).toBe(0)
  })

  it('a listener that throws does not end the run', async () => {
    const { run, sent } = await started({
      request: {
        onText: () => {
          throw new Error('not the shell’s code')
        },
      },
    })
    sent().begin()
    sent().write({ type: 'text', delta: 'Gut' })
    sent().write(DONE_LINE)
    expect(await run.result).toMatchObject({ status: 'done', value: { text: 'Gut' } })
  })
})

describe('silence', () => {
  it('a ping keeps the run alive; none for the bound breaks it', async () => {
    const { run, sent, time } = await started()
    sent().begin()
    await flush()
    for (let round = 0; round < 3; round++) {
      time.advance(AI_HUB_CHAT_SILENCE_MS - 1)
      sent().write({ type: 'ping' })
      await flush()
    }
    expect(sent().signal.aborted).toBe(false)
    time.advance(AI_HUB_CHAT_SILENCE_MS)
    expect(await run.result).toEqual(BROKEN_CONNECTION)
    expect(sent().signal.aborted).toBe(true)
  })

  it('is not counted before the answer begins: the runner bounds that', async () => {
    const { sent, time } = await started()
    expect(time.pending()).toBe(0)
    expect(sent().signal.aborted).toBe(false)
  })
})

describe('a stop', () => {
  it('ends the run at once and closes the request, before the answer and in the middle of it', async () => {
    for (const begun of [false, true]) {
      const { run, sent, seen, time } = await started()
      if (begun) {
        sent().begin()
        sent().write({ type: 'text', delta: 'Gu' })
        await flush()
      }
      expect(sent().signal.aborted).toBe(false)
      run.cancel()
      expect(sent().signal.aborted).toBe(true)
      expect(await run.result).toEqual({ status: 'cancelled' })
      expect(seen).toEqual(begun ? ['Gu'] : [])
      expect(time.pending()).toBe(0)
    }
  })

  it('before an answer that begins all the same: it is not read, and no timer is left', async () => {
    const time = fakeAiTimers()
    let answer: (reply: HubChatReply) => void = () => undefined
    let reads = 0
    const reply: HubChatReply = {
      status: 200,
      read: async () => {
        reads += 1
        return null
      },
    }
    const run = runHubChat(
      { send: () => new Promise((resolve) => void (answer = resolve)), photos: null, timers: time.timers },
      'run-1',
      { instructions: null, turns: [person('Hallo')], languages: ['de'], maxOutputChars: 40, reach: 'hub-local', agreed: { text: HOME_ACCEPTED, images: null, textMarks: [] }, model: null, conversation: null, ext: null, onLine: null, onText: () => undefined, onHeard: () => undefined },
      { ...hubChat(), model: null },
    )
    await flush()
    run.cancel()
    answer(reply)
    await flush()
    expect(await run.result).toEqual({ status: 'cancelled' })
    expect(reads).toBe(0)
    expect(time.pending()).toBe(0)
  })

  it('while the photos are read sends nothing', async () => {
    let give: (bytes: Uint8Array) => void = () => undefined
    const slow: AiChatPhotoSource = { bytes: () => new Promise((resolve) => void (give = resolve)) }
    const { run, hub } = await started({ photos: slow, request: { turns: [person('Was', ['a'])] } })
    run.cancel()
    give(JPEG)
    await flush()
    expect(await run.result).toEqual({ status: 'cancelled' })
    expect(hub.chat).toHaveLength(0)
  })
})

describe('where it goes', () => {
  const PAIR = { destinationId: 'model-p', usesYourData: false }
  const CLOUD = { reach: 'hub-cloud', marks: [PAIR] } as const
  const offer = hubChat({ images: { destination: { ...PHOTO_DESTINATION, reach: 'hub-cloud', provider: null }, ability: { maxPerRun: 2, maxBytes: 1000 }, maxTotalBytes: 1500 } })

  it('a photo takes it to the destination for photos, wherever in the conversation it is; without one, to the text’s', async () => {
    const agreed = { text: HOME_ACCEPTED, images: CLOUD, textMarks: [] }
    const withPhoto = await started({ offer, request: { agreed, turns: [person('Was', ['a']), { role: 'assistant', text: 'Haus', images: [] }, person('Farbe')] } })
    expect(withPhoto.sent().request()).toMatchObject({ acceptedReach: 'hub-cloud', accepted: [PAIR], acceptedImages: [PAIR], turns: [{ images: ['photo-1'] }, {}, {}] })
    const textOnly = await started({ offer, request: { agreed } })
    expect(textOnly.sent().request()).toMatchObject({ acceptedReach: 'hub-local', accepted: [], acceptedImages: [] })
    for (const { sent } of [withPhoto, textOnly]) expect(sent().request()).not.toHaveProperty('acceptedDestinationId')
  })

  it('nothing goes where the person did not agree to', async () => {
    expect(await unsent({ request: { agreed: null } })).toEqual({ status: 'error' })
    expect(await unsent({ request: { agreed: { text: HOME_ACCEPTED, images: null, textMarks: [] }, turns: [person('Was', ['a'])] } })).toEqual(TOO_LONG)
    // The photos were left out and nobody agreed to the text: that is a question, not a length.
    expect(await unsent({ request: { agreed: { text: null, images: HOME_ACCEPTED, textMarks: [] } } })).toEqual({ status: 'consent-needed', for: 'text', reach: 'hub-local', destinations: [TEXT_DESTINATION] })
  })
})

describe('what is not sent', () => {
  const photos = (...ids: readonly string[]): Partial<AiEngineChatRequest> => ({ turns: [person('Was', ids)] })

  it('what the hub would refuse by its bounds', async () => {
    expect(await unsent({ request: { languages: ['de', 'not a tag'] } })).toEqual({ status: 'unavailable', reason: 'language-not-supported' })
    expect(await unsent({ request: { instructions: 'x'.repeat(AI_HUB_BOUNDS.instructionsChars + 1) } })).toEqual(TOO_LONG)
    expect(await unsent({ offer: hubChat({ maxTurns: 1 }), request: { turns: [person('a'), person('b')] } })).toEqual(TOO_LONG)
    expect(await unsent({ request: photos('a', 'b', 'c') })).toEqual(TOO_LONG)
    expect(await unsent({ request: photos('big') })).toEqual(TOO_LONG)
    expect(await unsent({ request: photos('wide', 'wide') })).toEqual(TOO_LONG)
    expect(await unsent({ offer: hubChat({ images: null }), request: photos('a') })).toEqual({ status: 'unavailable', reason: 'images-not-supported' })
  })

  it('a conversation one of whose photos cannot be read, and it says which', async () => {
    const breaks: AiChatPhotoSource = { bytes: () => Promise.reject(new Error('no store')) }
    expect(await unsent({ request: photos('a', 'gone') })).toEqual({ status: 'error', photo: 'gone' })
    expect(await unsent({ request: photos('empty') })).toEqual({ status: 'error', photo: 'empty' })
    expect(await unsent({ request: photos('a'), photos: breaks })).toEqual({ status: 'error', photo: 'a' })
    expect(await unsent({ request: photos('a'), photos: null })).toEqual({ status: 'error' })
  })
})

describe('a refusal of the hub', () => {
  const NOW = { ...PHOTO_DESTINATION, reach: 'hub-cloud', provider: 'Online' } as const
  const STOPPED = { failure: 'consent-needed', for: 'text', destinations: [{ ...NOW, isNew: true }] }

  it('is the same as a line of the answer and as the body of a refused request', async () => {
    const asLine = await started()
    asLine.sent().begin()
    asLine.sent().write({ type: 'error', failure: 'limit-reached', retryAfterMs: 5000 })
    const asBody = await started()
    asBody.sent().begin(429)
    asBody.sent().write(JSON.stringify({ failure: 'limit-reached', retryAfterMs: 5000 }))
    asBody.sent().close()
    for (const { run } of [asLine, asBody]) expect(await run.result).toEqual({ status: 'limit-reached', retryAfterMs: 5000 })
  })

  it('names its whole list when it stops before somebody, as a line and as a body', async () => {
    const text = await started()
    text.sent().begin()
    text.sent().write({ type: 'error', ...STOPPED })
    expect(await text.run.result).toEqual({ status: 'consent-needed', for: 'text', reach: 'hub-cloud', destinations: [NOW] })
    const photo = await started({ request: { turns: [person('Was', ['a'])] } })
    photo.sent().begin(403)
    photo.sent().write(JSON.stringify({ ...STOPPED, for: 'images' }))
    photo.sent().close()
    expect(await photo.run.result).toMatchObject({ status: 'consent-needed', for: 'images', destinations: [NOW] })
  })

  it('without the hub’s words is read from the status, also when its body breaks off', async () => {
    for (const end of ['close', 'drop'] as const) {
      const { run, sent } = await started()
      sent().begin(403)
      sent().write('<html>')
      await flush()
      sent()[end]()
      expect(await run.result).toEqual({ status: 'unavailable', reason: 'hub-not-permitted' })
    }
  })

  it('is not read past the longest the hub could write, however short its lines: the status speaks', async () => {
    const { run, sent } = await started()
    sent().begin(403)
    // Together a JSON that says `busy`, in short lines, longer than any body of the hub.
    sent().write('{"failure":"busy","x":[')
    const lines = new TextEncoder().encode(`${'1,'.repeat(500)}\n`.repeat(300))
    for (let sentBytes = 0; sentBytes <= HUB_CHAT_LINE_BYTES * 2; sentBytes += lines.byteLength) sent().write(lines)
    sent().write('1]}')
    sent().close()
    expect(await run.result).toEqual({ status: 'unavailable', reason: 'hub-not-permitted' })
  })

  it('401 is a sign-in to renew whatever its body says, 403 is what this person may not do; nothing is sent again', async () => {
    const answered = async (status: number, body: string) => {
      const { run, sent, hub } = await started()
      sent().begin(status)
      sent().write(body)
      sent().close()
      const outcome = await run.result
      await flush()
      expect(hub.chat).toHaveLength(1)
      expect(sent().signal.aborted).toBe(true)
      return outcome
    }
    const said = JSON.stringify({ failure: 'hub-not-permitted' })
    for (const body of ['', said]) {
      expect(await answered(401, body)).toEqual({ status: 'unavailable', reason: 'hub-session-renewing' })
      expect(await answered(403, body)).toEqual({ status: 'unavailable', reason: 'hub-not-permitted' })
    }
  })

  it('a hub that was never reached is unreachable', async () => {
    const { run, sent, hub } = await started()
    sent().drop()
    expect(await run.result).toEqual(BROKEN_CONNECTION)
    expect(hub.chat).toHaveLength(1)
  })
})
