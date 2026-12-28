/**
 * @vitest-environment jsdom
 *
 * A question answered late (planning#1422): the device moved on while it was open. A yes is sent only for what the page
 * still offers at that moment; otherwise nothing goes, and the page shows the new state.
 */
import type { HeroModel } from '@dominevo/types'
import { useQueryClient, type QueryClient } from '@tanstack/react-query'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import React from 'react'

import { DeviceDetailBody } from '../../screens/DeviceDetailBody.js'
import { hubCalls, type HubResponses } from '../../testing/hub-stub.js'
import { mountScreen } from '../../testing/mount.js'
import { kindSample } from '../fixtures/kind-models.js'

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

/** Presses, lets the device move on while the question is open, says yes, and answers what was sent. */
async function askedThen(before: HeroModel, after: HeroModel, button: string, yes: string, path: string, more: (moved: () => boolean) => HubResponses = () => ({})): Promise<readonly unknown[]> {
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
  const [answer] = screen.getAllByRole('button', { name: yes }).slice(-1)
  if (answer === undefined) throw new Error('no question')
  fireEvent.click(answer)
  await settle()
  return hubCalls().filter((c) => c.path === path).map((c) => c.input)
}

const siren = kindSample('siren')
const lock = kindSample('lock')
const unlatched: HeroModel = { ...lock, rows: lock.rows.map((row) => ({ ...row, controls: row.controls.filter((c) => c.kind !== 'action' || c.action.id !== 'lock.open') })) }
const withoutLatch: HeroModel = Object.assign({}, unlatched, { page: { lock: { door: null, doorOpen: false, latch: null } } })

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('a yes that comes after the device moved on', () => {
  it('goes while the device still offers the command', async () => {
    expect(await askedThen(siren, { ...siren, name: 'Sample siren 2' }, 'siren.sound', 'Sound', 'siren.trigger')).toEqual([{ deviceId: 9170 }])
  })
  it.each([
    ['a siren that sounds by now', siren, { ...kindSample('sirenSounding'), deviceId: siren.deviceId }, 'siren.sound', 'Sound', 'siren.trigger'],
    ['a siren that is out of reach', siren, { ...siren, state: 'offline' as const }, 'siren.sound', 'Sound', 'siren.trigger'],
    ['a lock that has no latch any more', lock, withoutLatch, 'lock.open', 'Open latch', 'lockControl.open'],
  ])('is not sent to %s', async (_what, before, after, button, yes, path) => {
    expect(await askedThen(before, after, button, yes, path)).toEqual([])
  })
  it('does not disarm a panel that was disarmed meanwhile', async () => {
    const armed = kindSample('alarmArmed')
    const panel = (moved: () => boolean): HubResponses => ({ 'alarmPanel.getStatus': () => ({ state: moved() ? 'disarmed' : 'armed_away', availableModes: ['home', 'away'], codeRequired: false, lastChangedAt: 1 }) })
    expect(await askedThen(armed, armed, 'alarm.disarm', 'Run', 'alarmPanel.disarm', panel)).toHaveLength(1)
    cleanup()
    const after: HeroModel = { ...kindSample('alarm'), deviceId: armed.deviceId, name: armed.name }
    expect(await askedThen(armed, after, 'alarm.disarm', 'Run', 'alarmPanel.disarm', panel)).toEqual([])
  })
})
