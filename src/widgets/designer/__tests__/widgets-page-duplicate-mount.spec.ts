/**
 * @vitest-environment jsdom
 *
 * Duplicating from the widgets page (planning#1653): the copy is a second entry for the slot picked, and the widget it was
 * made from stays as it was stored, formats included.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import React from 'react'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'

import { ThemeProvider } from '../../../theme/theme-provider.js'
import '../../../app/i18n.js'
import { useWidgetDesignsStore, WIDGET_DESIGNS_MAX } from '../../../store/widget-designs-store.js'
import { stationGauge } from '../fixtures/designer-fixtures.js'
import { WidgetsPage } from '../WidgetsPage.js'
import { designFromDraft, draftFromRaw } from '../widget-draft.js'

vi.stubGlobal('__DEV__', true)
vi.mock('expo-modules-core', () => ({ requireOptionalNativeModule: () => null }))
vi.mock('expo-router', () => ({ useNavigation: () => ({ dispatch: vi.fn() }) }))
vi.mock('expo-router/react-navigation', () => ({ usePreventRemove: () => undefined }))
vi.mock('../../../components/ui/confirm.js', () => ({ useConfirm: () => vi.fn() }))
vi.mock('../../../components/device-value-picker/use-device-search.js', () => ({ useResolvedDevices: () => ({ result: undefined, isError: false }) }))
vi.mock('../use-today-extremes.js', () => ({ useTodayExtremes: () => ({ kind: 'unknown' }) }))
vi.mock('../WatchDesignsRow.js', () => ({ WatchDesignsRow: () => null }))
vi.mock('../../grid-presets/GridPresetsSection.js', () => ({ GridPresetsSection: () => null }))
vi.mock('../../grid-presets/GridPresetsPage.js', () => ({ GridPresetsPage: () => null }))
vi.mock('../../lock-calendar/LockCalendarSection.js', () => ({ LockCalendarSection: () => null }))
vi.mock('../../app-shortcuts/AppShortcutSection.js', () => ({ AppShortcutSection: () => null }))
vi.mock('../../lock-calendar/LockCalendarPage.js', () => ({ LockCalendarPage: () => null }))

afterEach(() => {
  cleanup()
  useWidgetDesignsStore.setState({ raw: undefined })
})

const mount = () => render(React.createElement(ThemeProvider, null, React.createElement(WidgetsPage)))

describe('WidgetsPage, duplicate', () => {
  it('adds a copy for the slot picked and leaves the original with every format it had', () => {
    const stored = designFromDraft(stationGauge())
    useWidgetDesignsStore.setState({ raw: [stored] })
    mount()
    expect(screen.getByTestId('widget-row-w1').textContent).toContain('Gauge · Round, Rectangle, Line, Corner')
    fireEvent.click(screen.getByTestId('widget-row-w1'))
    fireEvent.click(screen.getByTestId('widget-duplicate'))
    fireEvent.click(screen.getByTestId('create-slot-watch-accessoryCorner'))
    fireEvent.click(screen.getByTestId('widget-save-bar-save'))
    const raw = useWidgetDesignsStore.getState().raw
    const list: readonly unknown[] = Array.isArray(raw) ? raw : []
    expect(list).toHaveLength(2)
    expect(list[0]).toEqual(stored)
    expect(draftFromRaw(list[1])).toMatchObject({ name: 'Temperature 2', families: ['accessoryCorner'], type: 'gauge' })
  })

  it('says why there is no copy when the list is full', () => {
    useWidgetDesignsStore.setState({ raw: Array.from({ length: WIDGET_DESIGNS_MAX }, (_, i) => ({ ...designFromDraft(stationGauge()), id: `w${String(i)}` })) })
    mount()
    fireEvent.click(screen.getByTestId('widget-row-w1'))
    fireEvent.click(screen.getByTestId('widget-duplicate'))
    expect(screen.queryByTestId('create-step-where')).toBeNull()
    expect(screen.getByTestId('widget-duplicate-note').textContent).toContain(`The list holds ${String(WIDGET_DESIGNS_MAX)} designs`)
  })
})
