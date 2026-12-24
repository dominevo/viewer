/** One chat on the hub, from its turns to its outcome (planning#1563): what is sent, what is not, and how it ends. */
import { describe, expect, it } from 'vitest'

import type { AiEngineChatRequest, AiEngineChatTurn, AiHubChat } from '../kit-ai-engine.js'
import { AI_HUB_CHAT_SILENCE_MS, runHubChat, type AiChatPhotoSource, type HubChatEnd } from '../kit-ai-hub-chat.js'
import { AI_HUB_BOUNDS } from '../kit-ai-hub-wire.js'
import { fakeAiTimers } from './kit-ai-fake-timers.js'
import { LIMITS, PHOTO_GRANT, TEXT_GRANT, flush, hubChat } from './kit-ai-fakes.js'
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
  const run = runHubChat(
    { send: (body, signal) => hub.calls.chat(CLIENT, body, signal), photos, timers: time.timers },
    'run-1',
    {
      instructions: null,
      turns: [person('Hallo')],
      languages: ['de'],
      maxOutputChars: 40,
      reach: 'hub-local',
      agreed: { text: TEXT_GRANT, images: PHOTO_GRANT },
      onText: (text) => void seen.push(text),
      ...request,
    },
    offer,
  )
  await flush()
  const sent = (): FakeHubChat => {
    const [only] = hub.chat
    if (only === undefined) throw new Error('nothing was sent')
    return only
  }
  return { hub, time, seen, run, sent }
}

/** How a run ends that must not have been sent. */
async function unsent(options: Options): Promise<HubChatEnd['outcome']> {
  const { run, hub } = await started(options)
  const { outcome } = await run.result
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
    expect(await run.result).toEqual({ outcome: { status: 'done', value: { text: 'Gut', truncated: true } }, moved: null })
    expect(seen).toEqual(['Gu', 'Gut'])
  })

  it('may arrive cut inside a character, and end without a line end', async () => {
    const { run, sent, seen } = await started()
    const all = new TextEncoder().encode(`${JSON.stringify({ type: 'text', delta: 'Grüße 🏠' })}\n${JSON.stringify(DONE_LINE)}`)
    sent().begin()
    for (const byte of all) sent().write(new Uint8Array([byte]))
    sent().close()
    expect((await run.result).outcome).toEqual({ status: 'done', value: { text: 'Grüße 🏠', truncated: false } })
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
      expect((await run.result).outcome).toEqual(BROKEN_CONNECTION)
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
      expect((await run.result).outcome).toEqual({ status: 'error' })
    }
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
    expect((await run.result).outcome).toMatchObject({ status: 'done', value: { text: 'Gut' } })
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
    expect((await run.result).outcome).toEqual(BROKEN_CONNECTION)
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
      expect((await run.result).outcome).toEqual({ status: 'cancelled' })
      expect(seen).toEqual(begun ? ['Gu'] : [])
      expect(time.pending()).toBe(0)
    }
  })

  it('while the photos are read sends nothing', async () => {
    let give: (bytes: Uint8Array) => void = () => undefined
    const slow: AiChatPhotoSource = { bytes: () => new Promise((resolve) => void (give = resolve)) }
    const { run, hub } = await started({ photos: slow, request: { turns: [person('Was', ['a'])] } })
    run.cancel()
    give(JPEG)
    await flush()
    expect((await run.result).outcome).toEqual({ status: 'cancelled' })
    expect(hub.chat).toHaveLength(0)
  })
})

describe('where it goes', () => {
  const CLOUD = { ...PHOTO_GRANT, reach: 'hub-cloud' } as const
  const offer = hubChat({ images: { destination: CLOUD, ability: { maxPerRun: 2, maxBytes: 1000 }, maxTotalBytes: 1500 } })

  it('a photo takes it to the destination for photos, wherever in the conversation it is; without one, to the text’s', async () => {
    const agreed = { text: TEXT_GRANT, images: CLOUD }
    const withPhoto = await started({ offer, request: { agreed, turns: [person('Was', ['a']), { role: 'assistant', text: 'Haus', images: [] }, person('Farbe')] } })
    expect(withPhoto.sent().request()).toMatchObject({ acceptedReach: 'hub-cloud', acceptedDestinationId: 'model-p', turns: [{ images: ['photo-1'] }, {}, {}] })
    const textOnly = await started({ offer, request: { agreed } })
    expect(textOnly.sent().request()).toMatchObject({ acceptedReach: 'hub-local' })
    expect(textOnly.sent().request()).not.toHaveProperty('acceptedDestinationId')
  })

  it('nothing goes where the person did not agree to', async () => {
    expect(await unsent({ request: { agreed: null } })).toEqual({ status: 'error' })
    expect(await unsent({ request: { agreed: { text: TEXT_GRANT, images: null }, turns: [person('Was', ['a'])] } })).toEqual(TOO_LONG)
    expect(await unsent({ request: { agreed: { text: null, images: PHOTO_GRANT } } })).toEqual(TOO_LONG)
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

  it('a conversation one of whose photos cannot be read', async () => {
    const breaks: AiChatPhotoSource = { bytes: () => Promise.reject(new Error('no store')) }
    expect(await unsent({ request: photos('a', 'gone') })).toEqual({ status: 'error' })
    expect(await unsent({ request: photos('empty') })).toEqual({ status: 'error' })
    expect(await unsent({ request: photos('a'), photos: breaks })).toEqual({ status: 'error' })
    expect(await unsent({ request: photos('a'), photos: null })).toEqual({ status: 'error' })
  })
})

describe('a refusal of the hub', () => {
  const MOVED = { failure: 'consent-needed', reach: 'hub-cloud', destinationId: 'model-n', provider: 'Online' }

  it('is the same as a line of the answer and as the body of a refused request', async () => {
    const asLine = await started()
    asLine.sent().begin()
    asLine.sent().write({ type: 'error', failure: 'limit-reached', retryAfterMs: 5000 })
    const asBody = await started()
    asBody.sent().begin(429)
    asBody.sent().write(JSON.stringify({ failure: 'limit-reached', retryAfterMs: 5000 }))
    asBody.sent().close()
    for (const { run } of [asLine, asBody]) expect((await run.result).outcome).toEqual({ status: 'limit-reached', retryAfterMs: 5000 })
  })

  it('says where the chat would go now, for what was in this one', async () => {
    const text = await started()
    text.sent().begin()
    text.sent().write({ type: 'error', ...MOVED })
    expect(await text.run.result).toEqual({ outcome: { status: 'consent-needed', reach: 'hub-cloud' }, moved: { destinationId: 'model-n', reach: 'hub-cloud', images: false } })
    const photo = await started({ request: { turns: [person('Was', ['a'])] } })
    photo.sent().begin(403)
    photo.sent().write(JSON.stringify(MOVED))
    photo.sent().close()
    expect(await photo.run.result).toMatchObject({ moved: { destinationId: 'model-n', images: true } })
  })

  it('without the hub’s words is read from the status, also when its body breaks off', async () => {
    for (const end of ['close', 'drop'] as const) {
      const { run, sent } = await started()
      sent().begin(403)
      sent().write('<html>')
      await flush()
      sent()[end]()
      expect((await run.result).outcome).toEqual({ status: 'unavailable', reason: 'hub-not-permitted' })
    }
  })

  it('a hub that was never reached is unreachable', async () => {
    const { run, sent, hub } = await started()
    sent().drop()
    expect((await run.result).outcome).toEqual(BROKEN_CONNECTION)
    expect(hub.chat).toHaveLength(1)
  })
})
