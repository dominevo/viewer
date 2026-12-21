/**
 * @vitest-environment jsdom
 *
 * A `node-path` settings field over the real tree and the wire stub (planning#1111): the folder is
 * chosen in the folder sheet, browsed through `filesystem-browse` on the field's node, and written
 * only by Save.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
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
  '/': ['mnt', 'recordings'],
  '/recordings': [],
  '/mnt': ['media', 'backup'],
  '/mnt/media': ['series'],
  '/mnt/media/series': [],
  '/mnt/backup': [],
}

function browse(input: unknown): unknown {
  const path = typeof input === 'object' && input !== null && 'path' in input && typeof input.path === 'string' ? input.path : ''
  const names = TREE[path]
  if (names === undefined) throw new Error(`ENOENT: ${path}`)
  return { path, entries: names.map((name) => ({ name, path: `${path === '/' ? '' : path}/${name}` })), freeBytes: 1, totalBytes: 2 }
}

const SETTINGS = { 'addonSettings.getScopedSettings': SCHEMA, 'addonSettings.updateScopedSettings': { success: true } }
const BROWSING = { 'filesystemBrowse.listAllowedRoots': ['/mnt'], 'filesystemBrowse.browse': browse }

function mount(hub: Readonly<Record<string, unknown>> = {}, browsing: Readonly<Record<string, unknown>> = BROWSING): void {
  mountScreen(React.createElement(SettingsSchemaForm, { addonId: 'media-library', cap: 'media-library' }), { hub: { ...SETTINGS, ...browsing, ...hub } })
}
const button = (label: string): HTMLElement => screen.getByRole('button', { name: label })
const row = (label: string): HTMLElement => screen.getByRole('menuitem', { name: label })
/**
 * A press on a react-native-web Pressable reads its `disabled` / `onPress` from a config that the
 * component re-applies in a PASSIVE effect. A render caused by a settled read (`busy` falling) is
 * in the DOM before that effect runs, so a click straight after `findBy*` can still meet the
 * previous config (a "Choose this folder" that is still disabled, a stale handler) on a loaded
 * machine. Flushing the pending effects first makes the click see what the user would see.
 */
async function press(target: HTMLElement): Promise<void> {
  await act(async () => undefined)
  fireEvent.click(target)
}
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

  it('browses the hub from the top of its disk, reaches a folder outside the allowed roots, and Save alone writes it', async () => {
    mount()
    await press(await screen.findByRole('button', { name: 'Choose folder' }))
    await press(await screen.findByRole('menuitem', { name: 'recordings' }))
    await screen.findByText('No folders here')
    await press(button('Choose this folder'))
    await screen.findByText('/recordings')
    expect(mutations()).toBe(0)
    expect(hubCalls().filter((c) => c.path === 'filesystemBrowse.browse').map((c) => c.input).slice(-2)).toEqual([
      { nodeId: 'hub', path: '/' },
      { nodeId: 'hub', path: '/recordings' },
    ])
    await press(button('Save'))
    await waitFor(() => expect(mutations()).toBe(1))
    expect(hubCalls().find((c) => c.kind === 'mutate')?.input).toMatchObject({ patch: { seriesPathTo: '/recordings' } })
  })

  it('a chosen single folder can be cleared again', async () => {
    mount({ 'addonSettings.getScopedSettings': { sections: [{ id: 'f', title: 'F', fields: [{ type: 'node-path', key: 'seriesPathTo', label: 'Path on this hub', node: { kind: 'hub' }, list: false, value: '/mnt/media' }] }] } })
    await press(await screen.findByRole('button', { name: 'Remove /mnt/media' }))
    await screen.findByText('No folder chosen')
    await press(button('Save'))
    await waitFor(() => expect(mutations()).toBe(1))
    expect(hubCalls().find((c) => c.kind === 'mutate')?.input).toMatchObject({ patch: { seriesPathTo: '' } })
  })

  it('".." leads up and is absent at the top, where the folder can still be chosen', async () => {
    mount()
    await press(await screen.findByRole('button', { name: 'Choose folder' }))
    await screen.findByRole('menuitem', { name: 'mnt' })
    expect(screen.queryByRole('menuitem', { name: '..' })).toBeNull()
    await press(row('mnt'))
    await press(await screen.findByRole('menuitem', { name: '..' }))
    await screen.findByRole('menuitem', { name: 'recordings' })
    expect(screen.queryByRole('menuitem', { name: '..' })).toBeNull()
  })

  it('adds a folder to a list and removes one, keeping the one-path-per-line shape', async () => {
    mount()
    await press(await screen.findByRole('button', { name: 'Add folder' }))
    await press(await screen.findByRole('menuitem', { name: 'mnt' }))
    await press(await screen.findByRole('menuitem', { name: 'backup' }))
    await screen.findByText('No folders here')
    await press(button('Choose this folder'))
    await screen.findByText('/mnt/backup')
    await press(button('Remove /mnt/c'))
    await press(button('Save'))
    await waitFor(() => expect(mutations()).toBe(1))
    expect(hubCalls().find((c) => c.kind === 'mutate')?.input).toMatchObject({ patch: { folderRoots: '/mnt/a b\n/mnt/backup' } })
  })

  it('adding a folder the list already has changes nothing: no Save is offered', async () => {
    // The stored text has a blank line a rewrite would drop; choosing an existing folder must leave it alone.
    const fields = [{ type: 'node-path', key: 'folderRoots', label: 'Folders to walk', node: { kind: 'hub' }, list: true, listStorage: 'lines', value: '/mnt\n\n/recordings\n' }]
    mount({ 'addonSettings.getScopedSettings': { sections: [{ id: 'f', title: 'F', fields }] } })
    await press(await screen.findByRole('button', { name: 'Add folder' }))
    await press(await screen.findByRole('menuitem', { name: 'recordings' }))
    await screen.findByText('No folders here')
    await press(button('Choose this folder'))
    await waitFor(() => expect(screen.queryByText('Choose this folder')).toBeNull())
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull()
  })

  it('a folder that does not open keeps the sheet where it was and says so', async () => {
    mount({ 'filesystemBrowse.browse': (input: unknown) => browse(typeof input === 'object' && input !== null && 'path' in input && input.path === '/mnt/media' ? { path: '/gone' } : input) })
    await press(await screen.findByRole('button', { name: 'Choose folder' }))
    await press(await screen.findByRole('menuitem', { name: 'mnt' }))
    await press(await screen.findByRole('menuitem', { name: 'media' }))
    await screen.findByText('This folder could not be opened.')
    expect(row('backup')).toBeTruthy()
  })

  it('a hub without folder browsing (the calls THROW not-found) gives a typed field instead, written by Save', async () => {
    mount({}, {})
    const boxes = await screen.findAllByRole('textbox')
    expect(boxes).toHaveLength(2)
    expect(screen.queryByRole('button', { name: 'Choose folder' })).toBeNull()
    const single = boxes[0]
    if (single === undefined) throw new Error('no typed field')
    fireEvent.change(single, { target: { value: '/data/series' } })
    await press(button('Save'))
    await waitFor(() => expect(mutations()).toBe(1))
    expect(hubCalls().find((c) => c.kind === 'mutate')?.input).toMatchObject({ patch: { seriesPathTo: '/data/series' } })
  })

  it('a session the hub refuses (FORBIDDEN) gets the typed field too', async () => {
    const refuse = (): never => { throw Object.assign(new Error('admin only'), { data: { code: 'FORBIDDEN' } }) }
    mount({}, { 'filesystemBrowse.listAllowedRoots': refuse, 'filesystemBrowse.browse': refuse })
    expect(await screen.findAllByRole('textbox')).toHaveLength(2)
  })

  it('a node that merely fails to answer keeps the picker: only an answered "no" is typed', async () => {
    const down = (): never => { throw new Error('node offline') }
    mount({}, { 'filesystemBrowse.listAllowedRoots': down, 'filesystemBrowse.browse': down })
    await screen.findByRole('button', { name: 'Choose folder' })
    await waitFor(() => expect(hubCalls().some((c) => c.path === 'filesystemBrowse.listAllowedRoots')).toBe(true))
    expect(screen.queryAllByRole('textbox')).toHaveLength(0)
  })

  describe('the node the sheet browses', () => {
    const browsed = (): readonly unknown[] => hubCalls().filter((c) => c.path === 'filesystemBrowse.browse').map((c) => c.input)
    const schemaOf = (fields: readonly unknown[]): Readonly<Record<string, unknown>> => ({ 'addonSettings.getScopedSettings': { sections: [{ id: 'f', title: 'F', fields }] } })
    const PATH = { type: 'node-path', key: 'target', label: 'Target folder', node: { kind: 'field', key: 'nodeId' }, list: false, value: '' }

    it('is the node a node-select sibling holds, never the hub', async () => {
      mount(schemaOf([{ type: 'node-select', key: 'nodeId', label: 'Node', value: 'agent-7' }, PATH]))
      await press(await screen.findByRole('button', { name: 'Choose folder' }))
      await screen.findByRole('menuitem', { name: 'recordings' })
      expect(browsed().length).toBeGreaterThan(0)
      expect(browsed().every((input) => typeof input === 'object' && input !== null && 'nodeId' in input && input.nodeId === 'agent-7')).toBe(true)
    })

    it('follows a sibling changed in the draft', async () => {
      mount(schemaOf([{ type: 'text', key: 'nodeId', label: 'Node', value: 'agent-7' }, PATH]))
      fireEvent.change(await screen.findByRole('textbox'), { target: { value: 'agent-9' } })
      await press(screen.getByRole('button', { name: 'Choose folder' }))
      await screen.findByRole('menuitem', { name: 'recordings' })
      expect(browsed().at(-1)).toEqual({ nodeId: 'agent-9', path: '/' })
    })

    it('reads the sibling of its own row inside a list of rows', async () => {
      mount(schemaOf([{ type: 'editable-array', key: 'targets', label: 'Targets', itemFields: [{ type: 'text', key: 'nodeId', label: 'Node' }, PATH], value: [{ nodeId: 'agent-3', target: '' }] }]))
      await press(await screen.findByRole('button', { name: 'Choose folder' }))
      await screen.findByRole('menuitem', { name: 'recordings' })
      expect(browsed().at(-1)).toEqual({ nodeId: 'agent-3', path: '/' })
    })
  })

  describe('a typed path', () => {
    const jumpTo = async (path: string): Promise<void> => {
      await press(await screen.findByRole('button', { name: 'Choose folder' }))
      await press(await screen.findByRole('menuitem', { name: 'Type a path' }))
      fireEvent.change(screen.getByRole('textbox', { name: 'Type a path' }), { target: { value: path } })
      await press(button('Go'))
    }

    it('jumps the sheet to that folder, which can then be chosen', async () => {
      mount()
      await jumpTo(' /mnt/media ')
      await screen.findByRole('menuitem', { name: 'series' })
      // The typed field closes in the `.then` of the jump, one microtask after the listing it shows.
      await waitFor(() => expect(screen.queryByRole('textbox')).toBeNull())
      expect(hubCalls().filter((c) => c.path === 'filesystemBrowse.browse').at(-1)?.input).toEqual({ nodeId: 'hub', path: '/mnt/media' })
      await press(button('Choose this folder'))
      await screen.findByText('/mnt/media')
    })

    it('reaches another drive of a Windows node, which has nothing above it', async () => {
      const drives = (input: unknown): unknown => {
        const path = typeof input === 'object' && input !== null && 'path' in input ? input.path : ''
        if (path === 'D:\\') return { path: 'D:\\', entries: [{ name: 'films', path: 'D:\\films' }], freeBytes: 1, totalBytes: 2 }
        if (path === '/') return { path: 'C:\\', entries: [{ name: 'Users', path: 'C:\\Users' }], freeBytes: 1, totalBytes: 2 }
        throw new Error(`ENOENT: ${String(path)}`)
      }
      mount({}, { 'filesystemBrowse.listAllowedRoots': [], 'filesystemBrowse.browse': drives })
      await jumpTo('D:\\')
      await screen.findByRole('menuitem', { name: 'films' })
      expect(screen.queryByRole('menuitem', { name: '..' })).toBeNull()
      expect(screen.queryByRole('menuitem', { name: 'Users' })).toBeNull()
      await press(button('Choose this folder'))
      await screen.findByText('D:\\')
    })

    it('a path that does not open says so in the sheet, which stays where it was', async () => {
      mount()
      await jumpTo('/nope')
      await screen.findByText('This folder could not be opened.')
      expect(screen.getByRole('textbox', { name: 'Type a path' })).toBeTruthy()
      expect(row('mnt')).toBeTruthy()
      await press(row('recordings'))
      await screen.findByText('No folders here')
      expect(screen.queryByText('This folder could not be opened.')).toBeNull()
    })
  })
})
