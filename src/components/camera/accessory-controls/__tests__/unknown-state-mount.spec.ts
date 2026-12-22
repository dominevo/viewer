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
import { SwitchControl, BrightnessControl, FanControl, LockControl } from '../controls.js'
import { HumidifierControl } from '../controls-climate-family.js'
import { VacuumControl } from '../controls-lifecycle.js'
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
function selected(el: HTMLElement): boolean {
  return el.getAttribute('aria-selected') === 'true'
}
async function press(name: string): Promise<void> {
  const el = await dom.findByRole('button', { name })
  await vi.waitFor(() => expect(el.getAttribute('aria-disabled')).not.toBe('true'))
  await act(async () => {
    fireEvent.click(el)
  })
}
const mount = (c: React.FunctionComponent<{ deviceId: number; online: boolean }>, hub: Record<string, unknown>) =>
  mountScreen(React.createElement(c, { deviceId: ID, online: true }), { hub })

describe('SwitchControl', () => {
  it('unknown: On and Off, each explicit, neither active', async () => {
    mount(SwitchControl, { 'switch.getStatus': null, 'switch.setState': null })
    const on = await dom.findByRole('button', { name: 'On' })
    expect(selected(on)).toBe(false)
    expect(selected(dom.getByRole('button', { name: 'Off' }))).toBe(false)
    await press('Off')
    await press('On')
    expect(mutations('switch.setState')).toEqual([{ deviceId: ID, on: false }, { deviceId: ID, on: true }])
  })
  it('known: one pill, toggles from the value', async () => {
    mount(SwitchControl, { 'switch.getStatus': { on: true }, 'switch.setState': null })
    const k = await dom.findByRole('button', { name: 'On' })
    expect(selected(k)).toBe(true)
    expect(dom.queryByRole('button', { name: 'Off' })).toBeNull()
    await press('On')
    expect(mutations('switch.setState')).toEqual([{ deviceId: ID, on: false }])
  })
  it('loading: spinner, no buttons', () => {
    mount(SwitchControl, { 'switch.getStatus': () => new Promise(() => undefined) })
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
    mount(LockControl, { 'lockControl.getStatus': null })
    expect(selected(await dom.findByRole('button', { name: 'Unlock' }))).toBe(false)
    expect(selected(dom.getByRole('button', { name: 'Lock' }))).toBe(false)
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
