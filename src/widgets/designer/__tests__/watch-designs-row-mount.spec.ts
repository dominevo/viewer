/**
 * @vitest-environment jsdom
 *
 * The widgets page says what became of the designs sent to the watch, only while a design is placed there and the
 * binary can tell; "Send again" sends them and the row follows the native events.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import React from 'react'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { Platform } from 'react-native'

import { ThemeProvider } from '../../../theme/theme-provider.js'
import '../../../app/i18n.js'
import { useWidgetDesignsStore } from '../../../store/widget-designs-store.js'
import { stationGauge } from '../fixtures/designer-fixtures.js'
import { designFromDraft } from '../widget-draft.js'
import { WidgetsPage } from '../WidgetsPage.js'

vi.stubGlobal('__DEV__', true)
const kit = vi.hoisted(() => ({
  canSendWatchDesigns: true,
  sendWatchDesigns: vi.fn<() => Promise<unknown>>(),
  watchDesignsState: vi.fn<() => Promise<unknown>>(),
  listeners: new Set<(body: unknown) => void>(),
  subscribeWatchProbeResults: (listener: (body: unknown) => void): (() => void) => {
    kit.listeners.add(listener)
    return () => kit.listeners.delete(listener)
  },
}))
vi.mock('dominevo-push-kit', () => kit)
vi.mock('expo-modules-core', () => ({ requireOptionalNativeModule: () => null }))
vi.mock('expo-router', () => ({ useNavigation: () => ({ dispatch: vi.fn() }) }))
vi.mock('expo-router/react-navigation', () => ({ usePreventRemove: () => undefined }))
vi.mock('../../../components/ui/confirm.js', () => ({ useConfirm: () => vi.fn() }))
vi.mock('../../../components/device-value-picker/use-device-search.js', () => ({ useResolvedDevices: () => ({ result: undefined, isError: false }) }))
vi.mock('../../grid-presets/GridPresetsSection.js', () => ({ GridPresetsSection: () => null }))
vi.mock('../../grid-presets/GridPresetsPage.js', () => ({ GridPresetsPage: () => null }))
vi.mock('../../lock-calendar/LockCalendarSection.js', () => ({ LockCalendarSection: () => null }))
vi.mock('../../app-shortcuts/AppShortcutSection.js', () => ({ AppShortcutSection: () => null }))
vi.mock('../../lock-calendar/LockCalendarPage.js', () => ({ LockCalendarPage: () => null }))

const state = (status: string, sentAt: number): Record<string, unknown> => ({ kind: 'watch-designs-state', status, sentAt, count: 1 })
const mount = (): void => void render(React.createElement(ThemeProvider, null, React.createElement(WidgetsPage)))

beforeEach(() => {
  vi.spyOn(Platform, 'OS', 'get').mockReturnValue('ios')
  kit.canSendWatchDesigns = true
  kit.watchDesignsState.mockResolvedValue(state('waiting', 1000))
  kit.sendWatchDesigns.mockResolvedValue(state('waiting', 2000))
  useWidgetDesignsStore.setState({ raw: [designFromDraft(stationGauge())] })
})
afterEach(() => {
  cleanup()
  kit.sendWatchDesigns.mockReset()
  kit.watchDesignsState.mockReset()
  kit.listeners.clear()
  useWidgetDesignsStore.setState({ raw: undefined })
})

describe('the watch sync row', () => {
  it('shows the last send, follows the delivery, and sends again', async () => {
    mount()
    const row = await screen.findByTestId('watch-designs-row')
    expect(row.textContent).toContain('waiting for the watch')
    act(() => kit.listeners.forEach((listener) => listener(state('delivered', 1000))))
    expect(screen.getByTestId('watch-designs-row').textContent).toContain('Delivered')
    fireEvent.click(screen.getByTestId('watch-designs-send'))
    await waitFor(() => expect(screen.getByTestId('watch-designs-row').textContent).toContain('waiting for the watch'))
    expect(kit.sendWatchDesigns).toHaveBeenCalledTimes(1)
  })

  it('keeps a delivery heard before the call answered', async () => {
    mount()
    await screen.findByTestId('watch-designs-row')
    kit.sendWatchDesigns.mockImplementation(async () => {
      kit.listeners.forEach((listener) => listener(state('delivered', 2000)))
      return state('waiting', 2000)
    })
    await act(async () => void fireEvent.click(screen.getByTestId('watch-designs-send')))
    await waitFor(() => expect(screen.getByTestId('watch-designs-row').textContent).toContain('Delivered'))
  })

  it('is not there without a design on the watch, nor on a binary that cannot tell', async () => {
    useWidgetDesignsStore.setState({ raw: [designFromDraft({ ...stationGauge(), place: 'home' })] })
    mount()
    await act(async () => undefined)
    expect(kit.watchDesignsState).not.toHaveBeenCalled()
    expect(screen.queryByTestId('watch-designs-row')).toBeNull()
    cleanup()
    kit.canSendWatchDesigns = false
    useWidgetDesignsStore.setState({ raw: [designFromDraft(stationGauge())] })
    mount()
    await act(async () => new Promise((resolve) => setTimeout(resolve, 20)))
    expect(screen.queryByTestId('watch-designs-row')).toBeNull()
  })
})
