/**
 * @vitest-environment jsdom
 *
 * The camera controls and the person's alerts (planning#1504): the row that opens the camera's page, and
 * the round Notifications button, which is the person's own stop wherever the hub has it.
 */
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import React from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { alertCamera, alertRule, alertsHub, type AlertsHubOptions } from '../../../testing/alerts-hub.js'
import { hubCalls } from '../../../testing/hub-stub.js'
import { mountScreen } from '../../../testing/mount.js'
import { routerCalls } from '../../../testing/native-stubs/expo-router.js'
import { CameraAlertsLink } from '../CameraAlertsLink.js'
import { CameraSwitchGroup } from '../CameraSwitchGroup.js'

vi.mock('../../../connection/ConnectionProvider.js', async () => (await import('../../../testing/connection-stub.js')).connectionStubModule())

afterEach(cleanup)

const HOUSE_ROW = { id: 'notifications', label: 'Notifications', costWhenOff: 'Nobody is notified.', authority: 'x', available: true, unavailableReason: null, enabled: true, warning: null }
const calls = (path: string) => hubCalls().filter((call) => call.path === path)

function tile(stops: AlertsHubOptions['stops'], over: Readonly<Record<string, unknown>> = {}, admin = true): ReturnType<typeof vi.fn> {
  const onLeave = vi.fn()
  const { responses } = alertsHub({ admin, ...(stops === undefined ? {} : { stops }) })
  mountScreen(React.createElement(CameraSwitchGroup, { deviceId: 1, onLeave }), {
    hub: {
      ...responses,
      'pipelineOrchestrator.getCameraSwitches': { deviceId: 1, switches: [HOUSE_ROW] },
      'pipelineOrchestrator.setCameraSwitch': { deviceId: 1, switches: [{ ...HOUSE_ROW, enabled: false }] },
      ...over,
    },
  })
  return onLeave
}
const pushed = () => routerCalls().filter((call) => call.kind === 'push').map((call) => call.target)

describe('the round Notifications button', () => {
  it('is the own stop on a hub that has it: the house-wide switch is never pressed', async () => {
    tile({ stopped: [], muted: [] })
    await waitFor(() => expect(screen.getByRole('switch').getAttribute('aria-checked')).toBe('true'))
    fireEvent.click(screen.getByRole('switch'))
    await waitFor(() => expect(screen.getByRole('switch').getAttribute('aria-checked')).toBe('false'))
    expect(calls('notificationRules.setMyDeviceStop').map((call) => call.input)).toEqual([{ deviceId: 1, stopped: true }])
    expect(calls('pipelineOrchestrator.setCameraSwitch')).toHaveLength(0)
  })

  it('stays the administrator\'s switch on an older hub', async () => {
    tile(undefined)
    await waitFor(() => expect(screen.getByRole('switch').getAttribute('aria-checked')).toBe('true'))
    await waitFor(() => expect(calls('notificationRules.listMyDeviceStops').length).toBeGreaterThan(0))
    fireEvent.click(await screen.findByRole('switch'))
    await waitFor(() => expect(calls('pipelineOrchestrator.setCameraSwitch')).toHaveLength(1))
  })

  it('is an ordinary person\'s own stop too, and the only one of the group they get', async () => {
    tile({ stopped: [], muted: [] }, {}, false)
    await waitFor(() => expect(screen.getByRole('switch', { name: 'Notifications' }).getAttribute('aria-checked')).toBe('true'))
    fireEvent.click(screen.getByRole('switch'))
    await waitFor(() => expect(screen.getByRole('switch').getAttribute('aria-checked')).toBe('false'))
    expect(calls('notificationRules.setMyDeviceStop').map((call) => call.input)).toEqual([{ deviceId: 1, stopped: true }])
    expect(calls('pipelineOrchestrator.setCameraSwitch')).toHaveLength(0)
  })

  it('is not an ordinary person\'s on an older hub', async () => {
    tile(undefined, {}, false)
    await waitFor(() => expect(calls('notificationRules.listMyDeviceStops').length).toBeGreaterThan(0))
    await act(async () => new Promise((resolve) => setTimeout(resolve, 20)))
    expect(screen.queryByText('Notifications')).toBeNull()
  })

  it.each([true, false])('muted for the whole house it opens the camera\'s alerts, and switches nothing (administrator: %s)', async (admin) => {
    const onLeave = tile({ stopped: [], muted: [1] }, {}, admin)
    await waitFor(() => expect(screen.getByRole('button', { name: 'Notifications' })).toBeTruthy())
    fireEvent.click(screen.getByRole('button', { name: 'Notifications' }))
    expect(onLeave).toHaveBeenCalledTimes(1)
    expect(pushed()).toEqual([{ pathname: '/alerts/[id]', params: { id: '1' } }])
    expect(calls('notificationRules.setMyDeviceStop')).toHaveLength(0)
    expect(calls('pipelineOrchestrator.setCameraSwitch')).toHaveLength(0)
  })

  it('cannot be pressed while the stop could not be read: neither switch is asked for', async () => {
    tile({ stopped: [], muted: [] }, { 'notificationRules.listMyDeviceStops': () => { throw new Error('down') } })
    const button = await screen.findByRole('button', { name: 'Notifications' })
    fireEvent.click(button)
    expect(calls('notificationRules.setMyDeviceStop')).toHaveLength(0)
    expect(calls('pipelineOrchestrator.setCameraSwitch')).toHaveLength(0)
  })
})

describe('the row to the camera\'s alerts', () => {
  const link = (options: AlertsHubOptions, onLeave = vi.fn()) => {
    mountScreen(React.createElement(CameraAlertsLink, { deviceId: 1, onLeave }), {
      hub: alertsHub({ cameras: [alertCamera(1, 'Porch')], ...options }).responses,
    })
    return onLeave
  }

  it('counts the ones that are on, closes the sheet and opens the page', async () => {
    const onLeave = link({ rules: [alertRule('a', 'A'), alertRule('b', 'B', { enabled: false })] })
    await screen.findByText('1 active')
    fireEvent.click(screen.getByTestId('camera-controls-alerts-link'))
    expect(onLeave).toHaveBeenCalledTimes(1)
    expect(routerCalls().filter((call) => call.kind === 'push').map((call) => call.target)).toEqual([{ pathname: '/alerts/[id]', params: { id: '1' } }])
  })

  it('says it is stopped rather than counting what does not arrive', async () => {
    link({ rules: [alertRule('a', 'A')], stops: { stopped: [1], muted: [] } })
    await screen.findByText('Stopped')
  })
})
