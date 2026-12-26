/**
 * @vitest-environment jsdom
 *
 * What the pages of a lamp, a lock, a setting, a fan and a siren send, and what they ask first, against a stand-in hub.
 */
import type { HeroModel } from '@dominevo/types'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import React from 'react'

import { useLiveInvalidation } from '../../data/use-live-invalidation.js'
import { DeviceDetailBody } from '../../screens/DeviceDetailBody.js'
import { stubSystem } from '../../testing/connection-stub.js'
import { hubCalls, type HubResponses } from '../../testing/hub-stub.js'
import { mountScreen } from '../../testing/mount.js'
import { kindSample } from '../fixtures/kind-models.js'

vi.mock('react-native-webview', async () => {
  const { View } = await import('react-native')
  const ReactMod = await import('react')
  const WebView = () => ReactMod.createElement(View, { testID: 'card-webview' })
  return { __esModule: true, WebView, default: WebView }
})
vi.mock('../../connection/ConnectionProvider.js', async () =>
  (await import('../../testing/connection-stub.js')).connectionStubModule(),
)

function open(model: HeroModel, hub: HubResponses = {}, Page: typeof DeviceDetailBody = DeviceDetailBody): void {
  mountScreen(React.createElement(Page, { deviceId: model.deviceId, deviceName: model.name }), {
    hub: {
      'auth.me': { id: 'u2', username: 'guest', isAdmin: false },
      'deviceManager.listAll': [{ id: model.deviceId, name: model.name, type: model.type, online: true, features: [] }],
      'heroLayout.getHeroModel': model,
      ...hub,
    },
  })
}
const sent = (path: string): readonly unknown[] => hubCalls().filter((c) => c.path === path).map((c) => c.input)
const press = async (id: string): Promise<void> => void fireEvent.click(await screen.findByTestId(`device-page-${id}`))
const inert = (id: string): boolean => screen.getByTestId(`device-page-${id}`).getAttribute('aria-disabled') === 'true'
const settle = (): Promise<void> => act(async () => void (await new Promise((r) => setTimeout(r, 20))))

/** The page under the app's own live bridge, which the signed-in layout mounts. */
function LivePage(props: React.ComponentProps<typeof DeviceDetailBody>): React.JSX.Element {
  useLiveInvalidation()
  return React.createElement(DeviceDetailBody, props)
}

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('commands of the kinds with a page part', () => {
  it('a lamp takes a colour at once, and none while it is off', async () => {
    open(kindSample('lamp'), { 'color.setColor': {} })
    await press('color.swatch.106-168-255')
    await waitFor(() => expect(sent('color.setColor')).toEqual([{ deviceId: 9130, color: { mode: 'rgb', rgb: { r: 106, g: 168, b: 255 } } }]))
    cleanup()
    open(kindSample('lampOff'))
    await screen.findByTestId('device-page-swatches')
    expect(inert('color.swatch.106-168-255')).toBe(true)
  })

  it('a choice nobody made yet has its plain name and nothing selected', async () => {
    open(kindSample('selectEmpty'))
    await screen.findByTestId('device-page')
    expect(screen.queryByText(/·\s*$/)).toBeNull()
  })

  it('a lock sends neither its unlock nor its latch before the answer', async () => {
    open(kindSample('lock'), { 'lockControl.unlock': {}, 'lockControl.open': {} })
    await press('lock.open')
    expect(await screen.findByText('Open latch: Sample lock')).toBeTruthy()
    expect(sent('lockControl.open')).toEqual([])
    cleanup()
    open(kindSample('lock'), { 'lockControl.unlock': {} })
    await press('lock.unlock')
    await settle()
    expect(sent('lockControl.unlock')).toEqual([])
  })

  it('a lock with its door open does not take the bolt, and says why', async () => {
    open(kindSample('lockOpenDoor'))
    expect(await screen.findByTestId('device-page-note')).toBeTruthy()
    expect(inert('lock.lock')).toBe(true)
    expect(inert('lock.open')).toBe(false)
  })

  it('a setting moves by its exact step', async () => {
    open(kindSample('number'), { 'control.setValue': {} })
    await press('control.value-up')
    await waitFor(() => expect(sent('control.setValue')).toEqual([{ deviceId: 9150, control: { kind: 'numeric', value: 50 } }]))
  })

  it('a fan axis sends the hub\'s own angle and shows the refusal it answers', async () => {
    open(kindSample('fan'), { 'fanControl.setOscillationAxis': { status: 'refused', reason: 'out-of-range', detail: 'The angle is out of range', applied: [] } })
    await press('fan.axis.horizontal.from-up')
    await waitFor(() => expect(sent('fanControl.setOscillationAxis')).toEqual([{ deviceId: 9160, axis: 'horizontal', sweepFrom: -40 }]))
    expect((await screen.findByTestId('device-page-failed-fan.axis.horizontal')).textContent).toBe('The angle is out of range')
  })

  it('a siren asks before it sounds and stops at once', async () => {
    open(kindSample('siren'), { 'siren.trigger': {} })
    await press('siren.sound')
    expect(await screen.findByText('Sound: Sample siren')).toBeTruthy()
    expect(sent('siren.trigger')).toEqual([])
    cleanup()
    open(kindSample('sirenSounding'), { 'siren.stop': {} })
    expect((await screen.findByTestId('device-page-siren-left')).textContent).toContain('~1:')
    await press('siren.stop')
    await waitFor(() => expect(sent('siren.stop')).toEqual([{ deviceId: 9171 }]))
  })

  it('a siren sounds for the seconds or the plays that were chosen, never for both', async () => {
    open(kindSample('siren'), { 'siren.trigger': {} })
    const choose = async (list: string, option: string): Promise<void> => {
      await press(list)
      fireEvent.click(await screen.findByText(option))
    }
    const sound = async (): Promise<void> => {
      await press('siren.sound')
      await screen.findByText('Sound: Sample siren')
      const words = await screen.findAllByText('Sound')
      fireEvent.click(words[words.length - 1] ?? document.body)
    }
    await choose('siren.durationSeconds', '30 s')
    await sound()
    await waitFor(() => expect(sent('siren.trigger')).toEqual([{ deviceId: 9170, durationSeconds: 30 }]))
    await waitFor(() => expect(inert('siren.plays')).toBe(false))
    await choose('siren.plays', '2×')
    await sound()
    await waitFor(() => expect(sent('siren.trigger')).toEqual([{ deviceId: 9170, durationSeconds: 30 }, { deviceId: 9170, plays: 2 }]))
  })

  it('a saved preset of a fan is applied by its press, and takes none while the fan is off', async () => {
    open(kindSample('fan'), { 'fanPresets.applyPreset': { status: 'applied', fields: [] } })
    await press('fan-saved.night')
    await waitFor(() => expect(sent('fanPresets.applyPreset')).toEqual([{ deviceId: 9160, presetId: 'night' }]))
    cleanup()
    open(kindSample('fanOff'), { 'fanPresets.applyPreset': { status: 'applied', fields: [] } })
    await screen.findByTestId('device-page-fan-saved.night')
    expect(inert('fan-saved.night')).toBe(true)
    await press('fan-saved.night')
    await settle()
    expect(sent('fanPresets.applyPreset')).toEqual([])
  })

  it('a lamp is sent the white the person chose in kelvin, as it takes it', async () => {
    open(kindSample('lampWhite'), { 'color.setColor': {} })
    // One step colder than the 2703 K it reports, with the arrow keys of the slider.
    fireEvent.keyDown(await screen.findByTestId('device-page-color.white'), { key: 'ArrowRight' })
    await waitFor(() => expect(sent('color.setColor')).toEqual([{ deviceId: 9136, color: { mode: 'mired', colorTemperature: 357 } }]))
  })

  it('a setting read in Fahrenheit is sent in the unit of the device', async () => {
    open(kindSample('temperature'), {
      'control.setValue': {},
      'preferences.get': { rows: [{ namespace: 'admin.units', value: { system: 'metric', temperature: 'fahrenheit' } }] },
    })
    expect((await screen.findAllByText('71°F')).length).toBeGreaterThan(0)
    await press('control.value-up')
    await waitFor(() => expect(sent('control.setValue')).toHaveLength(1))
    expect(sent('control.setValue')).toEqual([{ deviceId: 9155, control: { kind: 'numeric', value: 22 } }])
  })

  it('the page of a lock follows its contact while it is open', async () => {
    const listeners = new Map<string, ((event: unknown) => void)[]>()
    vi.spyOn(stubSystem(), 'subscribeEvent').mockImplementation((...args: readonly unknown[]) => {
      const [category, listener] = args
      if (typeof listener === 'function') listeners.set(String(category), [...(listeners.get(String(category)) ?? []), (event) => void listener(event)])
      return () => undefined
    })
    const closed = { ...kindSample('lock'), state: 'standby' as const }
    const opened = { ...kindSample('lockOpenDoor'), deviceId: closed.deviceId }
    let door = false
    open(closed, { 'heroLayout.getHeroModel': () => (door ? opened : closed) }, LivePage)
    await screen.findByTestId('device-page-lock.lock')
    expect(screen.queryByTestId('device-page-note')).toBeNull()
    expect(inert('lock.lock')).toBe(false)
    door = true
    act(() => listeners.get('device.state-changed')?.forEach((tell) => tell({ data: { deviceId: 9149, capName: 'contact-sensor', slice: { entryOpen: true } } })))
    expect(await screen.findByTestId('device-page-note')).toBeTruthy()
    expect(inert('lock.lock')).toBe(true)
  })
})
