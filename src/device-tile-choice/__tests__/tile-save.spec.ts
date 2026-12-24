/**
 * @vitest-environment jsdom
 *
 * What a pick does when the write does not end cleanly (planning#1420 review): an answer lost on the way back is read
 * from the hub, never assumed; "could not save" is said only when the hub still holds the old choice; a hub that
 * cannot be read again leaves the choice unknown. Also: one pick at a time, a finished save closes only its own
 * sheet, a failure belongs to its row, an answer for another hub is written nowhere, an administrator who stops
 * being one sees nothing held, and a preview that could not be read says so.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import React from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import '../../app/i18n.js'
import { ConfirmProvider } from '../../components/ui/confirm.js'
import { LevelsFixtureHub } from '../../device-levels/level-client.js'
import { TILE_CHOICE_ROOT } from '../tile-choice-keys.js'
import { ThemeProvider } from '../../theme/theme-provider.js'
import { DeviceTileSection } from '../DeviceTileSection.js'
import { FAN_ID, FAN_NAME, fanOptions, tileChoiceHub, type TileChoiceHub, type TileChoiceHubOptions } from '../fixtures/tile-choice-fixtures.js'
import { useTileChoice } from '../use-tile-choice.js'

vi.stubGlobal('__DEV__', true)
vi.mock('expo-modules-core', () => ({ requireOptionalNativeModule: () => null }))

afterEach(() => cleanup())

const h = React.createElement

function Host({ admin }: { readonly admin: boolean }): React.JSX.Element {
  const choice = useTileChoice(FAN_ID, { admin })
  if (choice.kind !== 'offered') return h('span', { 'data-testid': `choice-${choice.kind}` })
  return h(DeviceTileSection, { deviceId: FAN_ID, deviceName: FAN_NAME, options: choice.options })
}

interface Mounted {
  readonly hub: TileChoiceHub
  readonly queries: QueryClient
  /** Draws again as this session, over this hub. */
  readonly redraw: (next: { readonly admin?: boolean; readonly hub?: TileChoiceHub }) => void
}

function treeOf(queries: QueryClient, client: Record<string, unknown>, admin: boolean): React.ReactElement {
  return h(
    QueryClientProvider,
    { client: queries },
    h(LevelsFixtureHub.Provider, { value: client }, h(ThemeProvider, null, h(ConfirmProvider, null, h(Host, { admin })))),
  )
}

function mount(options: TileChoiceHubOptions = {}): Mounted {
  const hub = tileChoiceHub(options)
  const queries = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const view = render(treeOf(queries, hub.client, true))
  return { hub, queries, redraw: (next) => view.rerender(treeOf(queries, (next.hub ?? hub).client, next.admin ?? true)) }
}

const rowText = (id: string): string => screen.getByTestId(`tile-choice-row-${id}`).textContent ?? ''
const option = (key: string): HTMLElement => screen.getByTestId(`tile-choice-option-${key}`)
const openRow = async (id: string): Promise<void> => {
  fireEvent.click(await screen.findByTestId(`tile-choice-row-${id}`))
}

describe('a write whose answer does not come back', () => {
  it('reads the hub again and shows what it holds, with no failure said', async () => {
    const { hub } = mount({ saveLosesAnswer: true })
    await openRow('value')
    const tilesBefore = hub.calls.tileReads.length
    fireEvent.click(option('value.power'))
    await waitFor(() => expect(rowText('value')).toContain('Power'))
    expect(hub.calls.reads).toHaveLength(2)
    await waitFor(() => expect(hub.calls.tileReads.length).toBeGreaterThan(tilesBefore))
    expect(screen.queryByTestId('tile-choice-sheet-failed')).toBeNull()
    expect(screen.queryByTestId('tile-choice-failed')).toBeNull()
    expect(screen.queryByTestId('tile-choice-sheet-value')).toBeNull()
  })

  it('says it could not save only after the hub was read again and still holds the old choice', async () => {
    const { hub } = mount({ saveFails: true })
    await openRow('value')
    fireEvent.click(option('value.power'))
    expect(await screen.findByTestId('tile-choice-sheet-failed')).toBeTruthy()
    expect(hub.calls.reads).toHaveLength(2)
    expect(rowText('value')).toContain('Speed')
  })

  it('leaves the choice unknown when the hub cannot be read again either', async () => {
    const { hub } = mount({ saveLosesAnswer: true })
    await openRow('value')
    hub.switches.readsFail = true
    fireEvent.click(option('value.power'))
    expect(await screen.findByTestId('choice-unknown')).toBeTruthy()
    expect(screen.queryByTestId('device-tile-section')).toBeNull()
  })
})

describe('one pick at a time', () => {
  it('sends one write for two taps in the same frame', async () => {
    const { hub } = mount({ saveWaits: true })
    await openRow('value')
    act(() => {
      fireEvent.click(option('value.power'))
      fireEvent.click(option('value.mode'))
    })
    await waitFor(() => expect(hub.calls.writes).toHaveLength(1))
    act(() => hub.releaseSaves())
    await waitFor(() => expect(rowText('value')).toContain('Power'))
    expect(hub.calls.writes).toHaveLength(1)
  })
})

describe('the sheet a save was started from', () => {
  it('is the only one a finished save closes', async () => {
    const { hub } = mount({ saveWaits: true })
    await openRow('value')
    fireEvent.click(option('value.power'))
    await waitFor(() => expect(hub.calls.writes).toHaveLength(1))
    fireEvent.click(screen.getByLabelText('Close'))
    await openRow('control')
    expect(screen.getByTestId('tile-choice-sheet-control')).toBeTruthy()
    act(() => hub.releaseSaves())
    await waitFor(() => expect(rowText('value')).toContain('Power'))
    expect(screen.getByTestId('tile-choice-sheet-control')).toBeTruthy()
  })

  it('shows a failure only on its own row, and a sheet that opens starts clean', async () => {
    mount({ saveFails: true })
    await openRow('value')
    fireEvent.click(option('value.power'))
    expect(await screen.findByTestId('tile-choice-sheet-failed')).toBeTruthy()
    fireEvent.click(screen.getByLabelText('Close'))
    expect(screen.getByTestId('tile-choice-failed')).toBeTruthy()
    await openRow('control')
    expect(screen.queryByTestId('tile-choice-sheet-failed')).toBeNull()
    fireEvent.click(screen.getByLabelText('Close'))
    expect(screen.queryByTestId('tile-choice-failed')).toBeNull()
  })
})

describe('a pick the hub takes after one it did not', () => {
  it('leaves no failure under the main value', async () => {
    const { hub } = mount({ saveFails: true })
    await openRow('value')
    fireEvent.click(option('value.power'))
    expect(await screen.findByTestId('tile-choice-sheet-failed')).toBeTruthy()
    hub.switches.savesFail = false
    fireEvent.click(option('value.power'))
    await waitFor(() => expect(rowText('value')).toContain('Power'))
    await waitFor(() => expect(screen.queryByTestId('tile-choice-sheet-value')).toBeNull())
    expect(screen.queryByTestId('tile-choice-failed')).toBeNull()
  })

  it('leaves no failure in the other controls sheet, which stays open', async () => {
    const { hub } = mount({ saveFails: true })
    await openRow('others')
    fireEvent.click(option('speed'))
    expect(await screen.findByTestId('tile-choice-sheet-failed')).toBeTruthy()
    hub.switches.savesFail = false
    fireEvent.click(option('speed'))
    await waitFor(() => expect(hub.calls.patches).toHaveLength(1))
    await waitFor(() => expect(screen.queryByTestId('tile-choice-sheet-failed')).toBeNull())
    expect(screen.getByTestId('tile-choice-sheet-others')).toBeTruthy()
  })
})

describe('a hub left while a save is in flight', () => {
  it('gets nothing of its late answer written into the cleared cache', async () => {
    const hub = tileChoiceHub({ saveWaits: true })
    const queries = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const view = render(treeOf(queries, hub.client, true))
    await openRow('value')
    fireEvent.click(option('value.power'))
    await waitFor(() => expect(hub.calls.writes).toHaveLength(1))
    // A hub switch takes the whole subtree away and clears what was read.
    view.unmount()
    queries.clear()
    await act(async () => {
      hub.releaseSaves()
      await new Promise((resolve) => setTimeout(resolve, 20))
    })
    expect(queries.getQueriesData({ queryKey: TILE_CHOICE_ROOT }).filter(([, data]) => data !== undefined)).toEqual([])
  })

  it('reads nothing again for it when the write fails late', async () => {
    const hub = tileChoiceHub({ saveWaits: true })
    const queries = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const view = render(treeOf(queries, hub.client, true))
    await openRow('value')
    fireEvent.click(option('value.power'))
    await waitFor(() => expect(hub.calls.writes).toHaveLength(1))
    const reads = hub.calls.reads.length
    view.unmount()
    queries.clear()
    await act(async () => {
      hub.failSaves()
      await new Promise((resolve) => setTimeout(resolve, 20))
    })
    expect(hub.calls.reads).toHaveLength(reads)
    expect(queries.getQueriesData({ queryKey: TILE_CHOICE_ROOT })).toEqual([])
  })
})

describe('a choice that became unknown', () => {
  it('says once that the hub could not be read', async () => {
    const { hub } = mount({ saveLosesAnswer: true })
    await openRow('value')
    hub.switches.readsFail = true
    fireEvent.click(option('value.power'))
    expect(await screen.findByTestId('choice-unknown')).toBeTruthy()
    expect(await screen.findAllByText('Loading error')).toHaveLength(1)
  })
})

describe('a save in flight across a hub switch', () => {
  it('writes nothing of the first hub into what the second one answered', async () => {
    const { hub, queries, redraw } = mount({ saveWaits: true })
    await openRow('value')
    fireEvent.click(option('value.power'))
    await waitFor(() => expect(hub.calls.writes).toHaveLength(1))
    const other = tileChoiceHub({ options: fanOptions(null) })
    redraw({ hub: other })
    await act(async () => {
      await queries.resetQueries()
    })
    await waitFor(() => expect(rowText('value')).toContain('Automatic'))
    await act(async () => {
      hub.releaseSaves()
      await Promise.resolve()
    })
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(rowText('value')).toContain('Automatic')
    expect(rowText('value')).not.toContain('Power')
  })
})

describe('an administrator who stops being one', () => {
  it('is shown nothing of what was read while he was', async () => {
    const { redraw } = mount()
    await screen.findByTestId('tile-choice-row-value')
    redraw({ admin: false })
    expect(screen.getByTestId('choice-pending')).toBeTruthy()
    expect(screen.queryByTestId('device-tile-section')).toBeNull()
  })
})

describe('a preview that could not be read', () => {
  it('says so and is not a placeholder that never ends', async () => {
    mount({ tilesFail: true })
    expect(await screen.findByTestId('tile-preview-failed')).toBeTruthy()
    expect(screen.queryByTestId('tile-preview-pending')).toBeNull()
    expect(screen.getByTestId('tile-choice-row-value')).toBeTruthy()
  })
})
