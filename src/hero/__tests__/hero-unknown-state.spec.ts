/**
 * @vitest-environment jsdom
 *
 * planning#1465 — a hero toggle whose state is unknown offers BOTH explicit
 * commands and toggles nothing; an unknown level has no stepper.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, screen } from '@testing-library/react'
import React from 'react'
import type { HeroAction, HeroControl, HeroRowModel } from '@dominevo/types'
import { mountScreen } from '../../testing/mount.js'
import { HeroControlView } from '../HeroControlView.js'
import { HeroIconGroup } from '../HeroIconGroup.js'
import { QuickActionTile } from '../QuickActionTile.js'
import type { HeroCaller } from '../use-hero.js'

vi.mock('../../connection/ConnectionProvider.js', async () =>
  (await import('../../testing/connection-stub.js')).connectionStubModule(),
)

afterEach(cleanup)

const action = (id: string, label: string): HeroAction =>
  ({ id, label: { en: label, it: label }, icon: 'power', call: { cap: 'x', method: id, args: {} }, emphasis: 'normal', confirm: null })
const turnOn = action('on', 'Turn on')
const turnOff = action('off', 'Turn off')
const toggle = (on: boolean | null): HeroControl =>
  ({ kind: 'toggle', id: 'own-power', label: { en: 'Power', it: 'Power' }, on, turnOn, turnOff })

const runAction = vi.fn(async (_a: HeroAction) => undefined)
const caller: HeroCaller = {
  pending: false, error: null, runAction, runCall: async () => true, sendCall: async () => 'done', refresh: async () => undefined, runValue: async () => undefined,
}
const mount = (control: HeroControl) =>
  mountScreen(React.createElement(HeroControlView, { control, locale: 'en', caller, online: true }), {})

describe('hero power toggle', () => {
  it('unknown: both commands, each sends its own action, neither active', async () => {
    runAction.mockClear()
    mount(toggle(null))
    const on = await screen.findByRole('button', { name: 'Turn on' })
    expect(on.getAttribute('aria-selected')).not.toBe('true')
    await act(async () => { fireEvent.click(on) })
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Turn off' })) })
    expect(runAction.mock.calls.map((c) => c[0].id)).toEqual(['on', 'off'])
  })
  it('known: the single button, as before', async () => {
    mount(toggle(true))
    await screen.findByRole('button', { name: 'Turn off' })
    expect(screen.queryByRole('button', { name: 'Turn on' })).toBeNull()
  })
})

describe('hero stepper', () => {
  const slider = (value: number | null): HeroControl => ({
    kind: 'slider', id: 'level', label: { en: 'Level', it: 'Livello' }, value, min: 0, max: 100, step: 10, unit: '%',
    call: { cap: 'brightness', method: 'set', args: {} }, valueArg: 'level',
  })
  it('an unknown level draws no stepper', () => {
    mount(slider(null))
    expect(screen.queryByTestId('hero-stepper-level')).toBeNull()
  })
  it('a known level draws it', async () => {
    mount(slider(40))
    await screen.findByTestId('hero-stepper-level')
  })
})

describe('HeroIconSegments', () => {
  it('unknown toggle: both commands as segments, each sends its own action', async () => {
    runAction.mockClear()
    mountScreen(React.createElement(HeroIconGroup, { controls: [toggle(null)], locale: 'en', caller, online: true }), {})
    await act(async () => { fireEvent.click(await screen.findByRole('button', { name: 'Turn off' })) })
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Turn on' })) })
    expect(runAction.mock.calls.map((c) => c[0].id)).toEqual(['off', 'on'])
  })
})

describe('power tile', () => {
  it('unknown: nothing toggles, the tap opens the device (its page offers both commands)', async () => {
    runAction.mockClear()
    const onOpen = vi.fn()
    const model = {
      deviceId: 9, name: 'Kitchen', state: 'unknown', look: { icon: 'power', tone: 'muted' },
      statusLine: [], primary: toggle(null), trailing: null,
    } as unknown as HeroRowModel
    mountScreen(React.createElement(QuickActionTile, {
      deviceId: 9, name: 'Kitchen', online: true, controlKind: 'media-player', device: { type: 'media-player' }, model, icon: 'power', tone: 'muted',
      onOpen, openLabel: 'Open Kitchen',
    }), {})
    fireEvent.click(await screen.findByRole('button', { name: 'Open Kitchen' }))
    expect(onOpen).toHaveBeenCalledTimes(1)
    expect(runAction).not.toHaveBeenCalled()
  })
})

describe('switch tile', () => {
  it('unknown: the tap opens the device and sends no setState', async () => {
    const onOpen = vi.fn()
    mountScreen(React.createElement(QuickActionTile, {
      deviceId: 9, name: 'Kitchen', online: true, controlKind: 'switch', device: { type: 'switch' }, icon: 'power', tone: 'muted',
      onOpen, openLabel: 'Open Kitchen',
    }), { hub: { 'switch.getStatus': null, 'switch.setState': null } })
    fireEvent.click(await screen.findByRole('button', { name: 'Open Kitchen' }))
    expect(onOpen).toHaveBeenCalledTimes(1)
  })
})
