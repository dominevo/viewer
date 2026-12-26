/**
 * @vitest-environment jsdom
 *
 * planning#1465 — a device whose state is UNKNOWN (answered, no value) keeps its
 * commands in both directions, toggles nothing from an assumed value, draws
 * neither as active, and shows no number / stepper that needs the value.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, screen as dom } from '@testing-library/react'
import React from 'react'

import { mountScreen } from '../../../../testing/mount.js'
import { hubCalls } from '../../../../testing/hub-stub.js'
import { THEME } from '../../../../theme/tokens.js'
import { SwitchControl, BrightnessControl, FanControl, LockControl, ClimateControl } from '../controls.js'
import { HumidifierControl, WaterHeaterControl } from '../controls-climate-family.js'
import { VacuumControl, MediaPlayerControl, LawnMowerControl, PetFeederControl } from '../controls-lifecycle.js'
import { MotionTriggerToggle } from '../MotionTriggerToggle.js'

vi.mock('../../../../connection/ConnectionProvider.js', async () =>
  (await import('../../../../testing/connection-stub.js')).connectionStubModule(),
)

afterEach(cleanup)

const ID = 7
const fanBody = { speed: null, preset: '', availablePresets: [], direction: null, oscillating: null }

function mutations(path: string): readonly unknown[] {
  return hubCalls().filter((c) => c.path === path && c.kind === 'mutate').map((c) => c.input)
}
function rgb(hex: string): string {
  const n = parseInt(hex.slice(1), 16)
  return `rgb(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255})`
}
const ACCENTS = [rgb(THEME.dark.primary), rgb(THEME.light.primary)]
/** Drawn active = filled with the accent (the only look `active` has). */
function selected(el: HTMLElement): boolean {
  return ACCENTS.includes(getComputedStyle(el).backgroundColor)
}
async function press(name: string): Promise<void> {
  const el = await dom.findByRole('button', { name })
  await vi.waitFor(() => expect(el.getAttribute('aria-disabled')).not.toBe('true'))
  await act(async () => {
    fireEvent.click(el)
  })
}
const Lamp = (props: { deviceId: number; online: boolean }) => React.createElement(SwitchControl, { ...props, device: { type: 'light', role: null, name: 'Lamp' } })
const mount = (c: React.FunctionComponent<{ deviceId: number; online: boolean }>, hub: Record<string, unknown>) =>
  mountScreen(React.createElement(c, { deviceId: ID, online: true }), { hub })

describe('SwitchControl', () => {
  it('unknown: On and Off, each explicit, neither active', async () => {
    mount(Lamp, { 'switch.getStatus': null, 'switch.setState': null })
    const on = await dom.findByRole('button', { name: 'On' })
    expect(selected(on)).toBe(false)
    expect(selected(dom.getByRole('button', { name: 'Off' }))).toBe(false)
    await press('Off')
    await press('On')
    expect(mutations('switch.setState')).toEqual([{ deviceId: ID, on: false }, { deviceId: ID, on: true }])
  })
  it('known: one pill, toggles from the value', async () => {
    mount(Lamp, { 'switch.getStatus': { on: true }, 'switch.setState': null })
    const k = await dom.findByRole('button', { name: 'On' })
    expect(selected(k)).toBe(true)
    expect(dom.queryByRole('button', { name: 'Off' })).toBeNull()
    await press('On')
    expect(mutations('switch.setState')).toEqual([{ deviceId: ID, on: false }])
  })
  it('loading: spinner, no buttons', () => {
    mount(Lamp, { 'switch.getStatus': () => new Promise(() => undefined) })
    expect(dom.queryByRole('button')).toBeNull()
  })
})

describe('BrightnessControl', () => {
  it('unknown: On / Off, no number, no stepper', async () => {
    mount(BrightnessControl, { 'switch.getStatus': null, 'brightness.getStatus': null, 'switch.setState': null })
    await dom.findByRole('button', { name: 'On' })
    expect(dom.queryByRole('button', { name: 'Brighter' })).toBeNull()
    expect(dom.queryByText(/%/)).toBeNull()
    await press('On')
    expect(mutations('switch.setState')).toEqual([{ deviceId: ID, on: true }])
  })
  it('known: steppers and the level are there', async () => {
    mount(BrightnessControl, { 'switch.getStatus': { on: true }, 'brightness.getStatus': { level: 40 } })
    await dom.findByText('40%')
    expect(dom.queryByRole('button', { name: 'Brighter' })).not.toBeNull()
  })
})

describe('FanControl', () => {
  it('unknown: On / Off, no number, no speed stepper', async () => {
    mount(FanControl, { 'switch.getStatus': null, 'fanControl.getStatus': fanBody, 'switch.setState': null })
    await dom.findByRole('button', { name: 'Off' })
    expect(dom.queryByText(/%/)).toBeNull()
    expect(dom.queryByRole('button', { name: 'Faster' })).toBeNull()
    await press('Off')
    expect(mutations('switch.setState')).toEqual([{ deviceId: ID, on: false }])
  })
})

describe('HumidifierControl', () => {
  it('unknown: On / Off, neither active', async () => {
    mount(HumidifierControl, { 'humidifier.getStatus': null, 'humidifier.setOn': null })
    expect(selected(await dom.findByRole('button', { name: 'On' }))).toBe(false)
    await press('Off')
    expect(mutations('humidifier.setOn')).toEqual([{ deviceId: ID, on: false }])
  })
})

describe('LockControl', () => {
  it('unknown: lock and unlock offered, neither drawn active', async () => {
    mount(LockControl, { 'lockControl.getStatus': null, 'lockControl.lock': null, 'lockControl.unlock': null })
    expect(selected(await dom.findByRole('button', { name: 'Unlock' }))).toBe(false)
    expect(selected(dom.getByRole('button', { name: 'Lock' }))).toBe(false)
    await press('Lock')
    await press('Unlock')
    expect(mutations('lockControl.lock')).toEqual([{ deviceId: ID }])
    expect(mutations('lockControl.unlock')).toEqual([{ deviceId: ID }])
  })
})

describe('VacuumControl', () => {
  it('unknown: start and pause both offered', async () => {
    mount(VacuumControl, { 'vacuumControl.getStatus': null, 'vacuumControl.pause': null })
    await dom.findByRole('button', { name: 'Start' })
    await press('Pause')
    expect(mutations('vacuumControl.pause')).toEqual([{ deviceId: ID }])
  })
})

describe('MotionTriggerToggle', () => {
  it('unknown: explicit enable and disable', async () => {
    mount(MotionTriggerToggle, { 'motionTrigger.getStatus': null, 'motionTrigger.setMotionTrigger': null })
    await press('On motion: Off')
    expect(mutations('motionTrigger.setMotionTrigger')).toEqual([{ deviceId: ID, enabled: false }])
  })
})

describe('loading and refetch never swap the form', () => {
  const never = () => new Promise(() => undefined)
  it('brightness: switch still loading and no level yet keeps the spinner', async () => {
    mount(BrightnessControl, { 'switch.getStatus': never, 'brightness.getStatus': null })
    await act(async () => { await new Promise((r) => setTimeout(r, 30)) })
    expect(dom.queryByRole('button')).toBeNull()
  })
  it('fan: switch still loading and no speed yet keeps the spinner', async () => {
    mount(FanControl, { 'switch.getStatus': never, 'fanControl.getStatus': fanBody })
    await act(async () => { await new Promise((r) => setTimeout(r, 30)) })
    expect(dom.queryByRole('button')).toBeNull()
  })
  it('brightness: a known light stays one toggle through a press and its refetch', async () => {
    mount(BrightnessControl, { 'switch.getStatus': { on: true }, 'brightness.getStatus': { level: 40 }, 'switch.setState': null })
    await press('Off')
    await act(async () => { await new Promise((r) => setTimeout(r, 30)) })
    expect(dom.queryByRole('button', { name: 'On' })).toBeNull()
    expect(dom.getByText('40%')).toBeTruthy()
  })
  it('fan: a known fan stays one toggle through a press and its refetch', async () => {
    mount(FanControl, { 'switch.getStatus': { on: true }, 'fanControl.getStatus': { ...fanBody, speed: 30 }, 'switch.setState': null })
    await press('Off')
    await act(async () => { await new Promise((r) => setTimeout(r, 30)) })
    expect(dom.queryByRole('button', { name: 'On' })).toBeNull()
    expect(dom.getByText('30%')).toBeTruthy()
  })
})

describe('MediaPlayerControl', () => {
  it('unknown: play and pause both offered, each sends its own command', async () => {
    mount(MediaPlayerControl, { 'mediaPlayer.getStatus': {}, 'mediaPlayer.play': null, 'mediaPlayer.pause': null })
    expect(selected(await dom.findByRole('button', { name: 'Play' }))).toBe(false)
    await press('Play')
    await press('Pause')
    expect(mutations('mediaPlayer.play')).toEqual([{ deviceId: ID }])
    expect(mutations('mediaPlayer.pause')).toEqual([{ deviceId: ID }])
  })
})

describe('LawnMowerControl', () => {
  it('unknown: start and pause both offered', async () => {
    mount(LawnMowerControl, { 'lawnMowerControl.getStatus': null, 'lawnMowerControl.startMowing': null, 'lawnMowerControl.pause': null })
    await press('Start')
    await press('Pause')
    expect(mutations('lawnMowerControl.startMowing')).toEqual([{ deviceId: ID }])
    expect(mutations('lawnMowerControl.pause')).toEqual([{ deviceId: ID }])
  })
})

describe('PetFeederControl', () => {
  it('unknown: Feed AND stop are offered', async () => {
    mount(PetFeederControl, { 'petFeeder.getStatus': null, 'petFeeder.feed': null, 'petFeeder.cancelFeed': null })
    await press('Feed')
    await press('Stop')
    expect(mutations('petFeeder.feed')).toEqual([{ deviceId: ID, grams: 10 }])
    expect(mutations('petFeeder.cancelFeed')).toEqual([{ deviceId: ID }])
  })
})

describe('ClimateControl', () => {
  const climate = (mode: string | null) => ({
    mode, availableModes: ['off', 'heat', 'cool'], fanMode: '', availableFanModes: [], preset: '', availablePresets: [],
    target: null, targetLow: null, targetHigh: null, targetHumidity: null, currentTemp: null, currentHumidity: null,
    swingVertical: null, swingHorizontal: null,
  })
  it('no status: a muted "State unknown", no picker, no arrows, not an empty row', async () => {
    mount(ClimateControl, { 'climateControl.getStatus': null })
    await dom.findByText('State unknown')
    expect(dom.queryByRole('button')).toBeNull()
  })
  it('status without a mode: its modes are offered, none selected', async () => {
    mount(ClimateControl, { 'climateControl.getStatus': climate(null) })
    const picker = await dom.findByRole('button', { name: 'Mode' })
    expect(selected(picker)).toBe(false)
    expect(dom.queryByText('State unknown')).toBeNull()
  })
})

describe('WaterHeaterControl', () => {
  it('unknown target: no number, no arrows', async () => {
    mount(WaterHeaterControl, {
      'waterHeater.getStatus': { currentTemp: null, targetTemp: null, operationMode: null, availableModes: [], away: null, minTemp: null, maxTemp: null },
    })
    await act(async () => { await new Promise((r) => setTimeout(r, 30)) })
    expect(dom.queryByText('--')).toBeNull()
    expect(dom.queryByRole('button', { name: 'Warmer' })).toBeNull()
    expect(dom.queryByRole('button', { name: 'Cooler' })).toBeNull()
    expect(dom.getByText('State unknown')).toBeTruthy()
  })
})
