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

import { aiHubLink, NO_AI_HUB_LINK } from '../kit-ai-hub-link.js'
import { aiHubLinkOf, kitAiShell, useKitAi } from '../kit-ai.js'
import type { KitAi } from '../kit-ai-types.js'
import type { KitAiSchema } from '../kit-ai-hub.js'
import { KitFrameContext } from '../kit-frame.js'
import { flush } from './kit-ai-fakes.js'
import { hubAvailable } from './kit-ai-hub-fakes.js'

interface Signed {
  readonly id: string
}
interface Control {
  listed: boolean
  server: Signed | null
  me: Signed | undefined
  state: string
  readonly client: Record<string, unknown>
  readonly data: Map<string, string>
  /** `router.method` of every call a cap helper was asked for. */
  readonly called: string[]
}

const ctl = vi.hoisted((): Control => ({ listed: false, server: null, me: undefined, state: 'connected', client: { name: 'client-a' }, data: new Map(), called: [] }))

vi.mock('../../app/ServerProvider.js', () => ({ useServer: () => ({ server: ctl.server }) }))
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
  useOptionalConnection: () => ({ state: ctl.state, startingUp: false, controller: { getSystem: () => ({ trpcClient: ctl.client }) } }),
}))

const ANSWERS: Readonly<Record<string, unknown>> = {
  'aiAssist.getAvailability': hubAvailable(),
  'aiAssist.generate': { status: 'done', reach: 'hub-local', result: { kind: 'text', text: 'An answer', truncated: false } },
  'aiAssist.translate': { status: 'done', reach: 'hub-local', texts: ['primo'], engine: 'model' },
  'aiAssist.cancel': undefined,
}
vi.mock('../../data/cap-query.js', async (original) => {
  const hubCall = async (_client: unknown, router: string, method: string): Promise<unknown> => {
    ctl.called.push(`${router}.${method}`)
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

/** A person who is signed in, picked the hub and agreed to everything: nothing but the page stands in the way. */
async function mounted(): Promise<KitAi<KitAiSchema>> {
  ctl.server = { id: 'hub-a' }
  ctl.me = { id: 'person-a' }
  ctl.data.set('dominevo.v2.assistant-settings.hub-a:person-a', JSON.stringify({ enabled: true, engineChoice: 'hub' }))
  ctl.data.set('dominevo.v2.assistant-consent.hub-a:person-a', JSON.stringify({ version: 1, granted: ['hub-cloud'] }))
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
  ctl.data.clear()
  ctl.called.length = 0
})

describe('while the Assistant page is not listed', () => {
  it('makes no hub call for the status, generate, structured, stream or translate, on a connected hub', async () => {
    const ai = await mounted()
    expect(ai.availability({ task: 'generate', languages: ['en'] })).toEqual({ state: 'unavailable', reason: 'not-supported' })
    expect(ai.availability({ task: 'translate', from: 'en', to: 'it' })).toEqual({ state: 'unavailable', reason: 'not-supported' })
    expect(await everyVerb(ai)).toEqual(['unavailable:not-supported', 'unavailable:not-supported', 'unavailable:not-supported', 'unavailable:not-supported'])
    expect(ctl.called).toEqual([])
    // The engine was not even told there is a hub.
    expect(aiHubLink.current()).toEqual(NO_AI_HUB_LINK)
  })
})

describe('the same tree once the page is listed', () => {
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
