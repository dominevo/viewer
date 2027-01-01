/**
 * @vitest-environment jsdom
 *
 * The eye on a stored secret in SettingsSchemaForm (planning#1785, D789): asked on the press only, kept in the open
 * field only, masked again when the field stops being looked at or the person changes, never sent back.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import React, { useState } from 'react'
import { Pressable, Text } from 'react-native'
import { useQueryClient } from '@tanstack/react-query'

import { useServer } from '../../app/ServerProvider.js'
import { SheetModal } from '../../components/ui/SheetModal.js'
import { log } from '../../lib/logger.js'
import { emitAppState } from '../../testing/app-state-control.js'
import { resetStubConnection } from '../../testing/connection-stub.js'
import { setTestFocused } from '../../testing/focus-control.js'
import { hubCalls, setHubResponses, type HubResponses } from '../../testing/hub-stub.js'
import { mountScreen } from '../../testing/mount.js'
import { SettingsSchemaForm } from '../kit-settings-form.js'

vi.mock('../../connection/ConnectionProvider.js', async () => (await import('../../testing/connection-stub.js')).connectionStubModule())

const PLAIN = 'invented-value-4f2a'
const VIEW = { $secret: 'secret://media/cluster/token', v: 1, set: true }
const schema = (token: unknown): unknown => ({
  sections: [
    {
      id: 'main',
      title: 'Main',
      fields: [
        { type: 'text', key: 'name', label: 'Name', value: 'alpha' },
        { type: 'password', key: 'token', label: 'Token', value: token },
      ],
    },
  ],
})
const ADMIN = { id: 'u1', username: 'a', isAdmin: true }

interface Options {
  readonly token?: unknown
  readonly me?: unknown
  readonly reveal?: unknown
  readonly element?: React.ReactElement
  readonly abovePersonScope?: true
}
/** The answers the mounted hub gives, for a spec that changes one of them. */
let served: HubResponses = {}
const serve = (changed: HubResponses): void => setHubResponses({ ...served, ...changed })
const FORM = React.createElement(SettingsSchemaForm, { addonId: 'media-library', cap: 'media-library' })

async function mount({ token = VIEW, me = ADMIN, reveal = { value: PLAIN, version: 1 }, element = FORM, abovePersonScope }: Options = {}): Promise<void> {
  served = {
    'addonSettings.getScopedSettings': schema(token),
    'addonSettings.updateScopedSettings': { success: true },
    'auth.me': me,
    'keychainAdmin.reveal': reveal,
  }
  mountScreen(element, { hub: served, ...(abovePersonScope === true ? { abovePersonScope } : {}) })
  await screen.findByLabelText('Token')
  await waitFor(() => expect(hubCalls().some((call) => call.path === 'auth.me')).toBe(true))
  await act(async () => undefined)
}
const field = (): HTMLInputElement => screen.getByLabelText('Token') as HTMLInputElement
const type = (value: string): void => {
  fireEvent.change(field(), { target: { value } })
}
const press = async (name: string): Promise<void> => {
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name }))
  })
}
const reveals = (): readonly unknown[] => hubCalls().filter((call) => call.path === 'keychainAdmin.reveal').map((call) => call.input)
const sent = (): readonly unknown[] => hubCalls().filter((call) => call.path === 'addonSettings.updateScopedSettings').map((call) => (call.input as { patch: unknown }).patch)
const masked = (): void => {
  expect(field().value).toBe('')
  expect(field().type).toBe('password')
  expect(document.body.innerHTML).not.toContain(PLAIN)
}
function later(): { readonly answer: () => Promise<unknown>; readonly give: () => Promise<void> } {
  let resolve: (value: unknown) => void = () => undefined
  const promise = new Promise<unknown>((done) => {
    resolve = done
  })
  return {
    answer: () => promise,
    give: async () => {
      await act(async () => {
        resolve({ value: PLAIN, version: 1 })
      })
    },
  }
}

beforeEach(resetStubConnection)
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('the eye on a stored secret', () => {
  it('asks on the press only, shows the value, and masks and forgets it on the second press', async () => {
    await mount()
    masked()
    expect(reveals()).toEqual([])
    await press('Show')
    expect(reveals()).toEqual([{ ref: VIEW.$secret }])
    expect(field().value).toBe(PLAIN)
    expect(field().type).toBe('text')
    await press('Hide')
    masked()
    await press('Show')
    expect(reveals()).toHaveLength(2)
  })

  it('has no autofill and no correction, and is labelled by the field only', async () => {
    await mount()
    expect(field().getAttribute('autocomplete')).toBe('off')
    expect(field().getAttribute('autocorrect')).toBe('off')
    await press('Show')
    expect(field().getAttribute('aria-label')).toBe('Token')
  })

  it.each([
    ['a person who is not an administrator', { me: { id: 'u2', username: 'b', isAdmin: false } }],
    ['nothing stored', { token: null }],
    ['a stored value with no reference', { token: { $secret: null, v: 1, set: true, inline: true } }],
  ])('has no eye for %s', async (_what, options) => {
    await mount(options)
    expect(screen.queryByRole('button', { name: 'Show' })).toBeNull()
  })

  it('offers Clear where the stored value cannot be shown', async () => {
    await mount({ token: { $secret: null, v: 1, set: true, inline: true } })
    await press('Clear')
    await press('Save')
    expect(sent()).toEqual([{ token: { $secretClear: true } }])
  })

  it('leaves the stored value alone when the shown one is not changed', async () => {
    await mount()
    await press('Show')
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull()
    type(`${PLAIN}x`)
    type(PLAIN)
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull()
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'beta' } })
    await press('Save')
    expect(sent()).toEqual([{ name: 'beta' }])
  })

  it('replaces with what is typed, and clears when a shown value is emptied', async () => {
    await mount()
    type('another')
    expect(field().type).toBe('password')
    await press('Save')
    expect(sent()).toEqual([{ token: 'another' }])
    await press('Show')
    type('')
    expect(screen.getByText('Will be removed on save')).toBeTruthy()
    await press('Save')
    expect(sent()[1]).toEqual({ token: { $secretClear: true } })
  })

  it.each([
    ['the app leaves the front', () => emitAppState('background')],
    ['the page is left', () => setTestFocused(false)],
  ])('is masked when %s', async (_what, leave) => {
    await mount()
    await press('Show')
    act(() => leave())
    masked()
  })

  it.each([
    ['the app left the front', [() => emitAppState('background'), () => emitAppState('active')]],
    ['the page was left and shown again', [() => setTestFocused(false), () => setTestFocused(true)]],
  ])('throws away an answer that arrives after %s', async (_what, steps) => {
    const wait = later()
    await mount({ reveal: wait.answer })
    await press('Show')
    for (const step of steps) act(() => step())
    await wait.give()
    masked()
  })

  it('throws away an answer that arrives after the person typed', async () => {
    const wait = later()
    await mount({ reveal: wait.answer })
    await press('Show')
    type('mine')
    await wait.give()
    expect(field().value).toBe('mine')
    expect(field().type).toBe('password')
  })

  it('is masked when the sheet that holds it closes', async () => {
    function InSheet(): React.JSX.Element {
      const [open, setOpen] = useState(true)
      return React.createElement(
        React.Fragment,
        null,
        React.createElement(Pressable, { accessibilityRole: 'button', onPress: () => setOpen(false) }, React.createElement(Text, null, 'shut')),
        React.createElement(SheetModal, { visible: open, retain: true, onClose: () => setOpen(false), children: FORM }),
      )
    }
    await mount({ element: React.createElement(InSheet) })
    await press('Show')
    await press('shut')
    masked()
  })

  it('shows nothing of the person before after the session changes', async () => {
    const wait = later()
    let signIns = 0
    function SignsIn(): React.JSX.Element {
      const { save } = useServer()
      return React.createElement(
        React.Fragment,
        null,
        React.createElement(Pressable, { accessibilityRole: 'button', onPress: () => void save({ id: 'other', label: 'Other', serverUrl: 'http://other.test' }, { token: `another-token-${(signIns += 1)}`, refreshToken: null }) }, React.createElement(Text, null, 'switch')),
        FORM,
      )
    }
    await mount({ reveal: wait.answer, element: React.createElement(SignsIn), abovePersonScope: true })
    type('draft of the first')
    await press('switch')
    await waitFor(() => expect(field().value).toBe(''))
    await screen.findByRole('button', { name: 'Show' })
    await press('Show')
    expect(reveals()).toHaveLength(1)
    await press('switch')
    await wait.give()
    await waitFor(() => expect(document.body.innerHTML).not.toContain(PLAIN))
  })

  /** The form, and a button that makes it read its stored view again. */
  function Refetches(): React.JSX.Element {
    const client = useQueryClient()
    return React.createElement(
      React.Fragment,
      null,
      React.createElement(Pressable, { accessibilityRole: 'button', onPress: () => void client.invalidateQueries({ queryKey: ['plugin', 'kit-settings-form'] }) }, React.createElement(Text, null, 'read again')),
      FORM,
    )
  }
  const OTHER = { ...VIEW, $secret: 'secret://media/cluster/other' }
  const forbidden = (): never => {
    throw Object.assign(new Error('nope'), { data: { code: 'FORBIDDEN' } })
  }

  it.each(['shown', 'refused', 'asked for'])('forgets a value that was %s when the reference changes, also when it comes back', async (state) => {
    const wait = later()
    await mount({ reveal: state === 'shown' ? { value: PLAIN, version: 1 } : state === 'refused' ? forbidden : wait.answer, element: React.createElement(Refetches) })
    const readAgain = async (token: unknown): Promise<void> => {
      serve({ 'addonSettings.getScopedSettings': schema(token) })
      const reads = (): number => hubCalls().filter((call) => call.path === 'addonSettings.getScopedSettings').length
      const before = reads()
      await press('read again')
      await waitFor(() => expect(reads()).toBeGreaterThan(before))
      await act(async () => new Promise((resolve) => setTimeout(resolve, 10)))
    }
    await press('Show')
    await readAgain(OTHER)
    masked()
    await readAgain(VIEW)
    if (state === 'asked for') await wait.give()
    masked()
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.getByRole('button', { name: 'Show' })).toBeTruthy()
    expect(reveals()).toHaveLength(1)
  })

  it('is masked after a Save, which reads the stored view again', async () => {
    await mount()
    await press('Show')
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'beta' } })
    await press('Save')
    expect(sent()).toEqual([{ name: 'beta' }])
    masked()
  })

  it('keeps what is typed in the secret box through a Save that did not send it', async () => {
    await mount()
    const wait = later()
    serve({ 'addonSettings.updateScopedSettings': wait.answer })
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'beta' } })
    await press('Save')
    type('typed meanwhile')
    await wait.give()
    expect(field().value).toBe('typed meanwhile')
  })

  it('says a refusal next to the eye, and neither says nor logs the value', async () => {
    const warn = vi.spyOn(log, 'warn')
    await mount({
      reveal: () => {
        throw Object.assign(new Error(`nope ${PLAIN}`), { data: { code: 'FORBIDDEN' } })
      },
    })
    await press('Show')
    expect(screen.getByRole('alert').textContent).toBe('Only an administrator can see this value.')
    masked()
    expect(JSON.stringify(warn.mock.calls)).not.toContain(PLAIN)
  })
})
