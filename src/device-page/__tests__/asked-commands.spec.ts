/**
 * @vitest-environment jsdom
 *
 * A question answered late (planning#1422): the device moved on while it was open. A yes is sent only for what the page
 * still offers at that moment; otherwise nothing goes, the person is told, and the page shows the new state.
 */
import type { HeroModel } from '@dominevo/types'
import { useQueryClient, type QueryClient } from '@tanstack/react-query'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import React from 'react'

import { DeviceDetailBody } from '../../screens/DeviceDetailBody.js'
import { log } from '../../lib/logger.js'
import { hubCalls, type HubResponses } from '../../testing/hub-stub.js'
import { mountScreen } from '../../testing/mount.js'
import { forgetFeeds } from '../feed-memory.js'
import { act as heroAct, garage, tx } from '../fixtures/device-models.js'
import { kindSample, statusSamples } from '../fixtures/kind-models.js'
import { feederStatus } from '../fixtures/status-answers.js'

vi.mock('react-native-webview', async () => {
  const { View } = await import('react-native')
  const ReactMod = await import('react')
  const WebView = () => ReactMod.createElement(View, { testID: 'card-webview' })
  return { __esModule: true, WebView, default: WebView }
})
vi.mock('../../connection/ConnectionProvider.js', async () => (await import('../../testing/connection-stub.js')).connectionStubModule())

let client: QueryClient | null = null
function Host({ model }: { readonly model: HeroModel }): React.JSX.Element {
  const own = useQueryClient()
  React.useEffect(() => void (client = own), [own])
  return React.createElement(DeviceDetailBody, { deviceId: model.deviceId, deviceName: model.name })
}

/** Presses, lets the device move on while the question is open, gives the answer (`says`: a yes unless told), and returns what was sent. */
async function askedThen(before: HeroModel, after: HeroModel, button: string, yes: string, path: string, more: (moved: () => boolean) => HubResponses = () => ({}), says = yes): Promise<readonly unknown[]> {
  let model = before
  mountScreen(React.createElement(Host, { model: before }), {
    hub: {
      'auth.me': { id: 'u2', username: 'guest', isAdmin: false },
      'deviceManager.listAll': [{ id: before.deviceId, name: before.name, type: before.type, online: true, features: [] }],
      'heroLayout.getHeroModel': () => model,
      [path]: {},
      ...more(() => model !== before),
    },
  })
  const settle = (): Promise<void> => act(async () => void (await new Promise((r) => setTimeout(r, 30))))
  const pressed = await screen.findByTestId(`device-page-${button}`)
  await waitFor(() => expect(pressed.getAttribute('aria-disabled')).not.toBe('true'))
  const drawn = screen.queryAllByRole('button', { name: yes }).length
  fireEvent.click(pressed)
  await waitFor(() => expect(screen.getAllByRole('button', { name: yes }).length).toBeGreaterThan(drawn))
  model = after
  await act(async () => void (await client?.invalidateQueries()))
  await settle()
  const [answer] = screen.getAllByRole('button', { name: says }).slice(-1)
  if (answer === undefined) throw new Error('no question')
  fireEvent.click(answer)
  await settle()
  return hubCalls().filter((c) => c.path === path).map((c) => c.input)
}

const siren = kindSample('siren')
const lock = kindSample('lock')
const unlatched: HeroModel = { ...lock, rows: lock.rows.map((row) => ({ ...row, controls: row.controls.filter((c) => c.kind !== 'action' || c.action.id !== 'lock.open') })) }
const withoutLatch: HeroModel = Object.assign({}, unlatched, { page: { lock: { door: null, doorOpen: false, latch: null } } })

const TOLD = 'The device changed in the meantime. Nothing was sent.'
/** The next dialog comes when the one before has left the screen. */
const NEXT_DIALOG_MS = 600
const told = async (): Promise<boolean> => {
  await act(async () => void (await new Promise((r) => setTimeout(r, NEXT_DIALOG_MS))))
  return screen.queryByText(TOLD) !== null
}
/** The devices the refusals were logged for. */
const logged = (warned: { readonly mock: { readonly calls: readonly (readonly unknown[])[] } }): readonly unknown[] => warned.mock.calls.filter(([, message]) => String(message).startsWith('not sent: the device changed')).map(([, , data]) => data)

const feeder = statusSamples().get('feeder')
if (feeder === undefined) throw new Error('no feeder')
const feeding = (moved: (is: boolean) => object) => (is: () => boolean): HubResponses => ({
  'deviceManager.getBindings': { entries: [{ capName: 'pet-feeder' }] },
  'petFeeder.getStatus': () => ({ ...feederStatus(Date.now()), ...moved(is()) }),
})

/** A way in, so its timer asks before it is stopped too. */
const timed: HeroModel = {
  ...garage,
  role: 'cover-garage',
  timedRun: { activeUntil: null, quickRun: { duration: 30, unit: 'min' }, run: heroAct('timed-run.run', tx('Run'), 'timer', 'timed-run', 'runFor'), cancel: heroAct('timed-run.cancel', tx('Stop'), 'square', 'timed-run', 'cancel'), remaining: null },
}
const renamed: HeroModel = { ...timed, name: 'Sample garage 2' }
const RUNS = { activeUntil: Date.now() + 600_000, quickRun: { duration: 30, unit: 'min' } }
const timer = (before: object, after: object) => (moved: () => boolean): HubResponses => ({ 'timedRun.getStatus': () => (moved() ? after : before) })

afterEach(() => {
  cleanup()
  forgetFeeds()
  vi.restoreAllMocks()
})

describe('a yes that comes after the device moved on', () => {
  it('goes while the device still offers the command', async () => {
    expect(await askedThen(siren, { ...siren, name: 'Sample siren 2' }, 'siren.sound', 'Sound', 'siren.trigger')).toEqual([{ deviceId: 9170 }])
    expect(await told()).toBe(false)
  })
  it.each([
    ['a siren that sounds by now', siren, { ...kindSample('sirenSounding'), deviceId: siren.deviceId }, 'siren.sound', 'Sound', 'siren.trigger'],
    ['a siren that is out of reach', siren, { ...siren, state: 'offline' as const }, 'siren.sound', 'Sound', 'siren.trigger'],
    ['a lock that has no latch any more', lock, withoutLatch, 'lock.open', 'Open latch', 'lockControl.open'],
  ])('is not sent to %s', async (_what, before, after, button, yes, path) => {
    const warned = vi.spyOn(log, 'warn')
    expect(await askedThen(before, after, button, yes, path)).toEqual([])
    expect(await told()).toBe(true)
    expect(logged(warned)).toEqual([expect.objectContaining({ tags: { deviceId: before.deviceId } })])
  })
  it('a no is a no: nothing is said of the change', async () => {
    const warned = vi.spyOn(log, 'warn')
    expect(await askedThen(siren, { ...kindSample('sirenSounding'), deviceId: siren.deviceId }, 'siren.sound', 'Sound', 'siren.trigger', undefined, 'Cancel')).toEqual([])
    expect([await told(), logged(warned)]).toEqual([false, []])
  })
  it('does not feed a second portion where another feed started, and its control is gone', async () => {
    const fed = { ...feeder, name: 'Sample feeder 2' }
    expect(await askedThen(feeder, fed, 'feeder.feed', 'Feed 20 g', 'petFeeder.feed', feeding(() => ({})))).toHaveLength(1)
    cleanup()
    forgetFeeds()
    expect(await askedThen(feeder, fed, 'feeder.feed', 'Feed 20 g', 'petFeeder.feed', feeding((is) => ({ feeding: is })))).toEqual([])
    expect(await told()).toBe(true)
  })
  it('stops a timer that still runs, and not one that ran out', async () => {
    expect(await askedThen(timed, renamed, 'timer-stop', 'Run', 'timedRun.cancel', timer(RUNS, RUNS))).toHaveLength(1)
    expect(await told()).toBe(false)
    cleanup()
    const warned = vi.spyOn(log, 'warn')
    expect(await askedThen(timed, renamed, 'timer-stop', 'Run', 'timedRun.cancel', timer(RUNS, { ...RUNS, activeUntil: null }))).toEqual([])
    expect(await told()).toBe(true)
    expect(logged(warned)).toEqual([expect.objectContaining({ tags: { deviceId: timed.deviceId } })])
  })
  it.each([
    ['stop', 'timer-stop', 'Run', 'timedRun.cancel', RUNS],
    ['start', 'timer', 'Run', 'timedRun.runFor', { ...RUNS, activeUntil: null }],
  ])('a timer the device has no more takes no %s', async (_what, button, yes, path, status) => {
    expect(await askedThen(timed, { ...timed, timedRun: null }, button, yes, path, timer(status, status))).toEqual([])
    expect(await told()).toBe(true)
  })
  it('does not disarm a panel that was disarmed meanwhile', async () => {
    const armed = kindSample('alarmArmed')
    const panel = (moved: () => boolean): HubResponses => ({ 'alarmPanel.getStatus': () => ({ state: moved() ? 'disarmed' : 'armed_away', availableModes: ['home', 'away'], codeRequired: false, lastChangedAt: 1 }) })
    expect(await askedThen(armed, armed, 'alarm.disarm', 'Run', 'alarmPanel.disarm', panel)).toHaveLength(1)
    cleanup()
    const after: HeroModel = { ...kindSample('alarm'), deviceId: armed.deviceId, name: armed.name }
    expect(await askedThen(armed, after, 'alarm.disarm', 'Run', 'alarmPanel.disarm', panel)).toEqual([])
    expect(await told()).toBe(true)
  })
  it('does not disarm a panel this person may not command any more', async () => {
    const armed = kindSample('alarmArmed')
    const panel = (): HubResponses => ({ 'alarmPanel.getStatus': { state: 'armed_away', availableModes: ['home', 'away'], codeRequired: false, lastChangedAt: 1 } })
    expect(await askedThen(armed, { ...armed, gated: ['page.alarm'] }, 'alarm.disarm', 'Run', 'alarmPanel.disarm', panel)).toEqual([])
    expect(await told()).toBe(true)
  })
})
