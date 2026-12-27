/**
 * @vitest-environment jsdom
 *
 * What the pages of a feeder, a fountain and an update send, against a stand-in hub: food is asked for and never twice.
 */
import type { HeroModel } from '@dominevo/types'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import React from 'react'

import { DeviceDetailBody } from '../../screens/DeviceDetailBody.js'
import { hubCalls, type HubResponses } from '../../testing/hub-stub.js'
import { mountScreen } from '../../testing/mount.js'
import { statusSamples } from '../fixtures/kind-models.js'
import { cycleStatus, feederStatus, fountainStatus, updateStatus } from '../fixtures/status-answers.js'

vi.mock('react-native-webview', async () => {
  const { View } = await import('react-native')
  const ReactMod = await import('react')
  const WebView = () => ReactMod.createElement(View, { testID: 'card-webview' })
  return { __esModule: true, WebView, default: WebView }
})
vi.mock('../../connection/ConnectionProvider.js', async () => (await import('../../testing/connection-stub.js')).connectionStubModule())

function sample(name: string): HeroModel {
  const model = statusSamples().get(name)
  if (model === undefined) throw new Error(`no sample ${name}`)
  return model
}
function open(name: string, caps: readonly string[], hub: HubResponses, isAdmin = false): void {
  const model = sample(name)
  mountScreen(React.createElement(DeviceDetailBody, { deviceId: model.deviceId, deviceName: model.name }), {
    hub: {
      'auth.me': { id: 'u2', username: 'tester', isAdmin },
      'deviceManager.listAll': [{ id: model.deviceId, name: model.name, type: model.type, online: true, features: [] }],
      'deviceManager.getBindings': { entries: caps.map((capName) => ({ capName })) },
      'heroLayout.getHeroModel': model,
      ...hub,
    },
  })
}
const sent = (path: string): readonly unknown[] => hubCalls().filter((c) => c.path === path).map((c) => c.input)
const press = async (id: string): Promise<void> => void fireEvent.click(await screen.findByTestId(`device-page-${id}`))
const pick = async (id: string, option: string): Promise<void> => void fireEvent.click(within(await screen.findByTestId(`device-page-${id}`)).getByText(option))
const inert = (id: string): boolean => screen.getByTestId(`device-page-${id}`).getAttribute('aria-disabled') === 'true'
const settle = (): Promise<void> => act(async () => void (await new Promise((r) => setTimeout(r, 30))))
const yes = async (label: string): Promise<void> => {
  const [button] = (await screen.findAllByRole('button', { name: label })).slice(-1)
  if (button === undefined) throw new Error(`no ${label}`)
  fireEvent.click(button)
}

beforeEach(() => void vi.spyOn(console, 'error').mockImplementation(() => undefined))
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('a pet feeder', () => {
  const hub = (part: object = {}): HubResponses => ({ 'petFeeder.getStatus': { ...feederStatus(Date.now()), ...part }, 'petFeeder.feed': {}, 'petFeeder.callPet': {}, 'petFeeder.cancelFeed': {}, 'petFeeder.setChildLock': {}, 'petFeeder.setVolume': {} })

  it('dispenses the chosen grams once, after the answer, however often it is pressed', async () => {
    open('feeder', ['pet-feeder'], hub())
    await press('feeder.portion-up')
    fireEvent.click(await screen.findByTestId('device-page-feeder.feed'))
    fireEvent.click(screen.getByTestId('device-page-feeder.feed'))
    expect(await screen.findByText('Feed 21 g: Sample feeder')).toBeTruthy()
    expect(sent('petFeeder.feed')).toEqual([])
    await yes('Feed 21 g')
    await waitFor(() => expect(sent('petFeeder.feed')).toEqual([{ deviceId: 9181, grams: 21 }]))
    await settle()
    expect(inert('feeder.feed')).toBe(true)
    fireEvent.click(screen.getByTestId('device-page-feeder.feed'))
    await settle()
    expect(screen.queryByText('Feed 21 g: Sample feeder')).toBeNull()
    expect(sent('petFeeder.feed')).toHaveLength(1)
  })

  it('names the one hopper it feeds from', async () => {
    open('feeder', ['pet-feeder'], hub({ isDualHopper: true, lastFeedGrams: null }))
    await pick('feeder.hopper', 'Hopper 2')
    await press('feeder.feed')
    await yes('Feed 20 g')
    await waitFor(() => expect(sent('petFeeder.feed')).toEqual([{ deviceId: 9181, hopper2: 20 }]))
  })

  it('calls the pet and locks at once', async () => {
    open('feeder', ['pet-feeder'], hub())
    await press('feeder.call')
    await waitFor(() => expect(sent('petFeeder.callPet')).toEqual([{ deviceId: 9181 }]))
    await pick('feeder.child-lock', 'On')
    await waitFor(() => expect(sent('petFeeder.setChildLock')).toEqual([{ deviceId: 9181, on: true }]))
    await press('feeder.volume-up')
    await waitFor(() => expect(sent('petFeeder.setVolume')).toEqual([{ deviceId: 9181, level: 5 }]))
  })

  it('cancels while it dispenses, and has no Feed then', async () => {
    open('feederFeeding', ['pet-feeder'], hub({ feeding: true }))
    await press('feeder.cancel')
    await waitFor(() => expect(sent('petFeeder.cancelFeed')).toEqual([{ deviceId: 9183 }]))
    expect(screen.queryByTestId('device-page-feeder.feed')).toBeNull()
  })
})

describe('a pet fountain', () => {
  it('stops its pump and its cycle', async () => {
    open('fountain', ['pet-fountain', 'pump-cycle'], { 'petFountain.getStatus': fountainStatus(Date.now()), 'pumpCycle.getStatus': cycleStatus, 'petFountain.setPump': {}, 'pumpCycle.setEnabled': {} })
    await pick('fountain.pump', 'Off')
    await waitFor(() => expect(sent('petFountain.setPump')).toEqual([{ deviceId: 9184, on: false }]))
    await pick('pump-cycle.enabled', 'Off')
    await waitFor(() => expect(sent('pumpCycle.setEnabled')).toEqual([{ deviceId: 9184, on: false }]))
  })
})

describe('a firmware update', () => {
  const hub: HubResponses = { 'update.getStatus': updateStatus, 'update.installUpdate': {} }
  it('is installed by an administrator, after the answer', async () => {
    open('update', ['update'], hub, true)
    await press('update.install')
    await settle()
    expect(sent('update.installUpdate')).toEqual([])
    await yes('Install')
    await waitFor(() => expect(sent('update.installUpdate')).toEqual([{ deviceId: 9185 }]))
  })
  it('is only shown to anybody else', async () => {
    open('update', ['update'], hub)
    expect(await screen.findByText('1.5.2')).toBeTruthy()
    expect(screen.queryByTestId('device-page-update.install')).toBeNull()
  })
})

describe('a person', () => {
  it('keeps the web card when a position is reported, and has the page when none is', async () => {
    open('presence', ['presence', 'location'], {})
    expect(await screen.findByTestId('card-webview')).toBeTruthy()
    cleanup()
    open('presence', ['presence'], {})
    expect(await screen.findByTestId('device-page')).toBeTruthy()
    expect(screen.queryByTestId('card-webview')).toBeNull()
  })
})
