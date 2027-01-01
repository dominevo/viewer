/**
 * @vitest-environment jsdom
 *
 * SettingsSchemaForm as the app's settings rows (planning#1785): `fieldKeys` beside `sectionIds`, a time picked
 * rather than typed, an addon action run from its row, and what the text and choice rows keep.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import React, { useState } from 'react'
import { Pressable, Text } from 'react-native'

import { log } from '../../lib/logger.js'
import { hubCalls, type HubResponses } from '../../testing/hub-stub.js'
import { resetStubConnection } from '../../testing/connection-stub.js'
import { mountScreen } from '../../testing/mount.js'
import { SettingsSchemaForm, type SettingsSchemaFormProps } from '../kit-settings-form.js'

vi.mock('../../connection/ConnectionProvider.js', async () => (await import('../../testing/connection-stub.js')).connectionStubModule())

const CLOCK = '^([01]\\d|2[0-3]):[0-5]\\d$'
const SCHEMA = {
  sections: [
    {
      id: 'one',
      title: 'First part',
      fields: [
        { type: 'boolean', key: 'enabled', label: 'Enabled', value: false },
        { type: 'text', key: 'name', label: 'Name', value: 'alpha' },
        { type: 'text', key: 'detail', label: 'Detail', value: 'kept', showWhen: { field: 'enabled', equals: true } },
        { type: 'select', key: 'rescan', label: 'Rescan', description: 'How often folders are read', value: 'h', options: [{ value: 'h', label: 'Hourly' }] },
      ],
    },
    {
      id: 'two',
      title: 'Second part',
      fields: [
        { type: 'text', key: 'from', label: 'From', value: '01:00', placeholder: 'HH:MM', pattern: CLOCK },
        { type: 'text', key: 'until', label: 'Until', value: '07:00', pattern: CLOCK, required: true },
        { type: 'text', key: 'host', label: 'Host', value: 'h.example' },
      ],
    },
  ],
}
const ACTIONS = {
  sections: [
    {
      id: 'import',
      title: 'Import',
      fields: [
        { type: 'text', key: 'url', label: 'Url', value: 'u1' },
        { type: 'text', key: 'report', label: 'Report', value: '' },
        { type: 'addon-action-button', key: 'look', addonId: 'media-library', action: 'look', label: 'See what would be imported', buttonLabel: 'Preview', paramsFromForm: { address: 'url' }, paramsStatic: { dry: true }, successMessage: '{message}', assignResult: { report: 'message' } },
        { type: 'addon-action-button', key: 'run', addonId: 'media-library', action: 'run', label: 'Import now', buttonLabel: 'Import', confirmMessage: 'Import it all?' },
        { type: 'addon-action-button', key: 'wipe', addonId: 'media-library', action: 'wipe', label: 'Wipe', buttonLabel: 'Wipe it', variant: 'danger' },
        { type: 'addon-action-button', key: 'send', addonId: 'media-library', action: 'send', label: 'Send code', buttonLabel: 'Send', prompt: { param: 'code', title: 'Which code?' } },
        { type: 'device-action-button', key: 'device', action: 'x', label: 'Device thing', buttonLabel: 'Go' },
      ],
    },
  ],
}

type Props = Omit<SettingsSchemaFormProps, 'addonId' | 'cap'>
function mount(schema: object, props: Props = {}, hub: HubResponses = {}): void {
  mountScreen(React.createElement(SettingsSchemaForm, { addonId: 'media-library', cap: 'media-library', ...props }), {
    hub: { 'addonSettings.getScopedSettings': schema, 'addonSettings.updateScopedSettings': { success: true }, ...hub },
  })
}
const input = (label: string): HTMLInputElement => screen.getByLabelText(label) as HTMLInputElement
const type = (label: string, value: string): void => {
  fireEvent.change(input(label), { target: { value } })
}
const press = (name: string | RegExp): void => {
  fireEvent.click(screen.getByRole('button', { name }))
}
const mutations = () => hubCalls().filter((call) => call.kind === 'mutate')
const patches = () => mutations().map((call) => (call.input as { patch: unknown }).patch)
const saveSent = async (): Promise<void> => {
  press('Save')
  await waitFor(() => expect(mutations()).toHaveLength(1))
}

beforeEach(resetStubConnection)
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('SettingsSchemaForm: fieldKeys', () => {
  it('draws a field only when its section and its key pass, and no empty section', async () => {
    mount(SCHEMA, { sectionIds: ['one'], fieldKeys: ['name', 'host'] })
    await screen.findByLabelText('Name')
    expect(screen.queryByText('Enabled')).toBeNull()
    expect(screen.queryByLabelText('Host')).toBeNull()
    expect(screen.queryByText('Second part')).toBeNull()
  })

  it('leaves out a section none of whose fields is picked', async () => {
    mount(SCHEMA, { fieldKeys: ['host'] })
    await screen.findByLabelText('Host')
    expect(screen.queryByText('First part')).toBeNull()
  })

  it('sends only what is drawn: a change made on a field that is no longer drawn stays out of the patch', async () => {
    function Pages(): React.JSX.Element {
      const [page, setPage] = useState('name')
      return React.createElement(
        React.Fragment,
        null,
        React.createElement(Pressable, { accessibilityRole: 'button', onPress: () => setPage('host') }, React.createElement(Text, null, 'next page')),
        React.createElement(SettingsSchemaForm, { addonId: 'media-library', cap: 'media-library', fieldKeys: [page] }),
      )
    }
    mountScreen(React.createElement(Pages), { hub: { 'addonSettings.getScopedSettings': SCHEMA, 'addonSettings.updateScopedSettings': { success: true } } })
    await screen.findByLabelText('Name')
    type('Name', 'beta')
    press('next page')
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull()
    type('Host', 'other.example')
    await saveSent()
    expect(patches()).toEqual([{ host: 'other.example' }])
  })

  it('a show-if on a field that is not drawn follows the stored value', async () => {
    const stored = { sections: [{ id: 'one', title: 'One', fields: SCHEMA.sections[0]!.fields.map((field) => (field.key === 'enabled' ? { ...field, value: true } : field)) }] }
    mount(stored, { fieldKeys: ['detail'] })
    await screen.findByLabelText('Detail')
  })

  it('keeps it hidden when the stored value does not ask for it', async () => {
    mount(SCHEMA, { fieldKeys: ['detail', 'name'] })
    await screen.findByLabelText('Name')
    expect(screen.queryByLabelText('Detail')).toBeNull()
  })

  it('draws nothing for a key the schema does not have, and says so once', async () => {
    const warn = vi.spyOn(log, 'warn')
    mount(SCHEMA, { fieldKeys: ['name', 'nope'] })
    await screen.findByLabelText('Name')
    type('Name', 'beta')
    type('Name', 'gamma')
    const said = warn.mock.calls.filter((call) => call[1] === 'unknown field key')
    expect(said).toHaveLength(1)
    expect(said[0]?.[2]).toMatchObject({ keys: ['nope'] })
  })
})

describe('SettingsSchemaForm: an unknown key asked for on every render', () => {
  it('is still said once', async () => {
    const warn = vi.spyOn(log, 'warn')
    function Pages(): React.JSX.Element {
      const [count, setCount] = useState(0)
      return React.createElement(
        React.Fragment,
        null,
        React.createElement(Pressable, { accessibilityRole: 'button', onPress: () => setCount(count + 1) }, React.createElement(Text, null, 'again')),
        React.createElement(SettingsSchemaForm, { addonId: 'media-library', cap: 'media-library', fieldKeys: ['name', 'absent'] }),
      )
    }
    mountScreen(React.createElement(Pages), { hub: { 'addonSettings.getScopedSettings': SCHEMA } })
    await screen.findByLabelText('Name')
    press('again')
    press('again')
    expect(warn.mock.calls.filter((call) => call[1] === 'unknown field key')).toHaveLength(1)
  })
})

describe('SettingsSchemaForm: a number that leaves the screen', () => {
  it('no longer blocks Save', async () => {
    const schema = { sections: [{ id: 'n', title: 'N', fields: [{ type: 'number', key: 'jobs', label: 'Jobs', value: 1, min: 1 }, { type: 'text', key: 'name', label: 'Name', value: 'a' }] }] }
    function Pages(): React.JSX.Element {
      const [page, setPage] = useState('jobs')
      return React.createElement(
        React.Fragment,
        null,
        React.createElement(Pressable, { accessibilityRole: 'button', onPress: () => setPage('name') }, React.createElement(Text, null, 'next page')),
        React.createElement(SettingsSchemaForm, { addonId: 'media-library', cap: 'media-library', fieldKeys: [page] }),
      )
    }
    mountScreen(React.createElement(Pages), { hub: { 'addonSettings.getScopedSettings': schema } })
    await screen.findByLabelText('Jobs')
    type('Jobs', '0')
    expect(screen.getByRole('button', { name: 'Save' }).getAttribute('aria-disabled')).toBe('true')
    press('next page')
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Save' })).toBeNull())
  })
})

describe('SettingsSchemaForm: a time of day', () => {
  it('is a row with the value, picked in a sheet, saved as HH:MM', async () => {
    mount(SCHEMA, { fieldKeys: ['from'] })
    await screen.findByRole('button', { name: /From.*01:00/ })
    expect(screen.queryByLabelText('From')).toBeNull()
    press(/From.*01:00/)
    // The hour strip comes first; the minute strip has a 23 of its own.
    fireEvent.click((await screen.findAllByRole('button', { name: '23' }))[0]!)
    fireEvent.click(screen.getByRole('button', { name: '30' }))
    press('Done')
    await screen.findByRole('button', { name: /From.*23:30/ })
    expect(mutations()).toEqual([])
    await saveSent()
    expect(patches()).toEqual([{ from: '23:30' }])
  })

  it('can be emptied when the field is not required, and not when it is', async () => {
    mount(SCHEMA, { fieldKeys: ['from', 'until'] })
    await screen.findByRole('button', { name: /Until.*07:00/ })
    press(/Until.*07:00/)
    await screen.findByRole('button', { name: 'Done' })
    expect(screen.queryByRole('button', { name: 'Remove the time' })).toBeNull()
    press('Done')
    press(/From.*01:00/)
    fireEvent.click(await screen.findByRole('button', { name: 'Remove the time' }))
    await saveSent()
    expect(patches()).toEqual([{ from: '' }])
  })
})

describe('SettingsSchemaForm: rows', () => {
  it('a choice says its description under the label', async () => {
    mount(SCHEMA, { fieldKeys: ['rescan'] })
    await screen.findByText('How often folders are read')
  })

  it('a text box does not capitalise what is typed', async () => {
    mount(SCHEMA, { fieldKeys: ['host'] })
    expect((await screen.findByLabelText('Host')).getAttribute('autocapitalize')).toBe('none')
  })
})

describe('SettingsSchemaForm: an addon action', () => {
  const calls = () => mutations().filter((call) => call.path === 'addons.custom')

  it('runs with its params from the draft, reads the result as text and fills the assigned field', async () => {
    mount(ACTIONS, {}, { 'addons.custom': { message: 'Three titles would be imported' } })
    await screen.findByLabelText('Url')
    type('Url', 'u2')
    press(/See what would be imported/)
    expect(await screen.findByText('Three titles would be imported')).toBeTruthy()
    expect(calls().map((call) => call.input)).toEqual([{ addonId: 'media-library', action: 'look', input: { dry: true, address: 'u2' } }])
    expect(input('Report').value).toBe('Three titles would be imported')
  })

  it('does not assign a field that is not drawn', async () => {
    mount(ACTIONS, { fieldKeys: ['look', 'url'] }, { 'addons.custom': { message: 'done it' } })
    await screen.findByLabelText('Url')
    press(/See what would be imported/)
    await screen.findByText('done it')
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull()
  })

  it('does not keep a result for a field it did not draw: nothing is waiting when that field shows up', async () => {
    function Pages(): React.JSX.Element {
      const [keys, setKeys] = useState(['look', 'url'])
      return React.createElement(
        React.Fragment,
        null,
        React.createElement(Pressable, { accessibilityRole: 'button', onPress: () => setKeys(['report']) }, React.createElement(Text, null, 'next page')),
        React.createElement(SettingsSchemaForm, { addonId: 'media-library', cap: 'media-library', fieldKeys: keys }),
      )
    }
    mountScreen(React.createElement(Pages), { hub: { 'addonSettings.getScopedSettings': ACTIONS, 'addons.custom': { message: 'done it' } } })
    await screen.findByLabelText('Url')
    press(/See what would be imported/)
    await screen.findByText('done it')
    press('next page')
    expect(input('Report').value).toBe('')
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull()
  })

  it('asks first when the schema says so, and a refusal runs nothing', async () => {
    mount(ACTIONS, {}, { 'addons.custom': {} })
    await screen.findByLabelText('Url')
    press(/Import now/)
    await screen.findByText('Import it all?')
    fireEvent.click(screen.getByText('Cancel'))
    await waitFor(() => expect(screen.queryByText('Import it all?')).toBeNull())
    expect(calls()).toEqual([])
    press(/Import now/)
    await screen.findByText('Import it all?')
    press('Import')
    expect(await screen.findByText('Done')).toBeTruthy()
    expect(calls()).toHaveLength(1)
  })

  it('asks before a destructive action even without words of its own', async () => {
    mount(ACTIONS, {}, { 'addons.custom': {} })
    await screen.findByLabelText('Url')
    press(/Wipe/)
    fireEvent.click(await screen.findByText('Cancel'))
    await waitFor(() => expect(screen.queryByText('Cancel')).toBeNull())
    expect(calls()).toEqual([])
  })

  it('sends what the prompt asked for', async () => {
    mount(ACTIONS, {}, { 'addons.custom': {} })
    await screen.findByLabelText('Url')
    press(/Send code/)
    await screen.findByText('Which code?')
    const boxes = document.querySelectorAll('input')
    fireEvent.change(boxes[boxes.length - 1] as HTMLInputElement, { target: { value: '42' } })
    press('Confirm')
    await waitFor(() => expect(calls()).toHaveLength(1))
    expect(calls()[0]?.input).toMatchObject({ input: { code: '42' } })
  })

  it('reads a failure as text', async () => {
    mount(ACTIONS, {}, {
      'addons.custom': () => {
        throw new Error('The service answered 401')
      },
    })
    await screen.findByLabelText('Url')
    press(/See what would be imported/)
    expect(await screen.findByText('The service answered 401')).toBeTruthy()
  })

  it('leaves a device action to the admin UI', async () => {
    mount(ACTIONS)
    await screen.findByLabelText('Url')
    expect(screen.getByText('Edit in the admin UI')).toBeTruthy()
    expect(screen.queryByRole('button', { name: /Device thing/ })).toBeNull()
  })
})
