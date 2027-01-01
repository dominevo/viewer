/**
 * @vitest-environment jsdom
 *
 * SettingsSchemaForm over the real tree and the wire stub: Discard and Save put every cell back on the
 * served values (a cell keeps typed text of its own), an invalid number blocks Save, and a Save sends
 * only the keys that changed.
 */
import { CommandOutcomeUnknownError, HubNotConnectedError } from '@dominevo/sdk'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import React, { useState } from 'react'
import { Pressable, Text } from 'react-native'

import { hubCalls } from '../../testing/hub-stub.js'
import { resetStubConnection } from '../../testing/connection-stub.js'
import { mountScreen } from '../../testing/mount.js'
import { setTestPlatform } from '../../testing/platform-control.js'
import { SettingsSchemaForm } from '../kit-settings-form.js'

vi.mock('../../connection/ConnectionProvider.js', async () => (await import('../../testing/connection-stub.js')).connectionStubModule())

const VIEW = { $secret: 'secret://media/cluster/token', v: 1, set: true }
const SCHEMA = {
  sections: [
    {
      id: 'main',
      title: 'Main',
      fields: [
        { type: 'text', key: 'name', label: 'Name', value: 'alpha' },
        { type: 'number', key: 'rescan', label: 'Rescan', value: 60, min: 0, required: true },
        { type: 'number', key: 'retries', label: 'Retries', value: 3, min: 0 },
        { type: 'password', key: 'token', label: 'Token', value: VIEW },
      ],
    },
  ],
}

function mount(save: unknown = { success: true }): void {
  mountScreen(React.createElement(SettingsSchemaForm, { addonId: 'media-library', cap: 'media-library' }), {
    hub: { 'addonSettings.getScopedSettings': SCHEMA, 'addonSettings.updateScopedSettings': save },
  })
}
const input = (label: string): HTMLInputElement => screen.getByLabelText(label) as HTMLInputElement
const type = (label: string, value: string): void => {
  fireEvent.change(input(label), { target: { value } })
}
const ready = async (): Promise<void> => {
  await screen.findByLabelText('Rescan')
}
const button = (label: string): HTMLElement => screen.getByRole('button', { name: label })

beforeEach(resetStubConnection)
afterEach(cleanup)

describe('SettingsSchemaForm', () => {
  it.each([
    ['whose outcome is not known is not titled a failure', new CommandOutcomeUnknownError(), 'Outcome unknown', 'Connection lost: it is not known whether the command was carried out. Check before trying again.'],
    ['that was never sent is', new HubNotConnectedError(), 'The settings were not saved', 'Not connected: the command was not sent.'],
  ])('a save %s', async (_what, error, title, words) => {
    setTestPlatform('web')
    mount(() => {
      throw error
    })
    await ready()
    type('Name', 'beta')
    fireEvent.click(button('Save'))
    expect(await screen.findByText(title)).toBeTruthy()
    expect(screen.getByText(words)).toBeTruthy()
    setTestPlatform('ios')
  })

  it('shows the served value again after Discard, with no invalid message left', async () => {
    mount()
    await ready()
    type('Rescan', '-5')
    expect(screen.getAllByText('Enter a valid number').length).toBeGreaterThan(0)
    fireEvent.click(button('Discard'))
    await waitFor(() => expect(input('Rescan').value).toBe('60'))
    expect(screen.queryByText('Enter a valid number')).toBeNull()
  })

  it('blocks Save while a number is invalid', async () => {
    mount()
    await ready()
    type('Name', 'beta')
    type('Rescan', 'abc')
    expect(button('Save').getAttribute('aria-disabled')).toBe('true')
    type('Rescan', '90')
    expect(button('Save').getAttribute('aria-disabled')).not.toBe('true')
  })

  it('empties the secret box and says Set again after Discard', async () => {
    mount()
    await ready()
    type('Token', 'hunter2')
    expect(screen.getByText('Will be replaced on save')).toBeTruthy()
    fireEvent.click(button('Discard'))
    await waitFor(() => expect(input('Token').value).toBe(''))
    expect(screen.getByText('Set')).toBeTruthy()
  })

  it('carries no unsaved value from one node to another, nor from one addon to another', async () => {
    const at = (addonId: string, nodeId: string): React.ReactElement => React.createElement(SettingsSchemaForm, { addonId, cap: 'media-library', scope: 'node', nodeId })
    const pages = [at('media-library', 'hub'), at('media-library', 'garage'), at('other-addon', 'garage')]
    function Pages(): React.JSX.Element {
      const [page, setPage] = useState(0)
      return React.createElement(React.Fragment, null, React.createElement(Pressable, { accessibilityRole: 'button', onPress: () => setPage((n) => n + 1) }, React.createElement(Text, null, 'next')), pages[page])
    }
    mountScreen(React.createElement(Pages), { hub: { 'addonSettings.getScopedSettings': SCHEMA, 'addonSettings.updateScopedSettings': { success: true } } })
    for (const _other of pages.slice(1)) {
      await ready()
      type('Name', 'typed here')
      type('Token', 'typed secret')
      fireEvent.click(button('next'))
      await waitFor(() => expect(input('Name').value).toBe('alpha'))
      expect(input('Token').value).toBe('')
      expect(screen.queryByRole('button', { name: 'Save' })).toBeNull()
    }
  })

  it('saves only the changed keys; an emptied optional number is absent from the patch, never null', async () => {
    mount()
    await ready()
    type('Name', 'beta')
    type('Retries', '')
    fireEvent.click(button('Save'))
    await waitFor(() => expect(hubCalls().some((c) => c.kind === 'mutate')).toBe(true))
    const call = hubCalls().find((c) => c.kind === 'mutate')
    expect(call?.input).toEqual({
      addonId: 'media-library',
      cap: 'media-library',
      scope: 'cluster',
      patch: { name: 'beta' },
    })
  })

  it('refuses to empty a required number', async () => {
    mount()
    await ready()
    type('Rescan', '')
    expect(screen.getAllByText('Enter a valid number').length).toBeGreaterThan(0)
    expect(button('Save').getAttribute('aria-disabled')).toBe('true')
  })
})
