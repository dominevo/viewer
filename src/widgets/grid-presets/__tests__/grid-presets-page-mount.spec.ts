/**
 * @vitest-environment jsdom
 *
 * The list tells apart a hub that has not answered, one that failed and one that answered "none"; the editor saves
 * the whole preset with its version and says why a save was refused.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import React from 'react'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'

import { ThemeProvider } from '../../../theme/theme-provider.js'
import '../../../app/i18n.js'
import type { GridPreset, GridPresetSaveResult } from '../grid-preset-types.js'

vi.stubGlobal('__DEV__', true)
vi.mock('expo-modules-core', () => ({ requireOptionalNativeModule: () => null }))
vi.mock('expo-router', () => ({ useNavigation: () => ({ dispatch: vi.fn() }) }))
vi.mock('expo-router/react-navigation', () => ({ usePreventRemove: () => undefined }))
vi.mock('../../../components/ScreenHeader.js', async () => {
  const react = await import('react')
  return {
    ScreenHeader: (props: { actions?: readonly { id: string; testID?: string; disabled?: boolean; onPress: () => void }[] }) =>
      react.createElement(
        'div',
        null,
        (props.actions ?? []).map((a) => react.createElement('button', { key: a.id, 'data-testid': a.testID, disabled: a.disabled, onClick: a.onPress })),
      ),
  }
})
vi.mock('../../../components/ui/confirm.js', () => ({ useConfirm: () => vi.fn() }))
vi.mock('../../../components/device-value-picker/DeviceValueSheet.js', () => ({ DeviceValueSheet: () => null }))

const state = vi.hoisted(() => ({
  list: { isPending: true, isError: false, isSuccess: false, data: undefined, refetch: vi.fn() } as Record<string, unknown>,
  save: vi.fn<(input: unknown) => Promise<unknown>>(),
}))
vi.mock('../use-grid-presets.js', () => ({
  useGridPresets: () => state.list,
  useSaveGridPreset: () => ({ mutateAsync: state.save, isPending: false }),
  useReloadGridPreset: () => vi.fn(),
  useGridTiles: () => new Map(),
}))

import { GridPresetsPage } from '../GridPresetsPage.js'

const PRESET: GridPreset = {
  id: 'grp_aaaaaaaaaaaaaaaaaaaaaa',
  name: 'Living room',
  family: 'large',
  density: 'extended',
  cells: [{ slot: 0, span: 1, deviceId: 101 }],
  version: 3,
  updatedAt: 1,
}

const mount = () => render(React.createElement(ThemeProvider, null, React.createElement(GridPresetsPage, { onBack: vi.fn() })))
const answered = (data: readonly GridPreset[]): void => {
  state.list = { isPending: false, isError: false, isSuccess: true, data, refetch: vi.fn() }
}

afterEach(() => {
  cleanup()
  state.save.mockReset()
})

describe('Devices grids list', () => {
  it('a pending hub is neither empty nor failed', () => {
    state.list = { isPending: true, isError: false, isSuccess: false, data: undefined, refetch: vi.fn() }
    mount()
    expect(screen.getByTestId('grid-presets-loading')).toBeTruthy()
    expect(screen.queryByTestId('grid-presets-empty')).toBeNull()
    expect(screen.queryByTestId('grid-presets-error')).toBeNull()
  })

  it('a failed read says so and offers a retry, never the empty state', () => {
    state.list = { isPending: false, isError: true, isSuccess: false, data: undefined, refetch: vi.fn() }
    mount()
    expect(screen.getByTestId('grid-presets-error')).toBeTruthy()
    expect(screen.queryByTestId('grid-presets-empty')).toBeNull()
  })

  it('an answer of nothing is the empty state', () => {
    answered([])
    mount()
    expect(screen.getByTestId('grid-presets-empty')).toBeTruthy()
  })

  it('lists a preset with its family, density and device count', () => {
    answered([PRESET])
    mount()
    expect(screen.getByTestId(`grid-preset-${PRESET.id}`).textContent).toContain('Large · Extended · 1 device')
  })
})

describe('Devices grid editor', () => {
  const openExisting = (): void => {
    answered([PRESET])
    mount()
    fireEvent.click(screen.getByTestId(`grid-preset-${PRESET.id}`))
  }

  it('saves the whole preset with the id and the version it was read at', async () => {
    openExisting()
    fireEvent.click(screen.getByTestId('grid-cell-0'))
    fireEvent.change(screen.getByTestId('grid-selected-label'), { target: { value: '  Blind ' } })
    state.save.mockResolvedValueOnce({ status: 'ok', preset: { ...PRESET, version: 4 } } satisfies GridPresetSaveResult)
    fireEvent.click(screen.getByTestId('grid-editor-save'))
    await waitFor(() => expect(state.save).toHaveBeenCalledTimes(1))
    expect(state.save.mock.calls[0]?.[0]).toEqual({
      id: PRESET.id,
      version: 3,
      name: 'Living room',
      family: 'large',
      density: 'extended',
      cells: [{ slot: 0, span: 1, deviceId: 101, label: 'Blind' }],
    })
  })

  it('shows a refusal as its own message and a thrown failure as an error', async () => {
    openExisting()
    fireEvent.click(screen.getByTestId('grid-cell-0'))
    fireEvent.change(screen.getByTestId('grid-selected-label'), { target: { value: 'Blind' } })
    state.save.mockResolvedValueOnce({ status: 'refused', reason: 'device-not-visible', slot: 0 } satisfies GridPresetSaveResult)
    fireEvent.click(screen.getByTestId('grid-editor-save'))
    await waitFor(() => expect(screen.getByTestId('grid-problem').textContent).toContain('row 1, column 1'))
    state.save.mockRejectedValueOnce(new Error('store down'))
    fireEvent.click(screen.getByTestId('grid-editor-save'))
    await waitFor(() => expect(screen.getByTestId('grid-problem').textContent).toContain('could not save'))
  })

  it('a stale save offers a reload', async () => {
    openExisting()
    fireEvent.click(screen.getByTestId('grid-cell-0'))
    fireEvent.change(screen.getByTestId('grid-selected-label'), { target: { value: 'Blind' } })
    state.save.mockResolvedValueOnce({ status: 'refused', reason: 'stale' } satisfies GridPresetSaveResult)
    fireEvent.click(screen.getByTestId('grid-editor-save'))
    await waitFor(() => expect(screen.getByTestId('grid-reload')).toBeTruthy())
  })
})
