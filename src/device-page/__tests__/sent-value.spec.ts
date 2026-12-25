/**
 * @vitest-environment jsdom
 *
 * What was just sent stays on the control until the device reports, or for a bounded wait; then the device's own value is shown.
 */
import type { HeroControl, HeroModel } from '@dominevo/types'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import React from 'react'

import { DeviceDetailBody } from '../../screens/DeviceDetailBody.js'
import { hubCalls, type HubResponses } from '../../testing/hub-stub.js'
import { mountScreen } from '../../testing/mount.js'
import { cover, humidifier, waterHeater } from '../fixtures/device-models.js'
import { SENT_VALUE_WAIT_MS } from '../use-page-commands.js'

vi.mock('../../connection/ConnectionProvider.js', async () => (await import('../../testing/connection-stub.js')).connectionStubModule())

let served: HeroModel = cover
function open(model: HeroModel, hub: HubResponses): void {
  vi.useFakeTimers({ shouldAdvanceTime: true })
  served = model
  mountScreen(React.createElement(DeviceDetailBody, { deviceId: model.deviceId, deviceName: model.name }), {
    hub: {
      'auth.me': { id: 'u2', username: 'guest', isAdmin: false },
      'deviceManager.listAll': [{ id: model.deviceId, name: model.name, type: model.type, online: true, features: [] }],
      'heroLayout.getHeroModel': () => served,
      ...hub,
    },
  })
}
const at = (value: number): HeroModel => ({ ...cover, rows: cover.rows.map((r) => ({ ...r, controls: r.controls.map((c): HeroControl => (c.kind === 'slider' && c.id === 'cover.position' ? { ...c, value } : c)) })) })
const shown = (): string | null => screen.getByTestId('device-page-cover.position').getAttribute('aria-valuenow')
const pass = (ms: number): Promise<void> => act(async () => void (await vi.advanceTimersByTimeAsync(ms)))
const sent = (path: string): number => hubCalls().filter((c) => c.path === path).length
const step = async (): Promise<void> => {
  fireEvent.keyDown(await screen.findByTestId('device-page-cover.position'), { key: 'ArrowRight' })
  await waitFor(() => expect(sent('cover.setPosition')).toBe(1))
}

afterEach(() => {
  vi.useRealTimers()
  cleanup()
})

describe('a level that was sent', () => {
  it('stays while the device still reports the old one, then the wait ends and the true value is read', async () => {
    open(cover, { 'cover.setPosition': {} })
    await step()
    await pass(500)
    expect(shown()).toBe('61')
    const reads = sent('heroLayout.getHeroModel')
    await pass(SENT_VALUE_WAIT_MS)
    expect(shown()).toBe('60')
    expect(sent('heroLayout.getHeroModel')).toBeGreaterThan(reads)
  })

  it('gives way to whatever the device reports, and does not come back', async () => {
    open(cover, { 'cover.setPosition': () => { served = at(60.5); return {} } })
    await step()
    await waitFor(() => expect(shown()).toBe('60.5'))
    expect(shown()).toBe('60.5')
  })

  it('is let go at once when the command is refused', async () => {
    open(cover, { 'cover.setPosition': () => { throw new Error('The motor is blocked') } })
    await step()
    expect(await screen.findByText(/The motor is blocked/)).toBeTruthy()
    expect(shown()).toBe('60')
  })
})

it('a choice and a switch keep what was sent too', async () => {
  open(waterHeater, { 'waterHeater.setOperationMode': {} })
  const fillOf = (name: string): string => getComputedStyle(screen.getByRole('button', { name })).backgroundColor
  await screen.findByRole('button', { name: 'Boost' })
  const chosen = fillOf('Eco')
  expect(fillOf('Boost')).not.toBe(chosen)
  fireEvent.click(screen.getByRole('button', { name: 'Boost' }))
  await pass(500)
  expect(fillOf('Boost')).toBe(chosen)
  await pass(SENT_VALUE_WAIT_MS + 500)
  expect(fillOf('Eco')).toBe(chosen)
  cleanup()
  open(humidifier, { 'humidifier.setOn': {} })
  fireEvent.click(await screen.findByTestId('device-page-humidifier.off'))
  await pass(500)
  expect(screen.getByTestId('device-page-humidifier.on')).toBeTruthy()
  await pass(SENT_VALUE_WAIT_MS + 500)
  expect(screen.getByTestId('device-page-humidifier.off')).toBeTruthy()
})
