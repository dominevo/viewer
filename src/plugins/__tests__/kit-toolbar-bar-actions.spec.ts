/**
 * @vitest-environment jsdom
 *
 * `ScreenToolbar`'s `maxBarActions` (host API 31, planning#1577): a pushed screen keeps its first actions in the
 * bar, at most two, and the rest goes behind the `⋯`. An app that does not pass it draws as before.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import React from 'react'
import { cleanup, fireEvent, screen } from '@testing-library/react'

import { mountScreen } from '../../testing/mount.js'
import { setTestViewport } from '../../testing/viewport-control.js'
import { useShellHeaderStore } from '../../shell/shell-header-store.js'
import { TopInsetSpentContext } from '../../navigation/shell-top-inset.js'
import { ScreenToolbar } from '../kit-toolbar.js'
import { splitToolbarActions } from '../kit-toolbar-model.js'
import type { KitHeaderAction } from '../kit-shell.js'

vi.mock('../../connection/ConnectionProvider.js', async () => (await import('../../testing/connection-stub.js')).connectionStubModule())

const pressed = vi.fn()
const action = (id: string, icon: string, label: string): KitHeaderAction => ({ id, icon, label, onPress: () => pressed(id) })
const FILE_ACTIONS: readonly KitHeaderAction[] = [
  action('edit', 'square-pen', 'Edit'),
  action('share', 'share', 'Share'),
  action('download', 'download', 'Download'),
  action('delete', 'trash', 'Delete'),
]

/** The names of the buttons drawn, in order. */
const buttons = (): readonly (string | null)[] => screen.getAllByRole('button').map((b) => b.getAttribute('aria-label'))

beforeEach(() => {
  setTestViewport({ width: 1440, height: 900 })
  pressed.mockClear()
})
afterEach(cleanup)

describe('splitToolbarActions with a limit of its own', () => {
  const ids = (list: readonly KitHeaderAction[]): readonly string[] => list.map((a) => a.id)

  it('keeps the first ones, in declared order', () => {
    expect(ids(splitToolbarActions(FILE_ACTIONS, 1).visible)).toEqual(['edit'])
    expect(ids(splitToolbarActions(FILE_ACTIONS, 1).overflow)).toEqual(['share', 'download', 'delete'])
    expect(ids(splitToolbarActions(FILE_ACTIONS, 0).visible)).toEqual([])
  })

  it('never draws more than two, whatever is asked', () => {
    expect(ids(splitToolbarActions(FILE_ACTIONS, 9).visible)).toEqual(['edit', 'share'])
  })

  it('0 holds for the create action too', () => {
    expect(ids(splitToolbarActions([action('new', 'plus', 'New')], 0).overflow)).toEqual(['new'])
  })
})

describe('ScreenToolbar maxBarActions', () => {
  const draw = (over: { readonly maxBarActions?: number }): void => {
    mountScreen(React.createElement(ScreenToolbar, { title: 'config.yml', onBack: () => undefined, actions: FILE_ACTIONS, ...over }))
  }

  it('draws two and the dots, on a wide window too, and the dots hold the rest', async () => {
    draw({ maxBarActions: 2 })
    expect(buttons()).toEqual(['Back', 'Edit', 'Share', 'More actions'])
    fireEvent.click(screen.getByLabelText('More actions'))
    fireEvent.click(await screen.findByText('Delete'))
    expect(pressed).toHaveBeenCalledWith('delete')
  })

  it('draws one when one is asked for', () => {
    draw({ maxBarActions: 1 })
    expect(buttons()).toEqual(['Back', 'Edit', 'More actions'])
  })

  it('without it nothing changes: every action that fits the width is drawn', () => {
    draw({})
    expect(buttons()).toEqual(['Back', 'Edit', 'Share', 'Download', 'Delete'])
  })

  it('declares the same split into the one shell bar: the fields the shell already reads', () => {
    mountScreen(
      React.createElement(TopInsetSpentContext.Provider, { value: true }, React.createElement(ScreenToolbar, { title: 'config.yml', actions: FILE_ACTIONS, maxBarActions: 2 })),
    )
    const spec = useShellHeaderStore.getState().owners.at(-1)?.spec
    expect(spec?.actions?.map((a) => a.id)).toEqual(['edit', 'share'])
    expect(spec?.overflowActions?.map((a) => a.id)).toEqual(['download', 'delete'])
  })
})
