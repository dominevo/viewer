/**
 * @vitest-environment jsdom
 *
 * `RemoteSheet` mounted: the pad it shares with the kit keeps the sheet's own words and behaviour.
 */
import { act, cleanup, fireEvent, screen } from '@testing-library/react'
import React from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { resetStubConnection } from '../../../testing/connection-stub.js'
import { hubCalls } from '../../../testing/hub-stub.js'
import { mountScreen } from '../../../testing/mount.js'
import { RemoteSheet } from '../RemoteSheet.js'

vi.mock('../../../connection/ConnectionProvider.js', async () =>
  (await import('../../../testing/connection-stub.js')).connectionStubModule(),
)

const LAYOUT = { columns: 1, rows: 1, buttons: [{ id: 'mu', row: 0, col: 0, rowSpan: 1, colSpan: 1, role: 'mute' }], groups: [] }
const hub = (extra: Record<string, unknown> = {}): Record<string, unknown> => ({
  'auth.me': { id: 'u1', username: 'tester', isAdmin: true },
  'mediaPlayerCommands.describe': { roles: [{ role: 'mute', resolution: 'native' }], power: 'none', sources: [] },
  'remote.getLayout': LAYOUT,
  'remote.sendCommand': { status: 'sent' },
  ...extra,
})

const mount = (responses: Record<string, unknown>): void => {
  mountScreen(React.createElement(RemoteSheet, { deviceId: 5, deviceName: 'TV', onClose: () => undefined }), { hub: responses })
}
const settle = (): Promise<void> => act(async () => { await vi.advanceTimersByTimeAsync(50) })

beforeEach(() => vi.useFakeTimers())
afterEach(() => {
  cleanup()
  resetStubConnection()
  vi.useRealTimers()
})

describe('RemoteSheet', () => {
  it('draws the saved layout, a press is sent, a refusal is said', async () => {
    mount(hub({ 'remote.sendCommand': { status: 'refused', reason: 'unbound-role' } }))
    await settle()
    fireEvent.click(screen.getByTestId('remote-key-mu'))
    await settle()
    expect(hubCalls().filter((c) => c.path === 'remote.sendCommand')).toHaveLength(1)
    expect(screen.getByRole('alert').textContent).toBe('That button has no command yet.')
  })

  it('says nothing while the reads are out, and no layout once they answered with none', async () => {
    mount(hub({ 'remote.getLayout': () => new Promise(() => undefined) }))
    await settle()
    expect(document.body.textContent).not.toContain('This device has no remote layout yet.')
    cleanup()
    mount(hub({ 'remote.getLayout': null }))
    await settle()
    expect(document.body.textContent).toContain('This device has no remote layout yet.')
  })
})
