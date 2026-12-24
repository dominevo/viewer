/** Where a chat is sent and with what credential, and the request the real call makes (planning#1563). */
import { afterEach, describe, expect, it, vi } from 'vitest'

import { aiHubAccess, createAiHubAccessStore, type AiHubAccess } from '../kit-ai-hub-access.js'
import { aiHubCalls } from '../kit-ai-hub-calls.js'
import type { HubChatBody } from '../kit-ai-hub-chat-wire.js'
import { CLIENT, OTHER_CLIENT } from './kit-ai-hub-fakes.js'

const PATH = '/addon/ai/chat'
const HUB = 'https://hub.example'
const BODY: HubChatBody = { contentType: 'multipart/form-data; boundary=b', bytes: new Uint8Array([1, 2]) }
const known = (over: Partial<AiHubAccess> = {}): AiHubAccess => ({ client: CLIENT, serverUrl: HUB, token: 'first', ...over })

let release: () => void = () => undefined
/** The access of the shell, for one test. */
const signedIn = (access: AiHubAccess = known()): void => {
  release = aiHubAccess.hold(access)
}

afterEach(() => {
  release()
  vi.unstubAllGlobals()
})

describe('the address of the hub', () => {
  it('has the credential of the moment it is asked for', () => {
    const access = createAiHubAccessStore('ios')
    expect(access.address(CLIENT, PATH)).toBeNull()
    const first = access.hold(known({ serverUrl: `${HUB}/` }))
    expect(access.address(CLIENT, PATH)).toEqual({ uri: `${HUB}${PATH}`, headers: { Authorization: 'Bearer first' } })
    first()
    const second = access.hold(known({ token: 'renewed' }))
    expect(access.address(CLIENT, PATH)?.headers).toEqual({ Authorization: 'Bearer renewed' })
    second()
    access.hold(known({ token: null }))
    expect(access.address(CLIENT, PATH)?.headers).toEqual({})
  })

  it('is one hub’s: another client gets no address and no token', () => {
    const access = createAiHubAccessStore('ios')
    access.hold(known())
    expect(access.address(OTHER_CLIENT, PATH)).toBeNull()
  })

  it('is there while somebody holds it, the newest one said, and nothing is kept after the last', () => {
    const access = createAiHubAccessStore('ios')
    const first = access.hold(known())
    const second = access.hold(known({ token: 'renewed' }))
    expect(access.address(CLIENT, PATH)?.headers).toEqual({ Authorization: 'Bearer renewed' })
    // One screen of several goes: the others still have their hub.
    first()
    first()
    expect(access.address(CLIENT, PATH)?.headers).toEqual({ Authorization: 'Bearer renewed' })
    second()
    expect(access.address(CLIENT, PATH)).toBeNull()
  })
})

describe('the call', () => {
  const signal = new AbortController().signal

  it('posts the body once to the hub’s address, follows no redirect and hands over the pieces', async () => {
    const pieces = [new Uint8Array([3]), new Uint8Array([4, 5])]
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        for (const piece of pieces) controller.enqueue(piece)
        controller.close()
      },
    })
    const fetch = vi.fn<typeof globalThis.fetch>(async () => new Response(body, { status: 200 }))
    vi.stubGlobal('fetch', fetch)
    signedIn()
    const reply = await aiHubCalls.chat(CLIENT, BODY, signal)
    expect(fetch.mock.calls).toEqual([
      [
        `${HUB}${PATH}`,
        {
          method: 'POST',
          headers: { Authorization: 'Bearer first', 'Content-Type': BODY.contentType, Accept: 'application/x-ndjson' },
          body: BODY.bytes,
          redirect: 'error',
          signal,
        },
      ],
    ])
    expect(reply.status).toBe(200)
    expect([await reply.read(), await reply.read(), await reply.read()]).toEqual([...pieces, null])
  })

  it('answers the status of a refusal, with or without a body', async () => {
    vi.stubGlobal('fetch', async () => new Response(null, { status: 403 }))
    signedIn()
    const reply = await aiHubCalls.chat(CLIENT, BODY, signal)
    expect([reply.status, await reply.read()]).toEqual([403, null])
  })

  it('sends nothing without the address of that hub', async () => {
    const fetch = vi.fn()
    vi.stubGlobal('fetch', fetch)
    signedIn(known({ client: OTHER_CLIENT }))
    await expect(aiHubCalls.chat(CLIENT, BODY, signal)).rejects.toThrow()
    expect(fetch).not.toHaveBeenCalled()
  })
})
