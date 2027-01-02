/**
 * @vitest-environment jsdom
 *
 * Making a system widget from the widgets page (planning#1667): the slot, what it shows, its page. It is written in its own
 * list, never among the designs the hub checks.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import React from 'react'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'

import { ThemeProvider } from '../../../theme/theme-provider.js'
import '../../../app/i18n.js'
import type { AdminVerdict } from '../../../data/use-me.js'
import { useSystemWidgetsStore } from '../../../store/system-widgets-store.js'
import { useWidgetDesignsStore } from '../../../store/widget-designs-store.js'
import { WidgetsPage } from '../../designer/WidgetsPage.js'
import { systemDesignOf, systemDraftsOf } from '../system-widget.js'

const me = vi.hoisted((): { verdict: string } => ({ verdict: 'admin' }))
vi.stubGlobal('__DEV__', true)
vi.mock('expo-modules-core', () => ({ requireOptionalNativeModule: () => null }))
vi.mock('expo-router', () => ({ useNavigation: () => ({ dispatch: vi.fn() }) }))
vi.mock('expo-router/react-navigation', () => ({ usePreventRemove: () => undefined }))
vi.mock('../../../components/ui/confirm.js', () => ({ useConfirm: () => () => Promise.resolve(true) }))
vi.mock('../../../data/use-me.js', () => ({ useAdminVerdict: () => me.verdict }))
vi.mock('../../../components/device-value-picker/use-device-search.js', () => ({ useResolvedDevices: () => ({ result: undefined, isError: false }) }))
vi.mock('../../designer/use-today-extremes.js', () => ({ useTodayExtremes: () => ({ kind: 'unknown' }) }))
vi.mock('../../designer/WatchDesignsRow.js', () => ({ WatchDesignsRow: () => null }))
vi.mock('../../grid-presets/GridPresetsSection.js', () => ({ GridPresetsSection: () => null }))
vi.mock('../../grid-presets/GridPresetsPage.js', () => ({ GridPresetsPage: () => null }))
vi.mock('../../lock-calendar/LockCalendarSection.js', () => ({ LockCalendarSection: () => null }))
vi.mock('../../app-shortcuts/AppShortcutSection.js', () => ({ AppShortcutSection: () => null }))
vi.mock('../../lock-calendar/LockCalendarPage.js', () => ({ LockCalendarPage: () => null }))

const as = (verdict: AdminVerdict): void => {
  me.verdict = verdict
}
const stored = systemDesignOf({ id: 's1', name: 'Batteries', place: 'home', family: 'small', view: 'batteries' })
const mount = () => render(React.createElement(ThemeProvider, null, React.createElement(WidgetsPage)))
const saved = () => systemDraftsOf(useSystemWidgetsStore.getState().raw)

beforeEach(() => {
  as('admin')
  useWidgetDesignsStore.setState({ raw: [] })
  useSystemWidgetsStore.setState({ raw: [] })
})
afterEach(() => {
  cleanup()
  useWidgetDesignsStore.setState({ raw: undefined })
  useSystemWidgetsStore.setState({ raw: undefined })
})

describe('making one', () => {
  it('goes from the slot to its page and writes its own list only', () => {
    mount()
    fireEvent.click(screen.getByTestId('widgets-create'))
    fireEvent.click(screen.getByTestId('create-slot-home-large'))
    expect(screen.queryByTestId('create-type-value')).toBeNull()
    fireEvent.click(screen.getByTestId('create-system-attention'))
    expect(screen.getByTestId('system-preview-example').textContent).toContain('Example numbers')
    fireEvent.click(screen.getByTestId('widget-save-bar-save'))
    expect(saved()).toMatchObject([{ name: 'Everything to fix', place: 'home', family: 'large', view: 'attention' }])
    expect(useWidgetDesignsStore.getState().raw).toEqual([])
    expect(screen.getByText('Everything to fix')).toBeTruthy()
  })

  it('keeps the value types beside it in the other slots', () => {
    mount()
    fireEvent.click(screen.getByTestId('widgets-create'))
    fireEvent.click(screen.getByTestId('create-slot-watch-accessoryCircular'))
    expect(screen.getByTestId('create-type-value')).toBeTruthy()
    fireEvent.click(screen.getByTestId('create-system-cluster'))
    fireEvent.click(screen.getByTestId('widget-save-bar-save'))
    expect(saved()).toMatchObject([{ place: 'watch', family: 'accessoryCircular', view: 'cluster' }])
  })

  it('goes back to what it shows, with the slot kept', () => {
    mount()
    fireEvent.click(screen.getByTestId('widgets-create'))
    fireEvent.click(screen.getByTestId('create-slot-home-large'))
    fireEvent.click(screen.getByTestId('create-system-offline'))
    fireEvent.click(screen.getByTestId('create-back'))
    expect(screen.getByTestId('create-system-offline')).toBeTruthy()
    expect(screen.queryByTestId('create-type-value')).toBeNull()
  })
})

describe('who may make which', () => {
  it.each(['not-admin', 'pending', 'unknown'] as const)('%s is told, not offered, the administrators ones', (verdict) => {
    as(verdict)
    mount()
    fireEvent.click(screen.getByTestId('widgets-create'))
    fireEvent.click(screen.getByTestId('create-slot-home-small'))
    expect(screen.getByTestId('create-system-batteries')).toBeTruthy()
    for (const view of ['summary', 'cluster', 'recordings']) expect(screen.queryByTestId(`create-system-${view}`)).toBeNull()
    expect(screen.getByTestId('create-system-admin-note').textContent).toContain(verdict === 'not-admin' ? 'for administrators only' : 'not known yet')
  })
})

describe('a stored one', () => {
  beforeEach(() => useSystemWidgetsStore.setState({ raw: [stored] }))

  it('is copied to another slot that can show it', () => {
    mount()
    expect(screen.getByTestId('widget-row-s1').textContent).toContain('Batteries · Small')
    fireEvent.click(screen.getByTestId('widget-row-s1'))
    fireEvent.click(screen.getByTestId('widget-duplicate'))
    fireEvent.click(screen.getByTestId('create-slot-home-large'))
    fireEvent.click(screen.getByTestId('widget-save-bar-save'))
    expect(saved()).toMatchObject([{ id: 's1', family: 'small' }, { name: 'Batteries 2', family: 'large' }])
  })

  it('is renamed on Save, not while typing, and refuses an empty name', () => {
    mount()
    fireEvent.click(screen.getByTestId('widget-row-s1'))
    fireEvent.change(screen.getByTestId('system-name'), { target: { value: ' ' } })
    fireEvent.click(screen.getByTestId('widget-save-bar-save'))
    expect(saved()).toMatchObject([{ name: 'Batteries' }])
    fireEvent.change(screen.getByTestId('system-name'), { target: { value: 'Low' } })
    expect(saved()).toMatchObject([{ name: 'Batteries' }])
    fireEvent.click(screen.getByTestId('widget-save-bar-save'))
    expect(saved()).toMatchObject([{ id: 's1', name: 'Low' }])
  })

  it('is deleted after the question', async () => {
    mount()
    fireEvent.click(screen.getByTestId('widget-row-s1'))
    fireEvent.click(screen.getByTestId('widget-delete'))
    await waitFor(() => expect(saved()).toEqual([]))
  })
})
