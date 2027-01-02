/**
 * @vitest-environment jsdom
 *
 * A design with no place (or an unknown one) cannot be drawn, but it stays in the list and counts toward the limit:
 * the page lists it under "Needs re-creating", not editable, with a confirmed Delete.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import React from 'react'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'

import { ThemeProvider } from '../../../theme/theme-provider.js'
import '../../../app/i18n.js'
import { useWidgetDesignsStore, WIDGET_DESIGNS_MAX } from '../../../store/widget-designs-store.js'
import { WidgetsPage } from '../WidgetsPage.js'
import { refusedOf } from '../widget-draft.js'

vi.stubGlobal('__DEV__', true)
vi.mock('expo-modules-core', () => ({ requireOptionalNativeModule: () => null }))
vi.mock('expo-router', () => ({ useNavigation: () => ({ dispatch: vi.fn() }) }))
vi.mock('expo-router/react-navigation', () => ({ usePreventRemove: () => undefined }))
const confirm = vi.hoisted(() => vi.fn<(options: unknown) => Promise<boolean>>())
vi.mock('../../../components/ui/confirm.js', () => ({ useConfirm: () => confirm }))
vi.mock('../../../components/device-value-picker/use-device-search.js', () => ({
  useResolvedDevices: () => ({ result: undefined, isError: false }),
}))
vi.mock('../../grid-presets/GridPresetsSection.js', () => ({ GridPresetsSection: () => null }))
vi.mock('../../grid-presets/GridPresetsPage.js', () => ({ GridPresetsPage: () => null }))
vi.mock('../../lock-calendar/LockCalendarSection.js', () => ({ LockCalendarSection: () => null }))
vi.mock('../../app-shortcuts/AppShortcutSection.js', () => ({ AppShortcutSection: () => null }))
vi.mock('../../lock-calendar/LockCalendarPage.js', () => ({ LockCalendarPage: () => null }))

const refusedEntry = (id: string, extra: Record<string, unknown> = {}) => ({ version: 2, id, name: `Old ${id}`, families: ['small'], sizes: {}, sources: [], ...extra })

afterEach(() => {
  cleanup()
  confirm.mockReset()
  useWidgetDesignsStore.setState({ raw: undefined })
})

describe('refusedOf', () => {
  it('finds version 2 entries with no readable place, and nothing else', () => {
    const list = [refusedEntry('a'), refusedEntry('b', { place: 'garage' }), refusedEntry('c', { place: 'home' }), { version: 1, id: 'd' }, 'x']
    expect(refusedOf(list).map((r) => r.id)).toEqual(['a', 'b'])
  })
})

describe('WidgetsPage, refused designs', () => {
  const mount = () => render(React.createElement(ThemeProvider, null, React.createElement(WidgetsPage)))

  it('lists a placeless and an unknown-place design, and Delete removes each after a confirm', async () => {
    useWidgetDesignsStore.setState({ raw: [refusedEntry('wexample'), refusedEntry('wother', { place: 'garage' })] })
    mount()
    expect(screen.getByTestId('widgets-refused')).toBeTruthy()
    expect(screen.getByTestId('widget-refused-wexample')).toBeTruthy()
    expect(screen.getByTestId('widget-refused-wother')).toBeTruthy()
    confirm.mockResolvedValueOnce(false)
    fireEvent.click(screen.getByTestId('widget-refused-delete-wexample'))
    await waitFor(() => expect(confirm).toHaveBeenCalledTimes(1))
    expect(refusedOf(useWidgetDesignsStore.getState().raw)).toHaveLength(2)
    confirm.mockResolvedValueOnce(true)
    fireEvent.click(screen.getByTestId('widget-refused-delete-wexample'))
    await waitFor(() => expect(refusedOf(useWidgetDesignsStore.getState().raw).map((r) => r.id)).toEqual(['wother']))
    confirm.mockResolvedValueOnce(true)
    fireEvent.click(screen.getByTestId('widget-refused-delete-wother'))
    await waitFor(() => expect(useWidgetDesignsStore.getState().raw).toEqual([]))
  })

  it('counts the listed designs toward the limit, and only those', () => {
    useWidgetDesignsStore.setState({ raw: Array.from({ length: WIDGET_DESIGNS_MAX }, (_, i) => refusedEntry(`w${String(i)}`)) })
    mount()
    expect(screen.getByTestId('widgets-full-note')).toBeTruthy()
    cleanup()
    useWidgetDesignsStore.setState({ raw: [refusedEntry('w1')] })
    mount()
    expect(screen.queryByTestId('widgets-full-note')).toBeNull()
  })
})
