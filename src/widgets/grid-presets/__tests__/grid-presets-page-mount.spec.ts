/**
 * @vitest-environment jsdom
 *
 * The list tells apart a hub that has not answered, one that failed and one that answered "none"; the editor saves
 * the whole preset with its version, says why a save was refused, deletes an existing grid after a confirm that
 * names it, asks before Cancel discards, and tells the user which devices a smaller grid cannot hold.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import React from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { CommandOutcomeUnknownError, HubNotConnectedError } from '@dominevo/sdk'

import { ThemeProvider } from '../../../theme/theme-provider.js'
import '../../../app/i18n.js'
import en from '../../../../locales/en.json'
import it_ from '../../../../locales/it.json'
import { gridShapeOf } from '../grid-preset-model.js'
import type { GridPreset } from '../grid-preset-types.js'
import { tileOf } from '../fixtures/fixture-tiles.js'

vi.stubGlobal('__DEV__', true)
vi.mock('expo-modules-core', () => ({ requireOptionalNativeModule: () => null }))
vi.mock('expo-router', () => ({ useNavigation: () => ({ dispatch: vi.fn() }) }))
vi.mock('expo-router/react-navigation', () => ({ usePreventRemove: () => undefined }))
vi.mock('../../../components/ScreenHeader.js', async () => {
  const react = await import('react')
  return {
    ScreenHeader: (props: { onBack?: () => void; actions?: readonly { id: string; testID?: string; disabled?: boolean; onPress: () => void }[] }) =>
      react.createElement(
        'div',
        null,
        react.createElement('button', { 'data-testid': 'header-back', onClick: props.onBack }),
        (props.actions ?? []).map((a) => react.createElement('button', { key: a.id, 'data-testid': a.testID, disabled: a.disabled, onClick: a.onPress })),
      ),
  }
})
const dialogs = vi.hoisted(() => ({ confirm: vi.fn<(options: { title: string; message?: string }) => Promise<boolean>>(), prompt: vi.fn<(options: unknown) => Promise<string | null>>() }))
vi.mock('../../../components/ui/confirm.js', () => ({ useConfirm: () => dialogs.confirm, usePrompt: () => dialogs.prompt }))
vi.mock('../../../components/device-value-picker/DeviceValueSheet.js', () => ({ DeviceValueSheet: () => null }))
vi.mock('../../../connection/ConnectionProvider.js', () => ({
  useOptionalConnection: () => ({ controller: { getSystem: () => ({ trpcClient: {} }) }, state: 'connected' }),
}))
const hub = vi.hoisted(() => ({
  calls: [] as { method: string; input: unknown }[],
  answer: (_method: string, _input: unknown): Promise<unknown> => new Promise(() => undefined),
}))
vi.mock('../../../data/cap-query.js', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>()
  const call = (_client: unknown, _cap: string, method: string, input: unknown): Promise<unknown> => {
    hub.calls.push({ method, input })
    return hub.answer(method, input)
  }
  return { ...actual, capQuery: call, capMutateOrThrow: call }
})

import { GridPresetsPage } from '../GridPresetsPage.js'

const PRESET: GridPreset = {
  id: 'grp_aaaaaaaaaaaaaaaaaaaaaa',
  name: 'Living room',
  family: 'large',
  density: 'extended',
  cells: [
    { slot: 0, span: 1, deviceId: 101 },
    { slot: 1, span: 1, deviceId: 102 },
    { slot: 2, span: 1, deviceId: 103 },
  ],
  version: 3,
  updatedAt: 1,
}

const mount = () =>
  render(
    React.createElement(
      QueryClientProvider,
      { client: new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } }) },
      React.createElement(ThemeProvider, null, React.createElement(GridPresetsPage, { onBack: vi.fn() })),
    ),
  )

/** The hub knows devices 101 and 102; 103 is not visible to the caller. */
const tilesOf = (input: unknown): unknown => {
  const ids = typeof input === 'object' && input !== null && 'deviceIds' in input && Array.isArray(input.deviceIds) ? input.deviceIds : []
  return { unchanged: false, tiles: ids.map((id) => (id === 101 ? tileOf(101, 'Kitchen') : id === 102 ? tileOf(102, 'Room 2') : null)) }
}
const tilesLoaded = async (): Promise<void> => {
  await waitFor(() => expect(screen.getByTestId('grid-cell-0').textContent).toContain('Kitchen'))
}

const serve = (over: Partial<Record<string, (input: unknown) => unknown>> = {}): void => {
  hub.answer = async (method, input) => {
    const handler = over[method]
    if (handler !== undefined) return handler(input)
    if (method === 'listGridPresets') return { presets: [PRESET] }
    if (method === 'getTiles') return tilesOf(input)
    throw new Error(`unexpected ${method}`)
  }
}
const callsOf = (method: string) => hub.calls.filter((c) => c.method === method)
const openPreset = async (): Promise<void> => {
  fireEvent.click(await screen.findByTestId(`grid-preset-${PRESET.id}`))
}

beforeEach(() => {
  hub.calls.length = 0
  dialogs.confirm.mockReset()
  dialogs.prompt.mockReset()
})
afterEach(cleanup)

describe('Devices grids list', () => {
  it('a pending hub is neither empty nor failed', () => {
    hub.answer = () => new Promise(() => undefined)
    mount()
    expect(screen.getByTestId('grid-presets-loading')).toBeTruthy()
    expect(screen.queryByTestId('grid-presets-empty')).toBeNull()
    expect(screen.queryByTestId('grid-presets-error')).toBeNull()
  })

  it('a failed read says so and offers a retry, never the empty state', async () => {
    hub.answer = () => Promise.reject(new Error('down'))
    mount()
    await screen.findByTestId('grid-presets-error')
    expect(screen.queryByTestId('grid-presets-empty')).toBeNull()
  })

  it('an answer of nothing is the empty state', async () => {
    serve({ listGridPresets: () => ({ presets: [] }) })
    mount()
    await screen.findByTestId('grid-presets-empty')
  })

  it('lists a preset with its family, density and device count', async () => {
    serve()
    mount()
    expect((await screen.findByTestId(`grid-preset-${PRESET.id}`)).textContent).toContain('Large · Compact · 3 devices')
  })
})

describe('Density words', () => {
  it('name what is drawn, as the widget does: four columns are Squares, two are Compact', () => {
    const words = (density: 'compact' | 'extended') => [en, it_].map((locale) => locale.v2.gridPresets.density[density])
    expect(gridShapeOf('large', 'compact').cols).toBe(4)
    expect(words('compact')).toEqual(['Squares', 'Quadrati'])
    expect(gridShapeOf('large', 'extended').cols).toBe(2)
    expect(words('extended')).toEqual(['Compact', 'Compatta'])
  })

  it('picking Squares saves the hub value it always had', async () => {
    serve({ saveGridPreset: () => ({ status: 'ok', preset: { ...PRESET, density: 'compact', version: 4 } }) })
    mount()
    await openPreset()
    await tilesLoaded()
    fireEvent.click(screen.getByText('Squares'))
    await waitFor(() => expect(screen.getByTestId('grid-editor-save').hasAttribute('disabled')).toBe(false))
    fireEvent.click(screen.getByTestId('grid-editor-save'))
    await waitFor(() => expect(callsOf('saveGridPreset')).toHaveLength(1))
    expect(callsOf('saveGridPreset')[0]?.input).toMatchObject({ preset: { family: 'large', density: 'compact', cells: PRESET.cells } })
  })
})

describe('Devices grid editor', () => {
  it('saves the whole preset with the id and the version it was read at', async () => {
    serve({ saveGridPreset: () => ({ status: 'ok', preset: { ...PRESET, version: 4 } }) })
    dialogs.prompt.mockResolvedValueOnce('  Blind ')
    mount()
    await openPreset()
    fireEvent.click(screen.getByTestId('grid-cell-0'))
    fireEvent.click(screen.getByTestId('grid-selected-label'))
    await waitFor(() => expect(screen.getByTestId('grid-selected-label').textContent).toContain('Blind'))
    fireEvent.click(screen.getByTestId('grid-editor-save'))
    await waitFor(() => expect(callsOf('saveGridPreset')).toHaveLength(1))
    expect(callsOf('saveGridPreset')[0]?.input).toEqual({
      preset: {
        id: PRESET.id,
        version: 3,
        name: 'Living room',
        family: 'large',
        density: 'extended',
        cells: [{ slot: 0, span: 1, deviceId: 101, label: 'Blind' }, PRESET.cells[1], PRESET.cells[2]],
      },
    })
  })

  it('saves a title, and says so when the server did not keep it', async () => {
    let kept: string | undefined
    serve({ saveGridPreset: () => ({ status: 'ok', preset: { ...PRESET, version: 4, ...(kept === undefined ? {} : { title: kept }) } }) })
    dialogs.prompt.mockResolvedValue('Ground floor')
    mount()
    await openPreset()
    fireEvent.click(screen.getByTestId('grid-editor-title'))
    await waitFor(() => expect(screen.getByTestId('grid-editor-title').textContent).toContain('Ground floor'))
    fireEvent.click(screen.getByTestId('grid-editor-save'))
    expect((await screen.findByTestId('grid-problem')).textContent).toContain('without its title')
    expect(callsOf('saveGridPreset')[0]?.input).toMatchObject({ preset: { title: 'Ground floor', version: 3 } })
    // What the server kept is what the editor now holds: nothing left to save, and the next save starts from it.
    expect(screen.getByTestId('grid-editor-title').textContent).toContain('None')
    kept = 'Ground floor'
    fireEvent.click(screen.getByTestId('grid-editor-title'))
    await waitFor(() => expect(screen.getByTestId('grid-editor-title').textContent).toContain('Ground floor'))
    fireEvent.click(screen.getByTestId('grid-editor-save'))
    await waitFor(() => expect(screen.queryByTestId('grid-editor-title')).toBeNull())
    expect(callsOf('saveGridPreset')[1]?.input).toMatchObject({ preset: { version: 4 } })
  })

  it('shows a refusal as its own message and a thrown failure as an error', async () => {
    let answer: unknown = { status: 'refused', reason: 'device-not-visible', slot: 0 }
    serve({
      saveGridPreset: () => {
        if (answer instanceof Error) throw answer
        return answer
      },
    })
    dialogs.prompt.mockResolvedValueOnce('Blind')
    mount()
    await openPreset()
    fireEvent.click(screen.getByTestId('grid-cell-0'))
    fireEvent.click(screen.getByTestId('grid-selected-label'))
    await waitFor(() => expect(screen.getByTestId('grid-selected-label').textContent).toContain('Blind'))
    fireEvent.click(screen.getByTestId('grid-editor-save'))
    await waitFor(() => expect(screen.getByTestId('grid-problem').textContent).toContain('row 1, column 1'))
    answer = new Error('store down')
    fireEvent.click(screen.getByTestId('grid-editor-save'))
    await waitFor(() => expect(screen.getByTestId('grid-problem').textContent).toContain('could not save'))
  })

  it('a stale save offers a reload', async () => {
    serve({ saveGridPreset: () => ({ status: 'refused', reason: 'stale' }) })
    dialogs.prompt.mockResolvedValueOnce('Blind')
    mount()
    await openPreset()
    fireEvent.click(screen.getByTestId('grid-cell-0'))
    fireEvent.click(screen.getByTestId('grid-selected-label'))
    await waitFor(() => expect(screen.getByTestId('grid-selected-label').textContent).toContain('Blind'))
    fireEvent.click(screen.getByTestId('grid-editor-save'))
    await screen.findByTestId('grid-reload')
  })
})

describe('Cancel', () => {
  it('asks before discarding edits: a no stays, a yes goes back to the list', async () => {
    serve()
    dialogs.prompt.mockResolvedValueOnce('Den')
    mount()
    await openPreset()
    fireEvent.click(screen.getByTestId('grid-editor-name'))
    await waitFor(() => expect(screen.getByTestId('grid-editor-name').textContent).toContain('Den'))
    dialogs.confirm.mockResolvedValueOnce(false)
    fireEvent.click(screen.getByTestId('header-back'))
    await waitFor(() => expect(dialogs.confirm).toHaveBeenCalledTimes(1))
    expect(screen.getByTestId('grid-editor')).toBeTruthy()
    dialogs.confirm.mockResolvedValueOnce(true)
    fireEvent.click(screen.getByTestId('header-back'))
    await screen.findByTestId('grid-presets-list')
  })

  it('leaves without asking when nothing changed', async () => {
    serve()
    mount()
    await openPreset()
    fireEvent.click(screen.getByTestId('header-back'))
    await screen.findByTestId('grid-presets-list')
    expect(dialogs.confirm).not.toHaveBeenCalled()
  })
})

describe('Delete grid', () => {
  it('is offered for an existing grid and not for a new one', async () => {
    serve()
    mount()
    await openPreset()
    expect(screen.getByTestId('grid-delete')).toBeTruthy()
    cleanup()
    serve({ listGridPresets: () => ({ presets: [] }) })
    mount()
    fireEvent.click(await screen.findByTestId('grid-presets-empty-new'))
    expect(screen.queryByTestId('grid-delete')).toBeNull()
  })

  it('names the grid in a confirm; a no deletes nothing', async () => {
    serve()
    dialogs.confirm.mockResolvedValueOnce(false)
    mount()
    await openPreset()
    fireEvent.click(screen.getByTestId('grid-delete'))
    await waitFor(() => expect(dialogs.confirm).toHaveBeenCalledTimes(1))
    expect(dialogs.confirm.mock.calls[0]?.[0].title).toContain('Living room')
    expect(callsOf('deleteGridPreset')).toHaveLength(0)
    expect(screen.getByTestId('grid-editor')).toBeTruthy()
  })

  it('a yes deletes it and goes back to the list', async () => {
    serve({ deleteGridPreset: () => ({ deleted: true }) })
    dialogs.confirm.mockResolvedValueOnce(true)
    mount()
    await openPreset()
    fireEvent.click(screen.getByTestId('grid-delete'))
    await screen.findByTestId('grid-presets-list')
    expect(callsOf('deleteGridPreset')[0]?.input).toEqual({ id: PRESET.id })
  })

  it('stays and says why when the hub did not delete it, or failed', async () => {
    let answer: unknown = { deleted: false }
    serve({
      deleteGridPreset: () => {
        if (answer instanceof Error) throw answer
        return answer
      },
    })
    dialogs.confirm.mockResolvedValue(true)
    mount()
    await openPreset()
    fireEvent.click(screen.getByTestId('grid-delete'))
    await waitFor(() => expect(screen.getByTestId('grid-problem').textContent).toContain('no longer exists'))
    expect(screen.getByTestId('grid-editor')).toBeTruthy()
    answer = new Error('store down')
    fireEvent.click(screen.getByTestId('grid-delete'))
    await waitFor(() => expect(screen.getByTestId('grid-problem').textContent).toContain('could not delete'))
  })
})

describe('A save or a delete with no answer', () => {
  const problem = (): string => screen.getByTestId('grid-problem').textContent ?? ''

  it.each([
    ['whose outcome is not known', new CommandOutcomeUnknownError(), en.v2.commandError.outcomeUnknown],
    ['that was never sent', new HubNotConnectedError(), en.v2.commandError.notSent],
  ])('%s says that, and not that nothing was changed', async (_what, error, words) => {
    const fail = (): never => {
      throw error
    }
    serve({ saveGridPreset: fail, deleteGridPreset: fail })
    dialogs.prompt.mockResolvedValueOnce('Den')
    dialogs.confirm.mockResolvedValue(true)
    mount()
    await openPreset()
    fireEvent.click(screen.getByTestId('grid-editor-name'))
    await waitFor(() => expect(screen.getByTestId('grid-editor-name').textContent).toContain('Den'))
    fireEvent.click(screen.getByTestId('grid-editor-save'))
    await waitFor(() => expect(problem()).toBe(words))

    cleanup()
    mount()
    await openPreset()
    fireEvent.click(screen.getByTestId('grid-delete'))
    await waitFor(() => expect(problem()).toBe(words))
  })
})

describe('Changing the size of the grid', () => {
  it('names the devices that no longer fit and changes nothing when the user declines', async () => {
    serve()
    dialogs.confirm.mockResolvedValueOnce(false)
    mount()
    await openPreset()
    await tilesLoaded()
    fireEvent.click(screen.getByText('Medium'))
    await waitFor(() => expect(dialogs.confirm).toHaveBeenCalledTimes(1))
    expect(dialogs.confirm.mock.calls[0]?.[0].message).toContain('No longer available')
    expect(screen.getByTestId('grid-cell-2')).toBeTruthy()
  })

  it('removes them only after a yes, the others keep their reading order', async () => {
    serve()
    dialogs.confirm.mockResolvedValueOnce(true)
    mount()
    await openPreset()
    await tilesLoaded()
    fireEvent.click(screen.getByText('Medium'))
    await waitFor(() => expect(screen.queryByTestId('grid-cell-2')).toBeNull())
    expect(screen.getByTestId('grid-cell-0')).toBeTruthy()
    expect(screen.getByTestId('grid-cell-1')).toBeTruthy()
  })
})

describe('Save and delete are not re-entered', () => {
  it('two taps on Save in one frame make one call', async () => {
    let release: (value: unknown) => void = () => undefined
    serve({ saveGridPreset: () => new Promise((resolve) => (release = resolve)) })
    dialogs.prompt.mockResolvedValueOnce('Den')
    mount()
    await openPreset()
    fireEvent.click(screen.getByTestId('grid-editor-name'))
    await waitFor(() => expect(screen.getByTestId('grid-editor-name').textContent).toContain('Den'))
    fireEvent.click(screen.getByTestId('grid-editor-save'))
    fireEvent.click(screen.getByTestId('grid-editor-save'))
    await waitFor(() => expect(callsOf('saveGridPreset')).toHaveLength(1))
    await new Promise((done) => setTimeout(done, 50))
    expect(callsOf('saveGridPreset')).toHaveLength(1)
    release({ status: 'ok', preset: PRESET })
    await screen.findByTestId('grid-presets-list')
  })

  it('a delete whose outcome is not known reads the list again', async () => {
    serve({
      deleteGridPreset: () => {
        throw new CommandOutcomeUnknownError()
      },
    })
    dialogs.confirm.mockResolvedValue(true)
    mount()
    await openPreset()
    const before = callsOf('listGridPresets').length
    fireEvent.click(screen.getByTestId('grid-delete'))
    await screen.findByTestId('grid-problem')
    await waitFor(() => expect(callsOf('listGridPresets').length).toBeGreaterThan(before))
  })

  it('a save whose outcome is not known reads the list again and keeps what was typed', async () => {
    serve({
      saveGridPreset: () => {
        throw new CommandOutcomeUnknownError()
      },
    })
    dialogs.prompt.mockResolvedValueOnce('Den')
    mount()
    await openPreset()
    fireEvent.click(screen.getByTestId('grid-editor-name'))
    await waitFor(() => expect(screen.getByTestId('grid-editor-name').textContent).toContain('Den'))
    const before = callsOf('listGridPresets').length
    fireEvent.click(screen.getByTestId('grid-editor-save'))
    await waitFor(() => expect(callsOf('listGridPresets').length).toBeGreaterThan(before))
    expect(screen.getByTestId('grid-editor-name').textContent).toContain('Den')
  })

  it('two taps on Delete grid ask once', async () => {
    serve({ deleteGridPreset: () => ({ deleted: true }) })
    dialogs.confirm.mockResolvedValue(true)
    mount()
    await openPreset()
    fireEvent.click(screen.getByTestId('grid-delete'))
    fireEvent.click(screen.getByTestId('grid-delete'))
    await screen.findByTestId('grid-presets-list')
    expect(dialogs.confirm).toHaveBeenCalledTimes(1)
    expect(callsOf('deleteGridPreset')).toHaveLength(1)
  })
})

describe('What the preview says before and after the hub answered for the devices', () => {
  it('pending: no device is called unavailable, and a size change is held, not confirmed', async () => {
    serve({ getTiles: () => new Promise(() => undefined) })
    mount()
    await openPreset()
    expect(screen.getByTestId('grid-cell-0').textContent).not.toContain('No longer available')
    fireEvent.click(screen.getByText('Medium'))
    await waitFor(() => expect(screen.getByTestId('grid-problem').textContent).toContain('Wait for the devices to load'))
    expect(dialogs.confirm).not.toHaveBeenCalled()
    expect(screen.getByTestId('grid-cell-2')).toBeTruthy()
  })

  it('failed: says so with a retry that asks again, and holds a size change', async () => {
    let fail = true
    serve({
      getTiles: (input) => {
        if (fail) throw new Error('hub down')
        return tilesOf(input)
      },
    })
    mount()
    await openPreset()
    await screen.findByTestId('grid-tiles-error')
    expect(screen.getByTestId('grid-cell-0').textContent).not.toContain('No longer available')
    fireEvent.click(screen.getByText('Medium'))
    await waitFor(() => expect(screen.getByTestId('grid-problem').textContent).toContain('Wait for the devices to load'))
    expect(dialogs.confirm).not.toHaveBeenCalled()
    fail = false
    fireEvent.click(screen.getByTestId('grid-tiles-retry'))
    await tilesLoaded()
    expect(screen.queryByTestId('grid-tiles-error')).toBeNull()
  })

  it('answered without the device: that cell says it is no longer available, the others show their name', async () => {
    serve()
    mount()
    await openPreset()
    await tilesLoaded()
    expect(screen.getByTestId('grid-cell-2').textContent).toContain('No longer available')
    expect(screen.getByTestId('grid-cell-1').textContent).toContain('Room 2')
  })
})

describe('Refusals the hub names', () => {
  const editAndSave = async (): Promise<void> => {
    dialogs.prompt.mockResolvedValueOnce('Den')
    mount()
    await openPreset()
    fireEvent.click(screen.getByTestId('grid-editor-name'))
    await waitFor(() => expect(screen.getByTestId('grid-editor-name').textContent).toContain('Den'))
    fireEvent.click(screen.getByTestId('grid-editor-save'))
  }

  it('not-found says the grid no longer exists', async () => {
    serve({ saveGridPreset: () => ({ status: 'refused', reason: 'not-found' }) })
    await editAndSave()
    await waitFor(() => expect(screen.getByTestId('grid-problem').textContent).toContain('no longer exists'))
  })

  it('stale offers a reload; a reload that finds the grid deleted elsewhere says it no longer exists', async () => {
    serve({ saveGridPreset: () => ({ status: 'refused', reason: 'stale' }), getGridPreset: () => ({ preset: null }) })
    await editAndSave()
    const reload = await screen.findByTestId('grid-reload')
    dialogs.confirm.mockResolvedValueOnce(true)
    fireEvent.click(reload)
    await waitFor(() => expect(callsOf('getGridPreset')).toHaveLength(1))
    await waitFor(() => expect(screen.getByTestId('grid-problem').textContent).toContain('no longer exists'))
    expect(screen.queryByTestId('grid-reload')).toBeNull()
  })
})
