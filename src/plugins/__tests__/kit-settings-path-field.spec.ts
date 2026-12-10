/**
 * @vitest-environment jsdom
 *
 * A `node-path` settings field over the real tree and the wire stub (planning#1111): the folder is
 * chosen in the folder sheet, browsed through `filesystem-browse` on the field's node, and written
 * only by Save.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import React from 'react'

import { hubCalls } from '../../testing/hub-stub.js'
import { resetStubConnection } from '../../testing/connection-stub.js'
import { mountScreen } from '../../testing/mount.js'
import { SettingsSchemaForm } from '../kit-settings-form.js'

vi.mock('../../connection/ConnectionProvider.js', async () => (await import('../../testing/connection-stub.js')).connectionStubModule())

const SCHEMA = {
  sections: [
    {
      id: 'folders',
      title: 'Folders',
      fields: [
        { type: 'node-path', key: 'seriesPathTo', label: 'Path on this hub', node: { kind: 'hub' }, list: false, pick: 'directory', value: '' },
        { type: 'node-path', key: 'folderRoots', label: 'Folders to walk', node: { kind: 'hub' }, list: true, listStorage: 'lines', pick: 'directory', value: '/mnt/a b\n/mnt/c' },
      ],
    },
  ],
}

const TREE: Readonly<Record<string, readonly string[]>> = {
  '/mnt': ['media', 'backup'],
  '/mnt/media': ['series'],
  '/mnt/media/series': [],
  '/mnt/backup': [],
}

function browse(input: unknown): unknown {
  const path = typeof input === 'object' && input !== null && 'path' in input && typeof input.path === 'string' ? input.path : ''
  const names = TREE[path]
  if (names === undefined) throw new Error(`ENOENT: ${path}`)
  return { path, entries: names.map((name) => ({ name, path: `${path}/${name}` })), freeBytes: 1, totalBytes: 2 }
}

function mount(hub: Readonly<Record<string, unknown>> = {}): void {
  mountScreen(React.createElement(SettingsSchemaForm, { addonId: 'media-library', cap: 'media-library' }), {
    hub: {
      'addonSettings.getScopedSettings': SCHEMA,
      'addonSettings.updateScopedSettings': { success: true },
      'filesystemBrowse.listAllowedRoots': ['/mnt'],
      'filesystemBrowse.browse': browse,
      ...hub,
    },
  })
}
const button = (label: string): HTMLElement => screen.getByRole('button', { name: label })
const row = (label: string): HTMLElement => screen.getByRole('menuitem', { name: label })
const mutations = (): number => hubCalls().filter((c) => c.kind === 'mutate').length

beforeEach(resetStubConnection)
afterEach(cleanup)

describe('SettingsSchemaForm: a node-path field', () => {
  it('shows the stored folders and offers no text box to type a path into', async () => {
    mount()
    await screen.findByText('Path on this hub')
    expect(screen.getByText('No folder chosen')).toBeTruthy()
    expect(screen.getByText('/mnt/a b')).toBeTruthy()
    expect(screen.getByText('/mnt/c')).toBeTruthy()
    expect(screen.queryAllByRole('textbox')).toHaveLength(0)
  })

  it('browses the hub from its only root, and a chosen folder is written by Save alone', async () => {
    mount()
    fireEvent.click(await screen.findByRole('button', { name: 'Choose folder' }))
    fireEvent.click(await screen.findByRole('menuitem', { name: 'media' }))
    fireEvent.click(await screen.findByRole('menuitem', { name: 'series' }))
    await screen.findByText('No folders here')
    fireEvent.click(button('Choose this folder'))
    await screen.findByText('/mnt/media/series')
    expect(mutations()).toBe(0)
    expect(hubCalls().filter((c) => c.path === 'filesystemBrowse.browse').map((c) => c.input)).toEqual([
      { nodeId: 'hub', path: '/mnt' },
      { nodeId: 'hub', path: '/mnt/media' },
      { nodeId: 'hub', path: '/mnt/media/series' },
    ])
    fireEvent.click(button('Save'))
    await waitFor(() => expect(mutations()).toBe(1))
    expect(hubCalls().find((c) => c.kind === 'mutate')?.input).toMatchObject({ patch: { seriesPathTo: '/mnt/media/series' } })
  })

  it('".." leads up and is absent at the only root, where the folder can still be chosen', async () => {
    mount()
    fireEvent.click(await screen.findByRole('button', { name: 'Choose folder' }))
    await screen.findByRole('menuitem', { name: 'media' })
    expect(screen.queryByRole('menuitem', { name: '..' })).toBeNull()
    fireEvent.click(row('media'))
    fireEvent.click(await screen.findByRole('menuitem', { name: '..' }))
    await screen.findByRole('menuitem', { name: 'backup' })
    expect(screen.queryByRole('menuitem', { name: '..' })).toBeNull()
  })

  it('adds a folder to a list and removes one, keeping the one-path-per-line shape', async () => {
    mount()
    fireEvent.click(await screen.findByRole('button', { name: 'Add folder' }))
    fireEvent.click(await screen.findByRole('menuitem', { name: 'backup' }))
    await screen.findByText('No folders here')
    fireEvent.click(button('Choose this folder'))
    await screen.findByText('/mnt/backup')
    fireEvent.click(button('Remove /mnt/c'))
    fireEvent.click(button('Save'))
    await waitFor(() => expect(mutations()).toBe(1))
    expect(hubCalls().find((c) => c.kind === 'mutate')?.input).toMatchObject({ patch: { folderRoots: '/mnt/a b\n/mnt/backup' } })
  })

  it('a folder that does not open keeps the sheet where it was and says so', async () => {
    mount({ 'filesystemBrowse.browse': (input: unknown) => browse(typeof input === 'object' && input !== null && 'path' in input && input.path === '/mnt/media' ? { path: '/gone' } : input) })
    fireEvent.click(await screen.findByRole('button', { name: 'Choose folder' }))
    fireEvent.click(await screen.findByRole('menuitem', { name: 'media' }))
    await screen.findByText('This folder could not be opened.')
    expect(row('backup')).toBeTruthy()
  })

  it('says so when the hub cannot be browsed, and chooses nothing', async () => {
    mount({ 'filesystemBrowse.listAllowedRoots': null, 'filesystemBrowse.browse': null })
    fireEvent.click(await screen.findByRole('button', { name: 'Choose folder' }))
    await screen.findByText('Folders cannot be browsed on this hub.')
    expect(button('Choose this folder').getAttribute('aria-disabled')).toBe('true')
  })
})
