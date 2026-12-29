/**
 * @vitest-environment jsdom
 *
 * The place of the answered call (planning#909): it draws the screen an app filled in, and with none, or one that does
 * not load, the call can still be hung up.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import React from 'react'

import { log } from '../../lib/logger.js'
import { contribute, type CallScreenProps } from '../../shell/contributions.js'
import { mountScreen } from '../../testing/mount.js'
import { CallPlace } from '../CallPlace.js'

const kit = vi.hoisted(() => ({ stopRingTalkService: vi.fn(() => Promise.resolve()), endRingCall: vi.fn(() => Promise.resolve()) }))
vi.mock('dominevo-push-kit', () => kit)
vi.mock('../../connection/ConnectionProvider.js', async () =>
  (await import('../../testing/connection-stub.js')).connectionStubModule(),
)

const open = () => mountScreen(React.createElement(CallPlace, { deviceId: 7, callId: 'call-1' }))
const NOT_AVAILABLE = /app that shows the camera has not loaded/

async function hangsUp(): Promise<void> {
  fireEvent.click(screen.getByTestId('call-hangup'))
  await waitFor(() => expect(kit.endRingCall).toHaveBeenCalledWith('call-1'))
  expect(kit.stopRingTalkService).toHaveBeenCalledTimes(1)
}

beforeEach(() => vi.clearAllMocks())
afterEach(() => { cleanup(); vi.restoreAllMocks() })

describe('the place of the answered call', () => {
  // First: a place that was filled stays filled.
  it('with no screen it says so, hangs the call up, and gives way to the screen when it comes', async () => {
    const warn = vi.spyOn(log, 'warn')
    open()
    expect(screen.getByText(NOT_AVAILABLE)).toBeTruthy()
    expect(warn).toHaveBeenCalledWith('shell', expect.any(String), { place: 'callScreen' })
    await hangsUp()
    act(() => contribute({ callScreen: ({ deviceId, callId }: CallScreenProps) => React.createElement('div', { 'data-testid': 'filled' }, `${deviceId} ${callId}`) }))
    expect(screen.getByTestId('filled').textContent).toBe('7 call-1')
    expect(screen.queryByText(NOT_AVAILABLE)).toBeNull()
  })

  it('with a screen that does not load it says so, and hangs the call up', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const warn = vi.spyOn(log, 'warn')
    contribute({ callScreen: React.lazy<React.ComponentType<CallScreenProps>>(() => Promise.reject(new Error('the file is gone'))) })
    open()
    await waitFor(() => expect(screen.getByText(NOT_AVAILABLE)).toBeTruthy())
    expect(warn).toHaveBeenCalledWith('ring', expect.any(String), { tags: { deviceId: 7 }, error: 'the file is gone' })
    await hangsUp()
  })
})
