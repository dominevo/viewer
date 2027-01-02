/**
 * @vitest-environment jsdom
 *
 * The widgets page reads two lists (planning#1667): it says "no widgets" only when both were read, and lists the system
 * widgets this build cannot draw so that they can be deleted.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import React from 'react'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'

import { ThemeProvider } from '../../../theme/theme-provider.js'
import '../../../app/i18n.js'
import { LOCAL_ONLY_STATUS, useAccountSyncStore } from '../../../account/account-sync-store.js'
import { useSystemWidgetsStore } from '../../../store/system-widgets-store.js'
import { WIDGET_DESIGNS_MAX, useWidgetDesignsStore } from '../../../store/widget-designs-store.js'
import { WidgetsPage } from '../../designer/WidgetsPage.js'
import { systemDesignOf } from '../system-widget.js'

vi.stubGlobal('__DEV__', true)
vi.mock('expo-modules-core', () => ({ requireOptionalNativeModule: () => null }))
vi.mock('expo-router', () => ({ useNavigation: () => ({ dispatch: vi.fn() }) }))
vi.mock('expo-router/react-navigation', () => ({ usePreventRemove: () => undefined }))
vi.mock('../../../components/ui/confirm.js', () => ({ useConfirm: () => () => Promise.resolve(true) }))
vi.mock('../../../data/use-me.js', () => ({ useAdminVerdict: () => 'admin' }))
vi.mock('../../../components/device-value-picker/use-device-search.js', () => ({ useResolvedDevices: () => ({ result: undefined, isError: false }) }))
vi.mock('../../designer/WatchDesignsRow.js', () => ({ WatchDesignsRow: () => null }))
vi.mock('../../grid-presets/GridPresetsSection.js', () => ({ GridPresetsSection: () => null }))
vi.mock('../../grid-presets/GridPresetsPage.js', () => ({ GridPresetsPage: () => null }))
vi.mock('../../lock-calendar/LockCalendarSection.js', () => ({ LockCalendarSection: () => null }))
vi.mock('../../app-shortcuts/AppShortcutSection.js', () => ({ AppShortcutSection: () => null }))
vi.mock('../../lock-calendar/LockCalendarPage.js', () => ({ LockCalendarPage: () => null }))

const system = systemDesignOf({ id: 's1', name: 'Batteries', place: 'home', family: 'small', view: 'batteries' })
const later = { ...system, id: 's2', name: 'From later', sources: [{ key: 'main', kind: 'system', view: 'later' }] }
const mount = () => render(React.createElement(ThemeProvider, null, React.createElement(WidgetsPage)))
const hold = (designs: unknown, systems: unknown): void => {
  useWidgetDesignsStore.setState({ raw: designs })
  useSystemWidgetsStore.setState({ raw: systems })
}
const failed = (): void => useAccountSyncStore.setState({ status: { state: 'error', lastSyncedAt: null, error: 'unreachable' } })
const canCreate = (): boolean => screen.getByTestId('widgets-create').getAttribute('aria-disabled') !== 'true' && !screen.getByTestId('widgets-create').hasAttribute('disabled')

beforeEach(() => useAccountSyncStore.setState({ status: LOCAL_ONLY_STATUS }))
afterEach(() => {
  cleanup()
  hold(undefined, undefined)
})

describe('a list that was not read', () => {
  it.each([
    ['system', [], undefined],
    ['designs', undefined, []],
  ] as const)('the %s one: the page waits, and does not say there are none', (_which, designs, systems) => {
    hold(designs, systems)
    mount()
    expect(screen.queryByTestId('widgets-empty')).toBeNull()
    expect(screen.getByTestId('widgets-not-ready').textContent).toContain('Loading your widgets')
    cleanup()
    failed()
    mount()
    expect(screen.getByTestId('widgets-not-ready').textContent).toContain("can't be reached")
  })

  it('is told beside the entries of the other one, and nothing is created meanwhile', () => {
    hold(undefined, [system])
    failed()
    mount()
    expect(screen.getByTestId('widget-row-s1')).toBeTruthy()
    expect(screen.getByTestId('widgets-not-ready-note').textContent).toContain('could not be loaded')
    expect(canCreate()).toBe(false)
  })

  it('says there are none once both were read', () => {
    hold([], [])
    mount()
    expect(screen.getByTestId('widgets-empty')).toBeTruthy()
    expect(screen.queryByTestId('widgets-not-ready')).toBeNull()
  })
})

describe('a system widget this build cannot draw', () => {
  it('is listed for what it is, and Delete takes it alone out of its own list', async () => {
    hold([], [system, later])
    mount()
    expect(screen.getByTestId('widget-refused-s2').textContent).toContain('From later')
    expect(screen.getByTestId('widget-refused-s2').textContent).not.toContain('had a place')
    fireEvent.click(screen.getByTestId('widget-refused-delete-s2'))
    await waitFor(() => expect(useSystemWidgetsStore.getState().raw).toEqual([system]))
    expect(useWidgetDesignsStore.getState().raw).toEqual([])
  })

  it('counts toward the limit', () => {
    hold([], Array.from({ length: WIDGET_DESIGNS_MAX }, (_, index) => ({ ...later, id: `n${String(index)}` })))
    mount()
    expect(screen.getByTestId('widgets-full-note')).toBeTruthy()
  })
})
