/**
 * @vitest-environment jsdom
 *
 * While the Assistant page is not listed NO hub call is made (planning#1520): not the read of what the hub offers,
 * and none of the four verbs. The real engines and the real hub seam are under the hook here; only the typed cap
 * helpers are watched. The same tree with the page listed makes every one of those calls, so the silence is the
 * gate's and not the harness's.
 */
import { act, cleanup, renderHook } from '@testing-library/react'
import React from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { setUnauthorizedHandler } from '../../auth/unauthorized-signal.js'
import { aiHubAccess } from '../kit-ai-hub-access.js'
import { aiHubLink, NO_AI_HUB_LINK } from '../kit-ai-hub-link.js'
import { aiHubLinkOf, kitAiShell, useKitAi } from '../kit-ai.js'
import type { KitAi } from '../kit-ai-types.js'
import type { KitAiSchema } from '../kit-ai-hub.js'
import { KitFrameContext } from '../kit-frame.js'
import { flush } from './kit-ai-fakes.js'
import { HUB_CHAT_OFFER, hubAvailable } from './kit-ai-hub-fakes.js'

interface Signed {
  readonly id: string
}
interface Control {
  listed: boolean
  server: Signed | null
  me: Signed | undefined
  state: string
  token: string
  readonly client: Record<string, unknown>
  readonly data: Map<string, string>
  /** `router.method` of every call a cap helper was asked for. */
  readonly called: string[]
  /** While set, a `generate` is not answered: its answer waits in `held`. */
  hold: boolean
  readonly held: ((answer: unknown) => void)[]
}

const ctl = vi.hoisted((): Control => ({ listed: false, server: null, me: undefined, state: 'connected', token: 'first', client: { name: 'client-a' }, data: new Map(), called: [], hold: false, held: [] }))

vi.mock('../../app/ServerProvider.js', () => ({ useServer: () => ({ server: ctl.server, token: ctl.token }) }))
vi.mock('../../data/use-me.js', () => ({ useMe: () => ({ data: ctl.me }) }))
vi.mock('../../app/kv-async-storage.js', () => ({
  asyncKvStore: {
    getItem: async (k: string) => ctl.data.get(k) ?? null,
    setItem: async (k: string, v: string) => void ctl.data.set(k, v),
    removeItem: async (k: string) => void ctl.data.delete(k),
  },
}))
vi.mock('expo-router', () => ({ router: { push: () => undefined } }))
vi.mock('../../screens/settings/settings-pages.js', async (original) => ({
  ...(await original<typeof import('../../screens/settings/settings-pages.js')>()),
  get ASSISTANT_PAGE_LISTED() {
    return ctl.listed
  },
}))
vi.mock('../../connection/ConnectionProvider.js', () => ({
  useOptionalConnection: () => ({ state: ctl.state, startingUp: false, controller: { getSystem: () => ({ trpcClient: ctl.client, serverUrl: 'https://hub.example' }) } }),
}))

const ANSWERS: Readonly<Record<string, unknown>> = {
  'aiAssist.getAvailability': hubAvailable('hub-local', HUB_CHAT_OFFER),
  'aiAssist.generate': { status: 'done', reach: 'hub-local', result: { kind: 'text', text: 'An answer', truncated: false } },
  'aiAssist.translate': { status: 'done', reach: 'hub-local', texts: ['primo'], engine: 'model' },
  'aiAssist.cancel': undefined,
}
vi.mock('../../data/cap-query.js', async (original) => {
  const hubCall = async (_client: unknown, router: string, method: string): Promise<unknown> => {
    ctl.called.push(`${router}.${method}`)
    if (method === 'generate' && ctl.hold) return new Promise((answer) => void ctl.held.push(answer))
    return ANSWERS[`${router}.${method}`]
  }
  return { ...(await original<typeof import('../../data/cap-query.js')>()), capQuery: hubCall, capMutate: hubCall, capMutateOrThrow: hubCall }
})

interface FrameProps {
  readonly children: React.ReactNode
}
const Shown = ({ children }: FrameProps) => React.createElement(KitFrameContext.Provider, { value: { appId: 'p', visible: true } }, children)

async function settle(): Promise<void> {
  for (let round = 0; round < 3; round++) {
    await act(async () => {
      await flush()
    })
  }
}

interface Choice {
  readonly enabled: boolean
  readonly engineChoice: 'automatic' | 'device' | 'hub'
}
const PICKED_HUB: Choice = { enabled: true, engineChoice: 'hub' }

/** Signs a person in who agreed to everything, with this choice stored. */
function signIn(person: string, choice: Choice): void {
  ctl.server = { id: 'hub-a' }
  ctl.me = { id: person }
  ctl.data.set(`dominevo.v2.assistant-settings.hub-a:${person}`, JSON.stringify(choice))
  ctl.data.set(`dominevo.v2.assistant-consent.hub-a:${person}`, JSON.stringify({ version: 1, granted: ['hub-cloud'] }))
}

/** A person who is signed in, picked the hub and agreed to everything: nothing but the page stands in the way. */
async function mounted(choice: Choice = PICKED_HUB): Promise<KitAi<KitAiSchema>> {
  signIn('person-a', choice)
  const view = renderHook(() => useKitAi(), { wrapper: Shown })
  await settle()
  return view.result.current
}

const SCHEMA: KitAiSchema = { type: 'object', properties: { title: { type: 'string', maxLength: 40 } } }

async function everyVerb(ai: KitAi<KitAiSchema>): Promise<readonly string[]> {
  const ask = { prompt: 'A short question', languages: ['en'] }
  const outcomes = [
    await ai.generate(ask).result,
    await ai.structured({ ...ask, schema: SCHEMA }).result,
    await ai.stream({ ...ask, onText: () => undefined }).result,
    await ai.translate({ texts: ['first'], from: 'en', to: 'it' }).result,
  ]
  await settle()
  return outcomes.map((outcome) => (outcome.status === 'unavailable' ? `unavailable:${outcome.reason}` : outcome.status))
}

afterEach(async () => {
  cleanup()
  await flush()
  kitAiShell().stop()
  kitAiShell().setPerson(null)
  aiHubLink.set(NO_AI_HUB_LINK)
  ctl.listed = false
  ctl.server = null
  ctl.me = undefined
  ctl.state = 'connected'
  ctl.token = 'first'
  ctl.data.clear()
  ctl.called.length = 0
  ctl.hold = false
  ctl.held.length = 0
})

describe('while the Assistant page is not listed', () => {
  it('makes no hub call for the status, generate, structured, stream or translate, on a connected hub', async () => {
    const ai = await mounted()
    expect(ai.availability({ task: 'generate', languages: ['en'] })).toEqual({ state: 'unavailable', reason: 'not-supported' })
    expect(ai.availability({ task: 'translate', from: 'en', to: 'it' })).toEqual({ state: 'unavailable', reason: 'not-supported' })
    expect(await everyVerb(ai)).toEqual(['unavailable:not-supported', 'unavailable:not-supported', 'unavailable:not-supported', 'unavailable:not-supported'])
    expect(ctl.called).toEqual([])
    // The engine was not even told there is a hub, nor where it is.
    expect(aiHubLink.current()).toEqual(NO_AI_HUB_LINK)
    expect(aiHubAccess.address(ctl.client, '/x')).toBeNull()
  })
})

describe('the same tree once the page is listed', () => {
  it('tells the chat where the hub is and the token of the moment, and a renewed token moves no link', async () => {
    ctl.listed = true
    signIn('person-a', PICKED_HUB)
    const view = renderHook(() => useKitAi(), { wrapper: Shown })
    await settle()
    expect(aiHubAccess.address(ctl.client, '/x')).toEqual({ uri: 'https://hub.example/x', headers: { Authorization: 'Bearer first' } })
    const link = aiHubLink.current()
    ctl.token = 'renewed'
    view.rerender()
    await settle()
    expect(aiHubAccess.address(ctl.client, '/x')?.headers).toEqual({ Authorization: 'Bearer renewed' })
    expect(aiHubLink.current()).toEqual(link)
    expect(ctl.called).toEqual(['aiAssist.getAvailability'])
  })

  it('keeps no token once the last of its screens is gone, as after a sign-out', async () => {
    ctl.listed = true
    signIn('person-a', PICKED_HUB)
    const first = renderHook(() => useKitAi(), { wrapper: Shown })
    const second = renderHook(() => useKitAi(), { wrapper: Shown })
    await settle()
    second.unmount()
    expect(aiHubAccess.address(ctl.client, '/x')?.headers).toEqual({ Authorization: 'Bearer first' })
    first.unmount()
    expect(aiHubAccess.address(ctl.client, '/x')).toBeNull()
  })

  it('a chat whose sign-in ran out starts the app’s own renewal and is not sent again', async () => {
    ctl.listed = true
    const renew = vi.fn()
    const fetch = vi.fn(async () => new Response(null, { status: 401 }))
    setUnauthorizedHandler(renew)
    vi.stubGlobal('fetch', fetch)
    // Somebody no other test signed in: the shell reads a person's stored agreement once.
    signIn('person-c', PICKED_HUB)
    ctl.data.set('dominevo.v2.assistant-consent.hub-a:person-c', JSON.stringify({ version: 1, granted: [{ destinationId: 'model-t', reach: 'hub-local', images: false }] }))
    const view = renderHook(() => useKitAi(), { wrapper: Shown })
    await settle()
    const run = view.result.current.chat({ turns: [{ role: 'person', text: 'A short question' }], languages: ['en'], onProgress: () => undefined })
    await settle()
    expect(await run.result).toEqual({ status: 'unavailable', reason: 'hub-session-renewing' })
    await settle()
    expect(renew).toHaveBeenCalledTimes(1)
    expect(fetch).toHaveBeenCalledTimes(1)
    setUnauthorizedHandler(null)
    vi.unstubAllGlobals()
  })

  it('reads what the hub offers and sends each verb through the typed helpers', async () => {
    ctl.listed = true
    const ai = await mounted()
    expect(ctl.called).toEqual(['aiAssist.getAvailability'])
    expect(aiHubLink.current()).toEqual({ client: ctl.client, connected: true, person: 'hub-a:person-a' })
    expect(ai.availability({ task: 'generate', languages: ['en'] }).state).toBe('available')
    // The structured answer of this harness is a text: the hub engine reads it as the error it is.
    expect(await everyVerb(ai)).toEqual(['done', 'error', 'done', 'done'])
    expect(ctl.called).toEqual(['aiAssist.getAvailability', 'aiAssist.generate', 'aiAssist.generate', 'aiAssist.generate', 'aiAssist.translate'])
  })

  it('a hub that is not connected is unreachable, and nothing is sent', async () => {
    ctl.listed = true
    ctl.state = 'disconnected'
    const ai = await mounted()
    expect(ai.availability({ task: 'translate', from: 'en', to: 'it' })).toEqual({ state: 'unavailable', reason: 'hub-unreachable' })
    expect(await everyVerb(ai)).toEqual(['unavailable:hub-unreachable', 'unavailable:hub-unreachable', 'unavailable:hub-unreachable', 'unavailable:hub-unreachable'])
    expect(ctl.called).toEqual([])
  })
})

describe('a person whose choice keeps the hub out, with the page listed and the hub connected', () => {
  it('"only this device" asks the hub nothing: not what it offers, and no verb', async () => {
    ctl.listed = true
    const ai = await mounted({ enabled: true, engineChoice: 'device' })
    expect(aiHubLink.current().connected).toBe(true)
    expect(ai.availability({ task: 'generate', languages: ['en'] }).state).toBe('unavailable')
    expect(ai.availability({ task: 'translate', from: 'en', to: 'it' }).state).toBe('unavailable')
    await everyVerb(ai)
    expect(ctl.called).toEqual([])
  })

  it('the assistant switched off asks the hub nothing either', async () => {
    ctl.listed = true
    const ai = await mounted({ enabled: false, engineChoice: 'hub' })
    expect(ai.availability({ task: 'generate', languages: ['en'] })).toEqual({ state: 'unavailable', reason: 'switched-off' })
    await everyVerb(ai)
    expect(ctl.called).toEqual([])
  })

  it('automatic does ask, so the silence above is the choice’s', async () => {
    ctl.listed = true
    await mounted({ enabled: true, engineChoice: 'automatic' })
    expect(ctl.called).toEqual(['aiAssist.getAvailability'])
  })
})

describe('the person turns away from the hub while a run is on it', () => {
  const afterChoice = (): readonly string[] => ctl.called.slice(ctl.called.indexOf('aiAssist.generate') + 1)

  it.each([
    ['only this device', { enabled: true, engineChoice: 'device' }],
    ['the switch off', { enabled: false, engineChoice: 'hub' }],
  ] as const)('%s: the run is cancelled at once and the one cancel is the only call after it', async (_name, choice) => {
    ctl.listed = true
    ctl.hold = true
    signIn('person-a', PICKED_HUB)
    const view = renderHook(() => useKitAi(), { wrapper: Shown })
    await settle()
    const heard: string[] = []
    const run = view.result.current.stream({ prompt: 'A short question', languages: ['en'], onText: (text) => void heard.push(text) })
    await settle()
    expect(ctl.held).toHaveLength(1)

    await act(async () => {
      await kitAiShell().saveChoice(choice)
    })
    expect(await run.result).toEqual({ status: 'cancelled' })
    ctl.held[0]?.(ANSWERS['aiAssist.generate'])
    await settle()
    view.result.current.availability({ task: 'generate', languages: ['en'] })
    await everyVerb(view.result.current)
    expect(heard).toEqual([])
    expect(afterChoice()).toEqual(['aiAssist.cancel'])
  })
})

describe('another person signs in while a run is on the hub', () => {
  it('the run is cancelled, the hub is told to stop it once, and its late answer reaches nobody', async () => {
    ctl.listed = true
    ctl.hold = true
    signIn('person-a', PICKED_HUB)
    const view = renderHook(() => useKitAi(), { wrapper: Shown })
    await settle()
    const heard: string[] = []
    const run = view.result.current.stream({ prompt: 'A short question', languages: ['en'], onText: (text) => void heard.push(text) })
    await settle()
    expect(ctl.called).toEqual(['aiAssist.getAvailability', 'aiAssist.generate'])
    expect(ctl.held).toHaveLength(1)

    signIn('person-b', PICKED_HUB)
    view.rerender()
    await settle()
    expect(await run.result).toEqual({ status: 'cancelled' })
    expect(ctl.called.filter((call) => call === 'aiAssist.cancel')).toHaveLength(1)

    // The hub answers the first person's run after all.
    ctl.held[0]?.(ANSWERS['aiAssist.generate'])
    await settle()
    expect(heard).toEqual([])
    expect(await run.result).toEqual({ status: 'cancelled' })
    // Never sent again, for either person.
    expect(ctl.called.filter((call) => call === 'aiAssist.generate')).toHaveLength(1)
    expect(aiHubLink.current().person).toBe('hub-a:person-b')
  })

  it('the same run answered in time is heard, so the silence above is the cancel’s', async () => {
    ctl.listed = true
    ctl.hold = true
    signIn('person-a', PICKED_HUB)
    const view = renderHook(() => useKitAi(), { wrapper: Shown })
    await settle()
    const heard: string[] = []
    const run = view.result.current.stream({ prompt: 'A short question', languages: ['en'], onText: (text) => void heard.push(text) })
    await settle()
    ctl.held[0]?.(ANSWERS['aiAssist.generate'])
    await settle()
    expect(heard).toEqual(['An answer'])
    expect((await run.result).status).toBe('done')
  })
})

describe('what the hub engine is told of the connection', () => {
  const callable = (): void => undefined

  it('is nothing while the page is not offered, whatever the connection', () => {
    expect(aiHubLinkOf({ offered: false, state: 'connected', client: ctl.client, person: 'hub-a:person-a' })).toBe(NO_AI_HUB_LINK)
  })

  it('is the client, object or callable proxy, and whether it is connected', () => {
    expect(aiHubLinkOf({ offered: true, state: 'connected', client: ctl.client, person: null })).toEqual({ client: ctl.client, connected: true, person: null })
    expect(aiHubLinkOf({ offered: true, state: 'connecting', client: callable, person: 'p' })).toEqual({ client: callable, connected: false, person: 'p' })
    expect(aiHubLinkOf({ offered: true, state: null, client: null, person: 'p' })).toBe(NO_AI_HUB_LINK)
    expect(aiHubLinkOf({ offered: true, state: 'connected', client: 'a word', person: 'p' })).toBe(NO_AI_HUB_LINK)
  })
})
