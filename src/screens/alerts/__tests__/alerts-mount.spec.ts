/**
 * @vitest-environment jsdom
 *
 * The Alerts pages over the real hooks, with only the wire faked (planning#1504).
 */
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import React from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { alertCamera, alertRule, alertsHub, field, type AlertsHubOptions } from '../../../testing/alerts-hub.js'
import { emitFocus } from '../../../testing/focus-control.js'
import { hubCalls } from '../../../testing/hub-stub.js'
import { mountScreen } from '../../../testing/mount.js'
import { routerCalls } from '../../../testing/native-stubs/expo-router.js'
import { AlertsScreen } from '../AlertsScreen.js'
import { CameraAlertsScreen } from '../CameraAlertsScreen.js'

vi.mock('../../../connection/ConnectionProvider.js', async () => (await import('../../../testing/connection-stub.js')).connectionStubModule())

afterEach(cleanup)

const CAMERAS = [alertCamera(1, 'Porch'), alertCamera(2, 'Garden'), alertCamera(3, 'Attic')]
const PERSON = alertRule('person', 'Person at the door')
const ANIMAL = alertRule('animal', 'Animal', { enabled: false, conditions: { classes: ['animal'], devices: [1] } })
const TRIGGER = alertRule('night', 'Night alarm', { conditions: { classes: ['person'], devices: [1, 2] }, actions: { onTrigger: ['a1'] } })
const TRIGGER_ACTION = { id: 'a1', name: 'Set it off', steps: [{ kind: 'command', actionId: 'alarm.trigger', target: { deviceId: 9 } }] }

const list = (options: AlertsHubOptions) => mountScreen(React.createElement(AlertsScreen), { hub: alertsHub({ cameras: CAMERAS, ...options }).responses })
const page = (options: AlertsHubOptions) => mountScreen(React.createElement(CameraAlertsScreen, { deviceId: 1 }), { hub: alertsHub({ cameras: CAMERAS, ...options }).responses })
const calls = (path: string) => hubCalls().filter((call) => call.path === path)
const ruleWrites = () => hubCalls().filter((call) => field(call.input, 'action') === 'nc.updateRule')
const pushed = () => routerCalls().filter((call) => call.kind === 'push').map((call) => call.target)
const ARMED = alertRule('armed', 'Away', { conditions: { classes: ['person'], devices: [1], deviceState: { deviceId: 9, states: ['armed_away'] } } })
const switchNamed = (name: string): HTMLInputElement => {
  const found = screen.getByRole('switch', { name })
  if (!(found instanceof HTMLInputElement)) throw new Error('not a switch')
  return found
}
function pressDialog(label: string): void {
  const dialog = document.body.querySelector<HTMLElement>('[role="alert"]')
  if (dialog === null) throw new Error('no confirmation on screen')
  fireEvent.click(within(dialog).getByText(label))
}
const STOP = 'Alerts from this camera'

describe('the list', () => {
  it('says what each camera alerts for and how many are off, and opens its page', async () => {
    list({ rules: [PERSON, ANIMAL] })
    const row = await screen.findByTestId('alerts-camera-1')
    expect(row.textContent).toContain('Person · 1\u00a0off')
    expect(screen.queryByTestId('alerts-camera-2')).toBeNull()
    fireEvent.click(screen.getByText('Without alerts'))
    expect(screen.getByTestId('alerts-camera-2')).toBeTruthy()
    fireEvent.click(row)
    expect(pushed()).toEqual([{ pathname: '/alerts/[id]', params: { id: '1' } }])
  })

  it('a camera the person stopped, and one an administrator switched off, say so differently', async () => {
    const garden = alertRule('garden', 'Garden person', { conditions: { classes: ['person'], devices: [2] } })
    list({ rules: [PERSON, garden], stops: { stopped: [1], muted: [2] } })
    await waitFor(() => expect(screen.getByTestId('alerts-camera-1').textContent).toContain('Stopped on your phones'))
    expect(screen.getByTestId('alerts-camera-2').textContent).toContain('Switched off by an administrator')
  })

  it('a list that could not be read is a failure with a retry, never "no camera alerts you"', async () => {
    const { responses } = alertsHub({ cameras: CAMERAS })
    mountScreen(React.createElement(AlertsScreen), { hub: { ...responses, 'addons.custom': () => { throw new Error('down') } } })
    await screen.findByTestId('alerts-failed')
    expect(screen.queryByText('No camera alerts you.')).toBeNull()
  })

  it('asks before switching an alarm rule off, and does nothing when the answer is no', async () => {
    list({ rules: [TRIGGER], admin: true, actions: [TRIGGER_ACTION] })
    const alarm = await screen.findByTestId('alerts-alarm')
    expect(alarm.textContent).toContain('Person · 2\u00a0cameras · 2\u00a0destinations')
    fireEvent.click(switchNamed('Night alarm'))
    await screen.findByText('Switch off “Night alarm”?')
    expect(document.body.textContent).toContain('what it reports now (person, 2\u00a0cameras) will no longer set it off')
    expect(ruleWrites()).toHaveLength(0)
    pressDialog('Cancel')
    await waitFor(() => expect(document.body.querySelector('[role="alert"]')).toBeNull())
    expect(ruleWrites()).toHaveLength(0)
    fireEvent.click(switchNamed('Night alarm'))
    await screen.findByText('Switch off “Night alarm”?')
    pressDialog('Switch off')
    await waitFor(() => expect(switchNamed('Night alarm').checked).toBe(false))
    // Switching it back on is not a loss: nothing to ask.
    fireEvent.click(switchNamed('Night alarm'))
    await waitFor(() => expect(ruleWrites()).toHaveLength(2))
  })

  it('a rule that waits for the armed state is one of the alarm for anybody: asked first, never on the camera', async () => {
    list({ rules: [ARMED] })
    const alarm = await screen.findByTestId('alerts-alarm')
    expect(alarm.textContent).toContain('Alarm')
    expect(alarm.textContent).toContain('Person · only while armed · 2\u00a0destinations')
    expect(screen.queryByTestId('alerts-camera-1')).toBeNull()
    fireEvent.click(switchNamed('Away'))
    await screen.findByText('Switch off “Away”?')
    expect(ruleWrites()).toHaveLength(0)
  })

  it('the alarm\'s heading is true of a rule about disarming too', async () => {
    list({ rules: [alertRule('dis', 'Disarmed', { delivery: 'system-event', conditions: { systemEvent: { kinds: ['alarm-disarmed'] } } })] })
    expect((await screen.findByTestId('alerts-alarm')).textContent).not.toContain('only while armed')
  })

  it('who is asking could not be read: a failure whose retry asks again, never "no camera alerts you"', async () => {
    const own = { ...PERSON, ownerUserId: 'u1' }
    const { responses } = alertsHub({ cameras: CAMERAS, rules: [own] })
    let down = true
    mountScreen(React.createElement(AlertsScreen), {
      hub: { ...responses, 'auth.me': () => { if (down) throw new Error('down'); return responses['auth.me'] } },
    })
    const failed = await screen.findByTestId('alerts-failed')
    expect(screen.queryByText('No camera alerts you.')).toBeNull()
    down = false
    fireEvent.click(within(failed).getByText('Retry'))
    await screen.findByTestId('alerts-camera-1')
  })

  it('reads the rules again when the page comes back in front', async () => {
    let rules = [PERSON]
    const { responses } = alertsHub({ cameras: CAMERAS })
    mountScreen(React.createElement(AlertsScreen), {
      hub: { ...responses, 'addons.custom': (input?: unknown) => { if (field(input, 'action') === 'nc.listRules') return { rules }; throw new Error('NOT_FOUND') } },
    })
    await screen.findByTestId('alerts-camera-1')
    rules = [PERSON, alertRule('new', 'New one', { conditions: { classes: ['person'], devices: [2] } })]
    act(() => emitFocus())
    await screen.findByTestId('alerts-camera-2')
  })

  it('the Actions an administrator could not read can be read again', async () => {
    const { responses } = alertsHub({ cameras: CAMERAS, rules: [TRIGGER], admin: true })
    let down = true
    mountScreen(React.createElement(AlertsScreen), {
      hub: { ...responses, 'actions.list': () => { if (down) throw new Error('down'); return [TRIGGER_ACTION] } },
    })
    await screen.findByTestId('alerts-alarm-unread')
    down = false
    fireEvent.click(screen.getByTestId('alerts-alarm-retry'))
    await screen.findByTestId('alerts-alarm')
    expect(screen.queryByTestId('alerts-alarm-unread')).toBeNull()
  })

  it('says of a rule, and of a camera with only such rules, that it is not sent to this person', async () => {
    const other = alertRule('other', 'Garden person', { conditions: { classes: ['person'], devices: [2, 3] }, targets: [{ targetId: 'theirs' }] })
    const family = alertRule('family', 'Porch person', { targets: [{ targetId: 'family' }] })
    list({ rules: [other, family], admin: true, ownTargets: ['mine'], groups: { family: ['mine', 'theirs'] } })
    await waitFor(() => expect(screen.getByTestId('alerts-camera-2').textContent).toContain('Person · not\u00a0sent\u00a0to\u00a0you'))
    expect(screen.getByTestId('alert-rule-other').textContent).toContain('1\u00a0destination · not\u00a0sent\u00a0to\u00a0you')
    // It reaches a group this person is in.
    expect(screen.getByTestId('alerts-camera-1').textContent).not.toContain('sent')
  })

  it('leads to the Notifications app for the rest', async () => {
    list({})
    fireEvent.click(await screen.findByTestId('alerts-notifications-app'))
    expect(JSON.stringify(pushed())).toContain('notifications')
  })
})

describe('a person who is not an administrator', () => {
  it('has no switch on a rule the hub would not let them change; it says when it is off, and opens', async () => {
    page({ rules: [PERSON, { ...ANIMAL, name: 'House animals', readOnly: true }] })
    const row = await screen.findByTestId('alert-rule-animal')
    expect(row.textContent).toContain('Off · Animal')
    expect(screen.queryByRole('switch', { name: 'House animals' })).toBeNull()
    expect(switchNamed('Person at the door').checked).toBe(true)
    fireEvent.click(row)
    expect(JSON.stringify(pushed())).toContain('animal')
    expect(calls('actions.list')).toHaveLength(0)
  })

  it('is not told "not sent to you" of a destination that may be a group they are in', async () => {
    list({ rules: [{ ...PERSON, targets: [{ targetId: 'someone' }] }], ownTargets: ['mine'], groups: {} })
    await screen.findByTestId('alerts-camera-1')
    await waitFor(() => expect(calls('integrationInstances.listInstances').length).toBeGreaterThan(0))
    await act(async () => new Promise((resolve) => setTimeout(resolve, 20)))
    expect(screen.getByTestId('alerts-camera-1').textContent).not.toContain('sent')
    expect(calls('integrationInstances.listInstances').some((call) => field(call.input, 'addonId') === 'core-notifier')).toBe(false)
  })

  it('sees the true number of cameras of a rule that also covers one they may not see', async () => {
    mountScreen(React.createElement(AlertsScreen), {
      hub: alertsHub({ cameras: [alertCamera(1, 'Porch')], rules: [alertRule('two', 'Two', { conditions: { classes: ['person'], devices: [1, 2] } })] }).responses,
    })
    expect((await screen.findByTestId('alerts-several')).textContent).toContain('2\u00a0cameras')
  })

  it('is told that a rule may set the alarm off when that cannot be checked', async () => {
    page({ rules: [{ ...TRIGGER, ownerUserId: 'u1' }] })
    await screen.findByTestId('alert-rule-night')
    fireEvent.click(switchNamed('Night alarm'))
    await screen.findByText('It may set the alarm off: that could not be checked from here.')
    expect(ruleWrites()).toHaveLength(0)
  })
})

describe('one camera', () => {
  it('names the zone, and says how many cameras a shared rule covers', async () => {
    const shared = alertRule('shared', 'Parcel', { delivery: 'package-event', conditions: { devices: [1, 2] } })
    page({ rules: [{ ...PERSON, conditions: { classes: ['person'], devices: [1], zones: { ids: ['z1'] } } }, shared], zones: [{ id: 'z1', name: 'Door' }] })
    await waitFor(() => expect(screen.getByTestId('alert-rule-person').textContent).toContain('Person · zone Door · 2\u00a0destinations'))
    expect(screen.getByTestId('alert-rule-shared').textContent).toContain('Package · 2\u00a0cameras')
  })

  it('a refused switch goes back and says so', async () => {
    page({ rules: [PERSON], refuseWrites: true })
    await screen.findByTestId('alert-rule-person')
    fireEvent.click(switchNamed('Person at the door'))
    expect((await screen.findByTestId('alert-rule-error-person')).textContent).toContain('refused by the hub')
    expect(switchNamed('Person at the door').checked).toBe(true)
  })

  it('the own stop asks the hub for this person alone and never the switch of the house', async () => {
    page({ rules: [PERSON], admin: true, stops: { stopped: [], muted: [] } })
    await waitFor(() => expect(switchNamed(STOP).checked).toBe(true))
    fireEvent.click(switchNamed(STOP))
    await screen.findByText(/^Stopped on your phones/)
    expect(calls('notificationRules.setMyDeviceStop').map((call) => call.input)).toEqual([{ deviceId: 1, stopped: true }])
    expect(calls('pipelineOrchestrator.setCameraSwitch')).toHaveLength(0)
    // The rules keep their own switches: stopping a camera does not switch them off.
    expect(switchNamed('Person at the door').checked).toBe(true)
  })

  it('a hub without the stop shows no switch for it; one that failed says so', async () => {
    page({ rules: [PERSON] })
    await screen.findByTestId('alert-rule-person')
    expect(screen.queryByRole('switch', { name: STOP })).toBeNull()
    expect(screen.queryByTestId('alerts-stop-failed')).toBeNull()
    cleanup()
    const { responses } = alertsHub({ cameras: CAMERAS, rules: [PERSON] })
    mountScreen(React.createElement(CameraAlertsScreen, { deviceId: 1 }), {
      hub: { ...responses, 'notificationRules.listMyDeviceStops': () => { throw new Error('down') } },
    })
    await screen.findByTestId('alerts-stop-failed')
    expect(screen.queryByRole('switch', { name: STOP })).toBeNull()
  })

  it('switched off for everyone is the administrator\'s, not a switch of this person', async () => {
    page({ rules: [PERSON], stops: { stopped: [], muted: [1] } })
    await screen.findByText('Switched off for everyone by an administrator.')
    expect(switchNamed(STOP).disabled).toBe(true)
    expect(screen.queryByTestId('alerts-unmute-all')).toBeNull()
  })

  it('an administrator undoes it for everyone with the switch of the house, and the person\'s own is back', async () => {
    page({ rules: [PERSON], admin: true, stops: { stopped: [], muted: [1] } })
    fireEvent.click(await screen.findByTestId('alerts-unmute-all'))
    await waitFor(() => expect(switchNamed(STOP).checked).toBe(true))
    expect(calls('pipelineOrchestrator.setCameraSwitch').map((call) => call.input)).toEqual([{ deviceId: 1, switchId: 'notifications', enabled: true }])
    expect(calls('notificationRules.setMyDeviceStop')).toHaveLength(0)
    expect(screen.queryByTestId('alerts-unmute-all')).toBeNull()
  })

  it('an undo the hub refused says so and leaves the camera muted', async () => {
    page({ rules: [PERSON], admin: true, stops: { stopped: [], muted: [1] }, refuseWrites: true })
    fireEvent.click(await screen.findByTestId('alerts-unmute-all'))
    expect((await screen.findByTestId('alerts-unmute-error')).textContent).toContain('refused by the hub')
    expect(switchNamed(STOP).checked).toBe(false)
  })
})
