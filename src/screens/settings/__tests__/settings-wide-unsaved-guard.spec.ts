/**
 * @vitest-environment jsdom
 *
 * A wide Settings window replaces the open page in place, which no route removal guards: with an editor holding
 * unsaved edits the switch asks first, and only a "leave" answer sets the page parameter (planning#1353).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, screen } from '@testing-library/react'
import React from 'react'

import { mountScreen } from '../../../testing/mount.js'
import { deliverLayout } from '../../../testing/layout-control.js'
import { setTestPlatform } from '../../../testing/platform-control.js'
import { resetRouterStub, routerCalls } from '../../../testing/native-stubs/expo-router.js'
import { DEVICE_SETTINGS_DEFAULTS, useDeviceSettingsStore } from '../../../store/device-settings-store.js'
import { useUnsavedChangesGuard } from '../../../hooks/unsaved-changes-guard.js'
import { GeneralSettingsScreen } from '../../GeneralSettingsScreen.js'

const confirm = vi.fn<(options: unknown) => Promise<boolean>>()

vi.mock('../../../components/ui/confirm.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../components/ui/confirm.js')>()),
  useConfirm: () => confirm,
}))
vi.mock('../../../connection/ConnectionProvider.js', async () =>
  (await import('../../../testing/connection-stub.js')).connectionStubModule(),
)

const HUB = { 'auth.me': { id: 'u1', username: 'operator', isAdmin: true } }
const setParamsCalls = () => routerCalls().filter((c) => c.kind === 'setParams')

beforeEach(() => {
  setTestPlatform('web')
  resetRouterStub()
  confirm.mockReset()
  useDeviceSettingsStore.setState({ settings: DEVICE_SETTINGS_DEFAULTS, hydrated: true })
  mountScreen(React.createElement(GeneralSettingsScreen), { hub: HUB })
  deliverLayout(document.body, { width: 1400, height: 900 })
})
afterEach(() => {
  cleanup()
  useUnsavedChangesGuard.setState({ dirtyCount: 0 })
  setTestPlatform('ios')
})

describe('wide Settings page switch with unsaved edits', () => {
  it('asks before the page changes, and changes it only on leave', async () => {
    useUnsavedChangesGuard.setState({ dirtyCount: 1 })
    confirm.mockResolvedValue(true)
    await act(async () => {
      fireEvent.click(screen.getByTestId('settings-app-diagnostics'))
    })
    expect(confirm).toHaveBeenCalledTimes(1)
    expect(setParamsCalls()).toHaveLength(1)
  })

  it('keeps the page when the operator stays', async () => {
    useUnsavedChangesGuard.setState({ dirtyCount: 1 })
    confirm.mockResolvedValue(false)
    await act(async () => {
      fireEvent.click(screen.getByTestId('settings-app-diagnostics'))
    })
    expect(confirm).toHaveBeenCalledTimes(1)
    expect(setParamsCalls()).toHaveLength(0)
  })

  it('switches without asking when nothing is unsaved', async () => {
    await act(async () => {
      fireEvent.click(screen.getByTestId('settings-app-diagnostics'))
    })
    expect(confirm).not.toHaveBeenCalled()
    expect(setParamsCalls()).toHaveLength(1)
  })
})
