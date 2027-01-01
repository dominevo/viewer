/**
 * @vitest-environment jsdom
 *
 * SettingsSchemaForm's draft (planning#1785): what Save and Discard clear, what a number that stopped being valid
 * leaves behind, what survives a cell being remounted, and the clock a time field opens.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import React, { useState } from 'react'
import { Pressable, Text } from 'react-native'

import { useServer } from '../../app/ServerProvider.js'
import { hubCalls, type HubResponses } from '../../testing/hub-stub.js'
import { resetStubConnection } from '../../testing/connection-stub.js'
import { mountScreen } from '../../testing/mount.js'
import { SPACING } from '../../theme/tokens.js'
import { SettingsSchemaForm } from '../kit-settings-form.js'

vi.mock('../../connection/ConnectionProvider.js', async () => (await import('../../testing/connection-stub.js')).connectionStubModule())

const SCHEMA = {
  sections: [
    {
      id: 'one',
      title: 'One',
      fields: [
        { type: 'text', key: 'name', label: 'Name', value: 'alpha' },
        { type: 'text', key: 'host', label: 'Host', value: 'h.example' },
        { type: 'number', key: 'jobs', label: 'Jobs', value: 3, min: 1, max: 10 },
        { type: 'editable-array', key: 'list', label: 'List', value: [{ id: 'a', size: 3 }], itemFields: [{ type: 'number', key: 'size', label: 'Size', min: 1, max: 10 }] },
        { type: 'text', key: 'at', label: 'At', value: '23:55', pattern: '^([01]\\d|2[0-3]):[0-5]\\d$' },
        { type: 'addon-action-button', key: 'look', addonId: 'demo', action: 'look', label: 'Look around', buttonLabel: 'Look' },
      ],
    },
  ],
}

/** A form under buttons that change which fields it draws. */
function Pages({ pages }: { readonly pages: Readonly<Record<string, readonly string[]>> }): React.JSX.Element {
  const names = Object.keys(pages)
  const [page, setPage] = useState(names[0]!)
  return React.createElement(
    React.Fragment,
    null,
    ...names.map((name) => React.createElement(Pressable, { key: name, accessibilityRole: 'button', onPress: () => setPage(name) }, React.createElement(Text, null, `page ${name}`))),
    React.createElement(SettingsSchemaForm, { addonId: 'demo', cap: 'demo', fieldKeys: pages[page]! }),
  )
}

function mount(pages: Readonly<Record<string, readonly string[]>>, hub: HubResponses = {}): void {
  mountScreen(React.createElement(Pages, { pages }), {
    hub: { 'addonSettings.getScopedSettings': SCHEMA, 'addonSettings.updateScopedSettings': { success: true }, ...hub },
  })
}

/** An answer the spec gives when it wants to. */
function held(): { readonly handler: () => Promise<unknown>; readonly answer: (value: unknown) => Promise<void> } {
  let resolve: (value: unknown) => void = () => undefined
  const promise = new Promise<unknown>((done) => {
    resolve = done
  })
  return {
    handler: () => promise,
    answer: async (value) => {
      await act(async () => {
        resolve(value)
        await promise
      })
    },
  }
}

const input = (label: string): HTMLInputElement => screen.getByLabelText(label) as HTMLInputElement
const type = (label: string, value: string): void => void fireEvent.change(input(label), { target: { value } })
const press = (name: string | RegExp): void => void fireEvent.click(screen.getByRole('button', { name }))
const page = (name: string): void => press(`page ${name}`)
const isOff = (element: HTMLElement): boolean => element.getAttribute('aria-disabled') === 'true'
const saveOffered = (): boolean => screen.queryByRole('button', { name: 'Save' }) !== null
const patches = (): unknown[] => hubCalls().filter((call) => call.path === 'addonSettings.updateScopedSettings').map((call) => (call.input as { patch: unknown }).patch)
const actionCalls = (): number => hubCalls().filter((call) => call.path === 'addons.custom').length
async function save(count = 1): Promise<void> {
  await act(async () => press('Save'))
  await waitFor(() => expect(patches()).toHaveLength(count))
}

beforeEach(resetStubConnection)
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  Reflect.deleteProperty(HTMLElement.prototype, 'scroll')
})

describe('whose draft it is', () => {
  const tokenOf = (userId: string, sid: string): string => `h.${btoa(JSON.stringify({ userId, sid }))}.s`
  const SIGN_INS = { first: tokenOf('u1', 'one'), 'again, same person': tokenOf('u1', 'two'), 'somebody else': tokenOf('u2', 'three') }

  function SignsIn(): React.JSX.Element {
    const { save, sessionToken } = useServer()
    return React.createElement(
      React.Fragment,
      null,
      ...Object.entries(SIGN_INS).map(([name, token]) =>
        React.createElement(Pressable, { key: name, accessibilityRole: 'button', onPress: () => void save({ id: 'hub', label: 'Hub', serverUrl: 'http://hub.test' }, { token, refreshToken: null }) }, React.createElement(Text, null, name)),
      ),
      React.createElement(Text, null, `signed in: ${Object.entries(SIGN_INS).find(([, token]) => token === sessionToken)?.[0] ?? 'nobody'}`),
      React.createElement(SettingsSchemaForm, { addonId: 'demo', cap: 'demo', fieldKeys: ['name'] }),
    )
  }

  async function signIn(name: keyof typeof SIGN_INS): Promise<void> {
    await act(async () => press(name))
    await screen.findByText(`signed in: ${name}`)
    await screen.findByLabelText('Name')
  }

  it.each([
    ['again, same person', 'beta'],
    ['somebody else', 'alpha'],
  ] as const)('after a sign-in %s the field reads %s', async (who, reads) => {
    mountScreen(React.createElement(SignsIn), { hub: { 'addonSettings.getScopedSettings': SCHEMA }, abovePersonScope: true })
    await screen.findByLabelText('Name')
    await signIn('first')
    type('Name', 'beta')
    await signIn(who)
    await waitFor(() => expect(input('Name').value).toBe(reads))
  })
})

describe('Save and Discard after the drawn fields changed', () => {
  const PAGES = { name: ['name'], host: ['host'] }

  it('Save clears only what it sent: an edit of a field not drawn is still there', async () => {
    mount(PAGES)
    await screen.findByLabelText('Name')
    type('Name', 'beta')
    page('host')
    type('Host', 'other.example')
    await save()
    await waitFor(() => expect(saveOffered()).toBe(false))
    page('name')
    expect(input('Name').value).toBe('beta')
    await save(2)
    expect(patches()).toEqual([{ host: 'other.example' }, { name: 'beta' }])
  })

  it('Discard clears only the drawn fields', async () => {
    mount(PAGES)
    await screen.findByLabelText('Name')
    type('Name', 'beta')
    page('host')
    type('Host', 'other.example')
    press('Discard')
    expect(input('Host').value).toBe('h.example')
    page('name')
    expect(input('Name').value).toBe('beta')
  })

  it('a key edited again while the save ran stays a pending edit', async () => {
    const saving = held()
    mount({ all: ['name'] }, { 'addonSettings.updateScopedSettings': saving.handler })
    await screen.findByLabelText('Name')
    type('Name', 'beta')
    await save()
    type('Name', 'gamma')
    await saving.answer({ success: true })
    expect(input('Name').value).toBe('gamma')
    await save(2)
    expect(patches()[1]).toEqual({ name: 'gamma' })
  })

  it('what was typed, and not yet a value, survives the save of another field', async () => {
    const saving = held()
    mount({ all: ['name', 'jobs'] }, { 'addonSettings.updateScopedSettings': saving.handler })
    await screen.findByLabelText('Name')
    type('Name', 'beta')
    await save()
    type('Jobs', '99')
    await saving.answer({ success: true })
    expect(input('Jobs').value).toBe('99')
    expect(isOff(screen.getByRole('button', { name: 'Save' }))).toBe(true)
  })
})

describe('a number that stopped being valid', () => {
  it('leaves nothing of what was typed once it is not drawn: a valid beginning is not sent', async () => {
    mount({ jobs: ['jobs'], name: ['name'] })
    await screen.findByLabelText('Jobs')
    type('Jobs', '1')
    type('Jobs', '15')
    page('name')
    expect(saveOffered()).toBe(false)
    type('Name', 'beta')
    await save()
    expect(patches()).toEqual([{ name: 'beta' }])
  })

  it('goes back to the edit it had before this one began', async () => {
    mount({ jobs: ['jobs'], name: ['name'] })
    await screen.findByLabelText('Jobs')
    type('Jobs', '5')
    page('name')
    page('jobs')
    type('Jobs', '1')
    type('Jobs', '15')
    page('name')
    page('jobs')
    expect(input('Jobs').value).toBe('5')
    await save()
    expect(patches()).toEqual([{ jobs: 5 }])
  })

  it('does the same in a row of a list', async () => {
    mount({ list: ['list'], name: ['name'] })
    await screen.findByLabelText('Size')
    type('Size', '1')
    type('Size', '15')
    page('name')
    expect(saveOffered()).toBe(false)
    page('list')
    expect(input('Size').value).toBe('3')
  })
})

describe('an addon action while its row is drawn again', () => {
  it('a double press runs it once, and the row says it is running', async () => {
    const running = held()
    mount({ all: ['look'] }, { 'addons.custom': running.handler })
    await screen.findByRole('button', { name: /Look around/ })
    press(/Look around/)
    press(/Look around/)
    await screen.findByText('Running…')
    expect(actionCalls()).toBe(1)
    expect(isOff(screen.getByRole('button', { name: /Look around/ }))).toBe(true)
    await running.answer({})
    expect(await screen.findByText('Done')).toBeTruthy()
    expect(screen.queryByText('Running…')).toBeNull()
  })

  it.each(['Discard', 'a page switch'])('stays running after %s, and a second press runs nothing', async (how) => {
    const running = held()
    mount({ all: ['name', 'look'], other: ['name'] }, { 'addons.custom': running.handler })
    await screen.findByLabelText('Name')
    type('Name', 'beta')
    press(/Look around/)
    await screen.findByText('Running…')
    if (how === 'Discard') press('Discard')
    else {
      page('other')
      page('all')
    }
    expect(screen.getByText('Running…')).toBeTruthy()
    await act(async () => press(/Look around/))
    expect(actionCalls()).toBe(1)
    await running.answer({})
    expect(screen.queryByText('Running…')).toBeNull()
  })
})

const CHIP_STEP = 50

class FakeResizeObserver {
  constructor(private readonly cb: (entries: unknown[]) => void) {}
  observe(target: Element): void {
    this.cb([{ target }])
  }
  unobserve(): void {}
  disconnect(): void {}
}

describe('the clock of a time field', () => {
  it('offers every minute, and saves one off the five', async () => {
    mount({ all: ['at'] })
    await screen.findByRole('button', { name: /At.*23:55/ })
    press(/At.*23:55/)
    fireEvent.click(await screen.findByRole('button', { name: '59' }))
    press('Done')
    await save()
    expect(patches()).toEqual([{ at: '23:59' }])
  })

  it('opens with the chosen hour and minute in sight', async () => {
    const scrolled = vi.fn<(left: number | undefined) => void>()
    vi.stubGlobal('ResizeObserver', FakeResizeObserver)
    vi.spyOn(HTMLElement.prototype, 'offsetLeft', 'get').mockImplementation(function (this: HTMLElement) {
      const text = this.textContent ?? ''
      return /^\d\d$/.test(text) ? Number(text) * CHIP_STEP : 0
    })
    Object.defineProperty(HTMLElement.prototype, 'scroll', { configurable: true, value: (to: ScrollToOptions) => scrolled(to.left) })
    mount({ all: ['at'] })
    await screen.findByRole('button', { name: /At.*23:55/ })
    press(/At.*23:55/)
    await waitFor(() => expect(scrolled).toHaveBeenCalledWith(55 * CHIP_STEP - SPACING.lg))
    expect(scrolled).toHaveBeenCalledWith(23 * CHIP_STEP - SPACING.lg)
  })
})
