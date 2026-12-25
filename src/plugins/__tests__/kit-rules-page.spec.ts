/**
 * @vitest-environment jsdom
 *
 * `AppRulesPage` over the wire stub: a person sees their own rules and the house rules the hub lets them read, an
 * administrator has the two views, and an addon that does not answer is a card of its own, never "no rules".
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { appRulesContractFixture as fixture } from '@dominevo/types/testing'
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import React from 'react'

import { resetStubConnection } from '../../testing/connection-stub.js'
import { hubCalls, type HubResponses } from '../../testing/hub-stub.js'
import { mountScreen } from '../../testing/mount.js'
import { AppRulesPage, type AppRulesPageProps } from '../kit-rules-page.js'

const session = vi.hoisted(() => ({ me: { id: 'u-anna', isAdmin: false } as { id: string; isAdmin: boolean } | undefined, isError: false, refetch: vi.fn() }))
vi.mock('../../connection/ConnectionProvider.js', async () => (await import('../../testing/connection-stub.js')).connectionStubModule())
vi.mock('../../data/use-me.js', () => ({
  useMe: () => ({ data: session.me, refetch: session.refetch }),
  useAdminVerdict: () => (session.me === undefined ? (session.isError ? 'unknown' : 'pending') : session.me.isAdmin ? 'admin' : 'not-admin'),
}))

const [calendars, climate] = fixture.listSources.sources
const OK = [{ addonId: 'calendars', status: 'ok' }, { addonId: 'climate', status: 'ok' }]
const SOURCES = { sources: [calendars, { ...climate, status: 'ok' }], targetOptions: fixture.listSources.targetOptions }
const HOUSE_SOURCES = { ...SOURCES, sources: [calendars, { ...climate, status: 'ok', kinds: climate?.kinds.map((kind) => ({ ...kind, canCreate: true })) }] }
const HUB: HubResponses = { 'appRules.list': { rules: fixture.list.rules, sources: OK }, 'appRules.listSources': SOURCES }

function mount(hub: HubResponses = {}, props: AppRulesPageProps = {}): void {
  mountScreen(React.createElement(AppRulesPage, props), { hub: { ...HUB, ...hub } })
}
const inputsOf = (path: string): unknown[] => hubCalls().filter((call) => call.path === path).map((call) => call.input)
const rowOf = (id: string): HTMLElement => screen.getByTestId(`rule-${id}`)
const fail = (): never => {
  throw new Error('hub down')
}

beforeEach(() => {
  resetStubConnection()
  session.me = { id: 'u-anna', isAdmin: false }
  session.isError = false
  session.refetch.mockReset()
})
afterEach(cleanup)

describe('a person', () => {
  it('sees their own rules and, read-only and marked, the house rules the hub answered', async () => {
    mount()
    await screen.findByText('Morning')
    expect(inputsOf('appRules.list')).toEqual([expect.not.objectContaining({ mine: true })])
    expect(within(rowOf('d-1')).getByText('07:00 · 7 days ahead · every calendar · Phone')).toBeTruthy()
    expect(within(rowOf('d-1')).getByRole('switch')).toBeTruthy()
    expect(within(rowOf('w-1')).getByText('Household')).toBeTruthy()
    expect(within(rowOf('w-1')).queryByRole('switch')).toBeNull()
    expect(screen.queryByText('For everyone')).toBeNull()
  })

  it('never sees a rule of somebody else, whatever the hub answered', async () => {
    mount({ 'appRules.list': { rules: [...fixture.list.rules, { ...fixture.list.rules[0], id: 'd-9', name: 'Foreign', ownerUserId: 'u-ben' }], sources: OK } })
    await screen.findByText('Morning')
    expect(screen.queryByText('Foreign')).toBeNull()
  })

  it('opens a house rule to read it, with nothing to save', async () => {
    mount()
    fireEvent.click(await screen.findByText('Bedroom window'))
    expect(screen.getByTestId('rule-form')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull()
  })

  it('makes a new one only where the kind lets them, and one per person only once', async () => {
    mount()
    await screen.findByText('Morning')
    expect(screen.getAllByText('New')).toHaveLength(1)
    cleanup()
    const single = { ...calendars, kinds: calendars?.kinds.map((kind) => ({ ...kind, canCreate: true, cardinality: 'one-per-person' })) }
    mount({ 'appRules.listSources': { ...SOURCES, sources: [single] } })
    await screen.findByText('Morning')
    expect(screen.queryByText('New')).toBeNull()
  })

  it('saves only what changed, for the rule it opened', async () => {
    mount({ 'appRules.save': fixture.changes.saved })
    fireEvent.click(await screen.findByText('Morning'))
    fireEvent.change(screen.getByLabelText('Name of the notification'), { target: { value: 'Evening' } })
    await act(async () => void fireEvent.click(screen.getByRole('button', { name: 'Save' })))
    expect(inputsOf('appRules.save')).toEqual([expect.objectContaining({ addonId: 'calendars', kindId: 'digest', id: 'd-1', ifRev: 3, name: 'Evening', config: {} })])
    await waitFor(() => expect(screen.queryByTestId('rule-form')).toBeNull())
  })
})

describe('where a rule sends', () => {
  it('no destination is a warning of its own; the own devices only when the hub says so', async () => {
    const [digest, reminders, house] = fixture.list.rules
    const toOwnDevices = { ...reminders, targets: { kind: 'own-devices' }, knownTargets: undefined }
    mount({ 'appRules.list': { rules: [{ ...digest, config: { targetIds: [] }, targets: { kind: 'ids', ids: [] } }, toOwnDevices, house], sources: OK } })
    await screen.findByText('Morning')
    expect(within(rowOf('d-1')).getByTestId('rule-nothing-sent').textContent).toBe('No destination: nothing is sent')
    expect(within(rowOf('d-1')).getByText('07:00 · 7 days ahead · every calendar')).toBeTruthy()
    expect(within(rowOf('d-1')).queryByText(/phones/)).toBeNull()
    expect(within(rowOf('reminders:u-anna')).getByText('0 calendars followed · My phones and tablets only')).toBeTruthy()
    expect(within(rowOf('reminders:u-anna')).queryByTestId('rule-nothing-sent')).toBeNull()
  })

  it.each([
    ['ids', 'No destination: nothing is sent'],
    ['own-devices', 'My phones and tablets only'],
  ])('the row and the form of one rule say the same of an empty choice (the hub answered %s)', async (answered, words) => {
    const targets = answered === 'ids' ? { kind: answered, ids: [] } : { kind: answered }
    mount({ 'appRules.list': { rules: [{ ...fixture.list.rules[0], config: { targetIds: [] }, targets }], sources: OK } })
    await screen.findByText('Morning')
    expect(rowOf('d-1').textContent).toContain(words)
    fireEvent.click(screen.getByText('Morning'))
    expect(screen.getByTestId('rule-form').textContent).toContain(words)
  })
})

describe('what is known of the destinations of a rule', () => {
  const [digest] = fixture.list.rules
  const sent = (rule: object): HubResponses => ({ 'appRules.list': { rules: [{ ...digest, summary: undefined, ...rule }], sources: OK } })
  const OFF = [{ id: 't-phone', label: 'Phone', enabled: false }]

  it('one the choices lack is not called gone when the hub does not say so', async () => {
    mount({ 'appRules.list': { rules: fixture.listTargetsUnread.rules, sources: OK }, 'appRules.listSources': { ...SOURCES, targetOptions: fixture.listSourcesTargetsIncomplete.targetOptions } })
    await screen.findByText('Morning')
    expect(rowOf('d-1').textContent).toContain('Phone, 1 with an unknown name')
    expect(rowOf('d-1').textContent).not.toContain('no longer available')
  })

  it('every one off: the warning, in the row and in the form', async () => {
    mount(sent({ knownTargets: OFF }))
    await screen.findByText('Morning')
    expect(within(rowOf('d-1')).getByTestId('rule-nothing-sent').textContent).toBe('Phone (off): nothing is sent')
    fireEvent.click(screen.getByText('Morning'))
    expect(within(screen.getByTestId('rule-form')).getByTestId('rule-nothing-sent').textContent).toBe('Phone (off): nothing is sent')
  })

  it('the choices could not be read: the row still says what the hub knows', async () => {
    mount({ ...sent({ knownTargets: OFF }), 'appRules.listSources': { ...SOURCES, targetOptions: null } })
    await screen.findByText('Morning')
    expect(within(rowOf('d-1')).getByTestId('rule-nothing-sent').textContent).toBe('Phone (off): nothing is sent')
  })

  it('after a change the row says what its answer knows, also when that is nothing', async () => {
    let reads = 0
    const list = { rules: [{ ...digest, summary: undefined, targets: { kind: 'ids', ids: ['t-phone', 't-gone'] } }], sources: OK }
    mount({ 'appRules.list': () => (reads++ === 0 ? list : new Promise(() => undefined)), 'appRules.setEnabled': { status: 'saved', rule: { ...fixture.changes['saved-targets-unread'].rule, targets: { kind: 'ids', ids: ['t-phone', 't-gone'] } } } })
    await screen.findByText('Phone, 1 no longer available')
    await act(async () => void fireEvent.click(within(rowOf('d-1')).getByRole('switch')))
    expect(await screen.findByText('Phone, 1 with an unknown name')).toBeTruthy()
  })
})

describe('a rule that is off and has no destination', () => {
  it('says so in its line, without the warning', async () => {
    mount({ 'appRules.list': { rules: [{ ...fixture.list.rules[0], enabled: false, targets: { kind: 'ids', ids: [] } }], sources: OK } })
    await screen.findByText('07:00 · 7 days ahead · every calendar · No destination: nothing is sent')
    expect(screen.queryByTestId('rule-nothing-sent')).toBeNull()
  })
})

describe('the switch of a rule', () => {
  it('sends the change once, and says when it was not made', async () => {
    mount({ 'appRules.setEnabled': fail })
    await screen.findByText('Morning')
    await act(async () => void fireEvent.click(within(rowOf('d-1')).getByRole('switch')))
    expect(inputsOf('appRules.setEnabled')).toEqual([expect.objectContaining({ id: 'd-1', enabled: false })])
    await screen.findByText(/not known whether the change was made/)
  })
})

describe('delete', () => {
  it('asks first, then deletes and leaves the list', async () => {
    const left = { rules: fixture.list.rules.slice(1), sources: OK }
    let gone = false
    mount({
      'appRules.list': () => (gone ? left : { rules: fixture.list.rules, sources: OK }),
      'appRules.delete': () => {
        gone = true
        return { status: 'done' }
      },
    })
    fireEvent.click(await screen.findByText('Morning'))
    fireEvent.click(screen.getByRole('button', { name: 'Delete notification' }))
    await screen.findByText('Delete “Morning”?')
    expect(inputsOf('appRules.delete')).toHaveLength(0)
    await act(async () => void fireEvent.click(screen.getByRole('button', { name: 'Delete' })))
    await waitFor(() => expect(screen.queryByText('Morning')).toBeNull())
    expect(inputsOf('appRules.delete')).toHaveLength(1)
    expect(screen.queryByTestId('rule-form')).toBeNull()
  })
})

describe('an administrator', () => {
  beforeEach(() => {
    session.me = { id: 'u-anna', isAdmin: true }
  })
  const list = (input: unknown): object => {
    const mine = typeof input === 'object' && input !== null && 'mine' in input
    return { rules: mine ? fixture.list.rules.slice(0, 2) : [{ ...fixture.list.rules[0], id: 'd-9', name: 'Foreign', ownerUserId: 'u-ben' }, { ...fixture.list.rules[2], readOnly: undefined, targets: { kind: 'ids', ids: ['t-phone'] } }], sources: OK }
  }

  it('has "For me" with their own rules and "For everyone" with the house rules, and changes those', async () => {
    mount({ 'appRules.list': list, 'appRules.listSources': HOUSE_SOURCES })
    await screen.findByText('Morning')
    expect(screen.queryByText('Bedroom window')).toBeNull()
    fireEvent.click(screen.getByText('For everyone'))
    await screen.findByText('Bedroom window')
    expect(screen.queryByText('Morning')).toBeNull()
    expect(screen.queryByText('Foreign')).toBeNull()
    expect(screen.getByText('For me')).toBeTruthy()
    expect(within(rowOf('w-1')).getByRole('switch')).toBeTruthy()
    expect(screen.getAllByText('New')).toHaveLength(1)
  })

  it('keeps a house rule out of "For me" even when the hub lists it there', async () => {
    mount({ 'appRules.listSources': HOUSE_SOURCES })
    await screen.findByText('Morning')
    expect(screen.queryByText('Bedroom window')).toBeNull()
  })

  it('has no control where the apps have no house rules', async () => {
    mount({ 'appRules.list': list, 'appRules.listSources': { ...SOURCES, sources: [calendars] } })
    await screen.findByText('Morning')
    expect(screen.queryByText('For me')).toBeNull()
    expect(screen.queryByText('For everyone')).toBeNull()
  })

  it('where there are only house rules, shows them without a control', async () => {
    mount({ 'appRules.list': list, 'appRules.listSources': { ...SOURCES, sources: [climate] } })
    await screen.findByText('Bedroom window')
    expect(screen.queryByText('For me')).toBeNull()
  })
})

describe('what is not known', () => {
  const SILENT: HubResponses = {
    'appRules.list': { rules: [], sources: [{ addonId: 'study', status: 'unavailable' }] },
    'appRules.listSources': { sources: [{ addonId: 'study', status: 'unavailable', kinds: [] }], targetOptions: [] },
  }

  it('an app that does not answer is said, never by its id, and never "no notifications"', async () => {
    mount(SILENT)
    await screen.findByText('An app is not answering. Its rules are not shown.')
    expect(screen.queryByText(/study/i)).toBeNull()
    expect(screen.queryByText('No notifications')).toBeNull()
    const before = inputsOf('appRules.list').length
    fireEvent.click(screen.getByText('Retry'))
    await waitFor(() => expect(inputsOf('appRules.list').length).toBeGreaterThan(before))
  })

  it('on the page of one app it has the name of the page', async () => {
    mount(SILENT, { addonId: 'study', title: 'Study' })
    await screen.findByText('Notifications of Study')
    expect(screen.getByText('Not answering')).toBeTruthy()
    expect(screen.queryByText(/An app is not answering/)).toBeNull()
  })

  it('says how many were left out, or that some were', async () => {
    const partly = (skipped?: number): HubResponses => ({ 'appRules.list': { rules: [], sources: [] }, 'appRules.listSources': { sources: [{ addonId: 'climate', status: 'partial', kinds: [], ...(skipped === undefined ? {} : { skipped }) }], targetOptions: [] } })
    mount(partly(2))
    await screen.findByText('2 could not be read and are left out.')
    expect(screen.queryByText('No notifications')).toBeNull()
    cleanup()
    mount(partly())
    await screen.findByText('Some could not be read and are left out.')
  })

  it('while nothing is known yet it says neither "none" nor "failed"', async () => {
    mount({ 'appRules.list': () => new Promise(() => undefined) })
    await waitFor(() => expect(inputsOf('appRules.listSources')).toHaveLength(1))
    await act(() => new Promise<void>((resolve) => setTimeout(resolve, 20)))
    expect(screen.queryByText('No notifications')).toBeNull()
    expect(screen.queryByText('The notifications could not be loaded')).toBeNull()
  })

  it.each([false, true])('until the hub said who is asking it draws no list and no "New"; a failed answer has a Retry (failed: %s)', async (isError) => {
    session.me = undefined
    session.isError = isError
    mount()
    await act(() => new Promise<void>((resolve) => setTimeout(resolve, 20)))
    expect(screen.queryByText('New')).toBeNull()
    expect(screen.queryByText('No notifications')).toBeNull()
    expect(screen.queryByText('The notifications could not be loaded') !== null).toBe(isError)
    if (!isError) return
    fireEvent.click(screen.getByText('Retry'))
    expect(session.refetch).toHaveBeenCalledTimes(1)
  })

  it('a refresh that failed keeps the rules and says they may be old', async () => {
    let down = false
    mount({ 'appRules.list': () => (down ? fail() : { rules: fixture.list.rules, sources: OK }), 'appRules.setEnabled': { status: 'done' } })
    await screen.findByText('Morning')
    down = true
    await act(async () => void fireEvent.click(within(rowOf('d-1')).getByRole('switch')))
    await screen.findByText('Could not be refreshed: these may be out of date.')
    expect(screen.getByText('Morning')).toBeTruthy()
  })

  it('failed, empty and an older hub are three different screens', async () => {
    mount({ 'appRules.list': fail })
    await screen.findByText('The notifications could not be loaded')
    cleanup()
    mount({ 'appRules.list': { rules: [], sources: [] }, 'appRules.listSources': { sources: [], targetOptions: [] } })
    await screen.findByText('No notifications')
    cleanup()
    mountScreen(React.createElement(AppRulesPage, {}), { hub: {} })
    await screen.findByText('This server has no notifications of apps')
  })
})
