/**
 * @vitest-environment jsdom
 *
 * `useAppRules` over the wire stub: not answered, failed and empty are three different things, an addon that does not
 * answer is named, only what the hub confirmed is shown, and a change that failed is neither "saved" nor sent again.
 */
import { act, cleanup, renderHook, waitFor, type RenderHookResult } from '@testing-library/react'
import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import React from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { appRulesContractFixture as fixture } from '@dominevo/types/testing'

import { resetStubConnection, setStubConnection } from '../../testing/connection-stub.js'
import { hubCalls, resetHubStub, setHubResponses, type HubResponses } from '../../testing/hub-stub.js'
import { log } from '../../lib/logger.js'
import type { AppRule, AppRuleKind, RuleOutcome } from '../app-rules-model.js'
import '../../app/i18n.js'
import { useAppRules, useRuleTargetsText, type AppRules, type AppRulesData, type AppRulesOptions } from '../kit-app-rules.js'

const session = vi.hoisted(() => ({ me: { id: 'u-anna', isAdmin: false } as { id: string; isAdmin: boolean } | undefined, isError: false, fetchStatus: 'idle', refetch: vi.fn() }))
vi.mock('../../connection/ConnectionProvider.js', async () => (await import('../../testing/connection-stub.js')).connectionStubModule())
vi.mock('../../data/use-me.js', () => ({
  useMe: () => ({ data: session.me, refetch: session.refetch, fetchStatus: session.fetchStatus }),
  useAdminVerdict: () => (session.me === undefined ? (session.isError ? 'unknown' : 'pending') : session.me.isAdmin ? 'admin' : 'not-admin'),
}))
vi.mock('../../data/use-language.js', () => ({ useLanguage: () => ({ preference: 'it' }), resolveLanguage: (preference: string) => preference }))

const HUB: HubResponses = { 'appRules.list': fixture.list, 'appRules.listSources': fixture.listSources }
const MINE: AppRulesOptions = { scope: 'mine' }
const CALENDARS: AppRulesOptions = { addonId: 'calendars', scope: 'mine' }

let client: QueryClient
function mount(options: AppRulesOptions, hub: HubResponses): RenderHookResult<AppRules, unknown> {
  setHubResponses(hub)
  const wrapper = ({ children }: { readonly children: React.ReactNode }): React.JSX.Element => React.createElement(QueryClientProvider, { client }, children)
  return renderHook(() => useAppRules(options), { wrapper })
}
function dataOf(view: RenderHookResult<AppRules, unknown>): AppRulesData {
  const { state } = view.result.current
  if (state.status !== 'ready') throw new Error(`not ready: ${state.status}`)
  return state
}
async function ready(options: AppRulesOptions, hub: HubResponses = HUB): Promise<RenderHookResult<AppRules, unknown>> {
  const view = mount(options, hub)
  await waitFor(() => expect(view.result.current.state.status).toBe('ready'))
  return view
}
function ruleOf(view: RenderHookResult<AppRules, unknown>, id: string): AppRule {
  const rule = dataOf(view).rules.find((entry) => entry.id === id)
  if (rule === undefined) throw new Error(`no rule ${id}`)
  return rule
}
function kindOf(view: RenderHookResult<AppRules, unknown>, kindId: string): AppRuleKind {
  const kind = dataOf(view).sources.flatMap((source) => source.kinds).find((entry) => entry.kindId === kindId)
  if (kind === undefined) throw new Error(`no kind ${kindId}`)
  return kind
}
const inputsOf = (path: string): unknown[] => hubCalls().filter((call) => call.path === path).map((call) => call.input)
async function run(command: () => Promise<RuleOutcome>): Promise<RuleOutcome> {
  let outcome: RuleOutcome | undefined
  await act(async () => {
    outcome = await command()
  })
  if (outcome === undefined) throw new Error('no outcome')
  return outcome
}
/** Waits until `count` reads of this kind hold an answer AND the hook has drawn with it. */
async function answered(read: 'list' | 'sources', count: number): Promise<void> {
  await waitFor(() => expect(client.getQueriesData({ queryKey: ['plugin', 'app-rules', read] }).filter(([, data]) => data !== undefined)).toHaveLength(count))
  await act(() => new Promise<void>((resolve) => setTimeout(resolve, 20)))
}
const fail = (): never => {
  throw new Error('hub down')
}

beforeEach(() => {
  resetHubStub()
  resetStubConnection()
  session.me = { id: 'u-anna', isAdmin: false }
  session.isError = false
  session.fetchStatus = 'idle'
  session.refetch.mockReset()
  client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 60_000 } } })
  vi.spyOn(log, 'warn').mockImplementation(() => undefined)
})
afterEach(() => {
  cleanup()
  client.clear()
  onlineManager.setOnline(true)
  vi.restoreAllMocks()
})

describe('useRuleTargetsText', () => {
  it('gives an app that draws its own list the shell\'s words, with nothing to pass but the rule', () => {
    const { result } = renderHook(() => useRuleTargetsText())
    expect(result.current({ kind: 'ids', ids: [] }, [], true)).toEqual({ text: 'No destination: nothing is sent', goneIds: [], sendsNothing: true })
    expect(result.current({ kind: 'ids', ids: ['p-1'] }, [{ id: 'p-1', label: 'Phone' }], true).text).toBe('Phone')
  })

  it('claims that one is gone only for an app that hands over what the hub knows of the rule', () => {
    const { result } = renderHook(() => useRuleTargetsText())
    const targets = { kind: 'ids', ids: ['p-1'] } as const
    expect(result.current(targets, [], true)).toEqual({ text: '1 with a name not known', goneIds: [] })
    expect(result.current(targets, [], true, [])).toEqual({ text: '1 no longer available: nothing is sent', goneIds: ['p-1'], sendsNothing: true })
  })
})

describe('what is known', () => {
  it('is pending until BOTH reads answered, never an empty list', async () => {
    let answer: (value: unknown) => void = () => undefined
    const view = mount(MINE, { ...HUB, 'appRules.listSources': () => new Promise((resolve) => (answer = resolve)) })
    await answered('list', 1)
    expect(view.result.current.state).toEqual({ status: 'pending' })
    await act(async () => answer(fixture.listSources))
    await waitFor(() => expect(view.result.current.state.status).toBe('ready'))
  })

  it('empty is an answer', async () => {
    const view = await ready(MINE, { 'appRules.list': { rules: [], sources: [] }, 'appRules.listSources': fixture.listSourcesTargetsUnread })
    expect(dataOf(view)).toMatchObject({ rules: [], sources: [], targetOptions: null })
  })

  it.each([
    ['a call that fails', fail],
    ['an answer of another shape', { rules: 'none' }],
  ])('%s is failed', async (_name, list) => {
    const view = mount(MINE, { ...HUB, 'appRules.list': list })
    await waitFor(() => expect(view.result.current.state).toEqual({ status: 'failed' }))
  })

  it('a hub without the capability is absent', async () => {
    const view = mount(MINE, {})
    await waitFor(() => expect(view.result.current.state).toEqual({ status: 'absent' }))
  })

  it('a hub that is not reachable is failed, not pending for ever', () => {
    setStubConnection({ state: 'disconnected' })
    expect(mount(MINE, HUB).result.current.state).toEqual({ status: 'failed' })
  })

  it('names each addon that did not answer, or not in full', async () => {
    const view = await ready(MINE)
    expect(dataOf(view).sources.map(({ addonId, status, skipped }) => [addonId, status, skipped])).toEqual([
      ['calendars', 'ok', 0],
      ['climate', 'partial', 2],
      ['study', 'unavailable', 0],
    ])
  })

  it('one addon only: the kinds of the others are not there', async () => {
    const view = await ready(CALENDARS, { ...HUB, 'appRules.list': { rules: fixture.list.rules.slice(0, 2), sources: fixture.list.sources.slice(0, 1) } })
    expect(dataOf(view).sources.map((source) => source.addonId)).toEqual(['calendars'])
  })

  it('a later read that fails keeps what the hub confirmed, and says so', async () => {
    const view = await ready(MINE)
    setHubResponses({ ...HUB, 'appRules.list': fail })
    act(() => view.result.current.retry())
    await waitFor(() => expect(dataOf(view).refreshFailed).toBe(true))
    expect(dataOf(view).rules).toHaveLength(3)
  })
})

describe('what is asked', () => {
  it('"For me" sends mine, "For everyone" leaves it out', async () => {
    await ready(CALENDARS)
    expect(inputsOf('appRules.list')).toEqual([{ addonId: 'calendars', mine: true, locale: 'it' }])
    session.me = { id: 'u-admin', isAdmin: true }
    resetHubStub()
    await ready({ addonId: 'calendars', scope: 'all' })
    expect(inputsOf('appRules.list')).toEqual([{ addonId: 'calendars', locale: 'it' }])
  })

  it('a person never sends ownerUserId', async () => {
    const view = await ready({ scope: 'mine', ownerUserId: 'u-other' }, { ...HUB, 'appRules.save': fixture.changes.saved, 'appRules.test': { status: 'done' } })
    const kind = kindOf(view, 'digest')
    await run(() => view.result.current.save({ addonId: 'calendars', kind, rule: null, name: 'Morning', enabled: true, config: {} }))
    await run(() => view.result.current.test({ addonId: 'calendars', kind, config: {} }))
    expect(hubCalls().filter((call) => JSON.stringify(call.input).includes('ownerUserId'))).toEqual([])
  })

  it('an administrator names the owner of a new personal rule, never of a house rule', async () => {
    session.me = { id: 'u-admin', isAdmin: true }
    const view = await ready({ scope: 'all', ownerUserId: 'u-anna' }, { ...HUB, 'appRules.save': fixture.changes.saved })
    expect(inputsOf('appRules.listSources')).toEqual([{ locale: 'it', ownerUserId: 'u-anna' }])
    const { save } = view.result.current
    await run(() => save({ addonId: 'calendars', kind: kindOf(view, 'digest'), rule: null, name: 'Morning', enabled: true, config: {} }))
    await run(() => save({ addonId: 'climate', kind: kindOf(view, 'open-window'), rule: null, name: 'Window', enabled: true, config: {} }))
    expect(inputsOf('appRules.save')).toEqual([
      { addonId: 'calendars', kindId: 'digest', ownerUserId: 'u-anna', name: 'Morning', enabled: true, config: {}, locale: 'it' },
      { addonId: 'climate', kindId: 'open-window', name: 'Window', enabled: true, config: {}, locale: 'it' },
    ])
  })

  it.each<AppRulesOptions>([MINE, { scope: 'all' }, { scope: 'all', ownerUserId: 'u-other' }])('asks nothing until the hub said who is asking, and Retry asks that first (%o)', async (options) => {
    session.me = undefined
    const view = mount(options, HUB)
    expect(view.result.current.state).toEqual({ status: 'pending' })
    session.isError = true
    view.rerender()
    expect(view.result.current.state).toEqual({ status: 'failed' })
    expect(hubCalls()).toEqual([])
    act(() => view.result.current.retry())
    expect(session.refetch).toHaveBeenCalledTimes(1)
    session.me = { id: 'u-anna', isAdmin: false }
    view.rerender()
    await waitFor(() => expect(view.result.current.state.status).toBe('ready'))
    act(() => view.result.current.retry())
    expect(session.refetch).toHaveBeenCalledTimes(1)
  })

  it('who is asking cannot be read without a network: failed, not pending for ever', () => {
    session.me = undefined
    session.fetchStatus = 'paused'
    expect(mount(MINE, HUB).result.current.state).toEqual({ status: 'failed' })
  })

  it('one person is never shown what was read for another', async () => {
    const view = await ready(MINE)
    setHubResponses({ ...HUB, 'appRules.list': () => new Promise(() => undefined) })
    session.me = { id: 'u-other', isAdmin: false }
    view.rerender()
    await answered('sources', 2)
    expect(view.result.current.state).toEqual({ status: 'pending' })
  })

  it('what an administrator saves is not written into the list another person read, nor stops their read', async () => {
    session.me = { id: 'u-ben', isAdmin: false }
    const view = await ready({ scope: 'all' })
    const heldByBen = (): unknown => client.getQueriesData({ queryKey: ['plugin', 'app-rules', 'list', 'u-ben'] })[0]?.[1]
    const before = heldByBen()
    expect(JSON.stringify(before)).toContain('not-shown')
    let answer: (value: string) => void = () => undefined
    const onItsWay = ['plugin', 'app-rules', 'list', 'u-ben', 'another read']
    void client.prefetchQuery({ queryKey: onItsWay, queryFn: () => new Promise<string>((resolve) => (answer = resolve)) })

    session.me = { id: 'u-admin', isAdmin: true }
    const house = fixture.listForAdministrator.rules.find((rule) => rule.id === 'w-1')
    setHubResponses({ 'appRules.list': fixture.listForAdministrator, 'appRules.listSources': fixture.listSourcesForAdministrator, 'appRules.save': { status: 'saved', rule: { ...house, rev: 99 } } })
    view.rerender()
    await answered('sources', 2)
    const rule = ruleOf(view, 'w-1')
    const outcome = await run(() => view.result.current.save({ addonId: 'climate', kind: kindOf(view, 'open-window'), rule, name: rule.name, enabled: true, config: { minutes: 11 } }))
    expect(outcome.kind).toBe('saved')

    expect(heldByBen()).toEqual(before)
    await act(async () => answer('arrived'))
    expect(client.getQueryData(onItsWay)).toBe('arrived')
  })
})

describe('changes', () => {
  const save = (view: RenderHookResult<AppRules, unknown>, config = {}): Promise<RuleOutcome> =>
    run(() => view.result.current.save({ addonId: 'calendars', kind: kindOf(view, 'digest'), rule: ruleOf(view, 'd-1'), name: 'Morning', enabled: true, config }))

  it('a saved rule is sent with the revision it was read at, and the hub\'s is shown', async () => {
    const view = await ready(MINE)
    // The read after it never answers: what is shown comes from the answer to the save.
    setHubResponses({ ...HUB, 'appRules.list': () => new Promise(() => undefined), 'appRules.save': fixture.changes.saved })
    expect(await save(view, { horizonDays: 3, targetIds: { kind: 'not-shown' } })).toMatchObject({ kind: 'saved' })
    expect(inputsOf('appRules.save')).toEqual([
      { addonId: 'calendars', kindId: 'digest', id: 'd-1', ifRev: 3, name: 'Morning', enabled: true, config: { horizonDays: 3 }, locale: 'it' },
    ])
    await waitFor(() => expect(ruleOf(view, 'd-1').rev).toBe(4))
  })

  it('a conflict puts the hub\'s rule in place at once and reports it', async () => {
    const view = await ready(MINE)
    // The read after it never answers: what is shown comes from the conflict itself.
    setHubResponses({ ...HUB, 'appRules.save': fixture.changes.conflict, 'appRules.list': () => new Promise(() => undefined) })
    expect(await save(view)).toMatchObject({ kind: 'conflict', rule: { name: 'Evening', rev: 5 } })
    await waitFor(() => expect(ruleOf(view, 'd-1')).toMatchObject({ addonId: 'calendars', name: 'Evening', rev: 5 }))
  })

  it('a call that fails is "no answer": nothing moves, it is sent once, and the hub is read again', async () => {
    const view = await ready(MINE)
    setHubResponses({ ...HUB, 'appRules.save': fail })
    expect(await save(view)).toEqual({ kind: 'no-answer' })
    await waitFor(() => expect(inputsOf('appRules.list')).toHaveLength(2))
    expect(ruleOf(view, 'd-1').rev).toBe(3)
    expect(inputsOf('appRules.save')).toHaveLength(1)
  })

  it('a change made while the phone is offline is not kept to be sent later', async () => {
    const view = await ready(MINE, { ...HUB, 'appRules.save': fixture.changes.saved })
    onlineManager.setOnline(false)
    expect(await save(view)).toEqual({ kind: 'no-answer' })
    await act(async () => {
      onlineManager.setOnline(true)
      await client.resumePausedMutations()
    })
    expect(inputsOf('appRules.save')).toEqual([])
  })

  it('a refusal changes nothing', async () => {
    const view = await ready(MINE)
    setHubResponses({ ...HUB, 'appRules.save': fixture.changes['refused-device'] })
    expect(await save(view)).toMatchObject({ kind: 'refused', reason: 'device-not-visible', deviceIds: [42] })
    expect(ruleOf(view, 'd-1').rev).toBe(3)
  })

  it('a switch answered "done" is shown only as the hub then tells it', async () => {
    const view = await ready(MINE)
    const off = { ...fixture.list, rules: fixture.list.rules.map((rule) => (rule.id === 'd-1' ? { ...rule, enabled: false, rev: 4 } : rule)) }
    setHubResponses({ ...HUB, 'appRules.list': off, 'appRules.setEnabled': { status: 'done' } })
    expect(await run(() => view.result.current.setEnabled(ruleOf(view, 'd-1'), false))).toEqual({ kind: 'done' })
    expect(inputsOf('appRules.setEnabled')).toEqual([fixture.inputs.setEnabled])
    await waitFor(() => expect(ruleOf(view, 'd-1')).toMatchObject({ enabled: false, rev: 4 }))
  })

  it('a deleted rule goes when the hub confirmed it', async () => {
    const view = await ready(MINE)
    const deleted = ruleOf(view, 'd-1')
    setHubResponses({ ...HUB, 'appRules.delete':{ status: 'done' }, 'appRules.list': () => new Promise(() => undefined) })
    expect(await run(() => view.result.current.remove(deleted))).toEqual({ kind: 'done' })
    expect(inputsOf('appRules.delete')).toEqual([fixture.inputs.delete])
    await waitFor(() => expect(dataOf(view).rules.map((rule) => rule.id)).toEqual(['reminders:u-anna', 'w-1']))
  })

  it('a test stores nothing, so nothing is read again', async () => {
    const view = await ready(MINE, { ...HUB, 'appRules.test': { status: 'done' } })
    expect(await run(() => view.result.current.test({ addonId: 'calendars', kind: kindOf(view, 'digest'), config: { horizonDays: 2 } }))).toEqual({ kind: 'done' })
    expect(inputsOf('appRules.test')).toEqual([{ addonId: 'calendars', kindId: 'digest', config: { horizonDays: 2 }, locale: 'it' }])
    expect(inputsOf('appRules.list')).toHaveLength(1)
  })
})
