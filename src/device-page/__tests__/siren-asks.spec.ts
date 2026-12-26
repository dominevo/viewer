/**
 * @vitest-environment jsdom
 *
 * Nothing in the app makes a siren sound on one tap, and nothing delays silencing it (planning#1422). A siren is one by its
 * type OR its role, and what it sounds with may be its own cap, a plain switch or a timed run.
 */
import type { HeroRowModel } from '@dominevo/types'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import React from 'react'

import { AccessoryControl } from '../../components/camera/accessory-controls/AccessoryControl.js'
import { HeroRowBody } from '../../hero/HeroRowBody.js'
import { HeroToggleSegments } from '../../hero/HeroToggleSegments.js'
import { DeviceDetailBody } from '../../screens/DeviceDetailBody.js'
import { hubCalls } from '../../testing/hub-stub.js'
import { mountScreen } from '../../testing/mount.js'
import { commandRule } from '../command-safety.js'
import { act as heroAct, tx } from '../fixtures/device-models.js'
import { kindSample } from '../fixtures/kind-models.js'

vi.mock('../../connection/ConnectionProvider.js', async () => (await import('../../testing/connection-stub.js')).connectionStubModule())

afterEach(cleanup)

const ID = 7
const NAME = 'Sample siren'
const settle = (): Promise<void> => act(async () => void (await new Promise((r) => setTimeout(r, 30))))
const commands = (): readonly string[] => hubCalls().map((c) => c.path).filter((p) => ['switch.setState', 'timedRun.runFor', 'timedRun.cancel'].includes(p))
const press = async (name: string): Promise<void> => {
  const button = await screen.findByRole('button', { name })
  await waitFor(() => expect(button.getAttribute('aria-disabled')).not.toBe('true'))
  await act(async () => void fireEvent.click(button))
}

/** The two ways a hub says "this is a siren"; the second is a plain switch with a role. */
const KINDS = [
  { type: 'siren', role: null },
  { type: 'switch', role: 'siren' },
] as const
type Kind = (typeof KINDS)[number] | { readonly type: 'switch'; readonly role: null }

const hub = (on: boolean | null, activeUntil: number | null = null): Record<string, unknown> => ({
  'auth.me': { id: 'u1', username: 'operator', isAdmin: true },
  'switch.getStatus': on === null ? null : { on },
  'switch.setState': {},
  'timedRun.getStatus': { activeUntil, quickRun: { duration: 30, unit: 'min' } },
  'timedRun.runFor': { ok: true },
  'timedRun.cancel': {},
})

const power = (on: boolean | null) => ({
  kind: 'toggle' as const,
  id: 'own-power',
  label: tx('Power'),
  on,
  turnOn: { ...heroAct('own-power.on', tx('Turn on'), 'power', 'switch', 'setState'), call: { cap: 'switch', method: 'setState', args: { on: true } } },
  turnOff: { ...heroAct('own-power.off', tx('Turn off'), 'power', 'switch', 'setState'), call: { cap: 'switch', method: 'setState', args: { on: false } } },
})

const listRow = (kind: Kind, features: readonly string[], on: boolean | null, activeUntil: number | null = null): void =>
  void mountScreen(React.createElement(AccessoryControl, { device: { id: ID, name: NAME, online: true, features, ...kind } }), { hub: hub(on, activeUntil) })

const heroRow = (kind: Kind, on: boolean | null, controlKind: 'switch' | 'none' | 'climate', extras: HeroRowModel['extras'] = undefined): void => {
  const model: HeroRowModel = {
    deviceId: ID, name: NAME, type: kind.type, state: 'off', stateAssumed: false, look: { icon: 'siren', tone: 'muted', background: 'plain', animation: 'none' },
    scene: { id: 'generic', mode: null, level: null }, statusLine: [], primary: power(on), timedRun: null, trailing: null, extras,
  }
  mountScreen(
    React.createElement(HeroRowBody, { deviceId: ID, name: NAME, online: true, model, controlKind, device: kind, onOpen: () => undefined, openLabel: 'Open' }),
    { hub: hub(on) },
  )
}

const page = (kind: Kind): void =>
  void mountScreen(React.createElement(DeviceDetailBody, { deviceId: ID, deviceName: NAME }), {
    hub: {
      ...hub(false),
      'deviceManager.listAll': [{ id: ID, name: NAME, online: true, features: ['switch', 'timed-run'], ...kind }],
      'heroLayout.getHeroModel': {
        ...kindSample('plug'),
        deviceId: ID,
        name: NAME,
        ...kind,
        page: { powerCycle: null, siren: { sounding: false, title: tx('Silent'), endsAt: null, estimated: false, sound: power(false).turnOn, stop: power(false).turnOff, amounts: [] } },
        timedRun: { activeUntil: null, quickRun: { duration: 30, unit: 'min' }, run: heroAct('timed-run.run', tx('Run'), 'timer', 'timed-run', 'runFor'), cancel: heroAct('timed-run.cancel', tx('Stop'), 'square', 'timed-run', 'cancel'), remaining: null },
      },
    },
  })

describe('the rule', () => {
  it.each(KINDS)('asks for everything a siren can do but silencing it ($type, $role)', (kind) => {
    for (const [cap, method] of [['timed-run', 'runFor'], ['siren', 'trigger'], ['siren', 'something-new'], ['switch', 'powerCycle'], ['switch', 'toggle'], ['some-new-cap', 'start']] as const)
      expect(commandRule(kind, { cap, method }), `${cap}.${method}`).toBe('ask')
    expect(commandRule(kind, { cap: 'switch', method: 'setState', args: { on: true } })).toBe('ask')
    // What it is asked for is not said: it could be on.
    expect(commandRule(kind, { cap: 'switch', method: 'setState' })).toBe('ask')
    expect(commandRule(kind, { cap: 'switch', method: 'setState', args: { on: false } })).toBe('run')
    expect(commandRule(kind, { cap: 'timed-run', method: 'cancel' })).toBe('run')
    expect(commandRule(kind, { cap: 'siren', method: 'stop' })).toBe('run')
  })

  it('leaves a plug alone', () => {
    expect(commandRule({ type: 'switch', role: null }, { cap: 'timed-run', method: 'runFor' })).toBe('run')
    expect(commandRule({ type: 'switch', role: null }, { cap: 'switch', method: 'setState', args: { on: true } })).toBe('run')
  })
})

/** Every way the app can make it sound, outside and inside its page. */
const PATHS: readonly { readonly name: string; readonly call: string; readonly button: string; readonly yes?: string; readonly mount: (kind: Kind) => void }[] = [
  { name: 'the row switch', call: 'switch.setState', button: 'Off', mount: (kind) => listRow(kind, ['switch'], false) },
  { name: 'the row switch of an unknown state', call: 'switch.setState', button: 'On', mount: (kind) => listRow(kind, ['switch'], null) },
  { name: 'the row switch beside a timer', call: 'switch.setState', button: 'Turn on', mount: (kind) => listRow(kind, ['switch', 'timed-run'], false) },
  { name: 'the row timer', call: 'timedRun.runFor', button: 'Run 30 min', mount: (kind) => listRow(kind, ['switch', 'timed-run'], false) },
  { name: 'the row timer started again', call: 'timedRun.runFor', button: 'Restart', mount: (kind) => listRow(kind, ['switch', 'timed-run'], true, Date.now() + 600_000) },
  { name: 'the row icon', call: 'switch.setState', button: `Turn on ${NAME}`, mount: (kind) => heroRow(kind, false, 'switch') },
  { name: 'the row icon from the hub model', call: 'switch.setState', button: `Turn on ${NAME}`, mount: (kind) => heroRow(kind, false, 'climate') },
  { name: 'the row control from the hub model', call: 'switch.setState', button: 'Turn on', mount: (kind) => heroRow(kind, false, 'none') },
  { name: 'the row icon group from the hub model', call: 'switch.setState', button: 'Turn on', mount: (kind) => heroRow(kind, false, 'none', [{ ...power(true), id: 'other', turnOff: { ...power(true).turnOff, label: tx('Other off') } }]) },
  {
    name: 'the row toggle beside its shortcuts', call: 'switch.setState', button: 'Turn on',
    mount: (kind) => void mountScreen(React.createElement(HeroToggleSegments, { deviceId: ID, online: true, controls: [power(false)], device: { ...kind, name: NAME } }), { hub: hub(false) }),
  },
  { name: 'the page sound, also from a hub that states no question', call: 'switch.setState', button: 'Turn on', yes: 'Turn on', mount: (kind) => page(kind) },
  { name: 'the page timer', call: 'timedRun.runFor', button: 'Run 30 min', mount: (kind) => page(kind) },
]

describe.each(KINDS)('a siren ($type, $role)', (kind) => {
  it.each(PATHS)('$name asks, and only a yes sends it', async ({ mount, button, call, yes = 'Run' }) => {
    mount(kind)
    await press(button)
    await screen.findByText(new RegExp(`: ${NAME}$`))
    expect(commands()).toEqual([])
    fireEvent.click(screen.getByText('Cancel'))
    await settle()
    expect(commands()).toEqual([])
    await press(button)
    await screen.findByText(new RegExp(`: ${NAME}$`))
    const words = screen.getAllByText(yes)
    const sure = words[words.length - 1]
    if (sure === undefined) throw new Error(yes)
    fireEvent.click(sure)
    await waitFor(() => expect(commands()).toEqual([call]))
  })

  it.each([
    { name: 'the row switch', button: 'On', call: 'switch.setState', mount: () => listRow(kind, ['switch'], true) },
    { name: 'the row timer', button: 'Stop', call: 'timedRun.cancel', mount: () => listRow(kind, ['switch', 'timed-run'], true, Date.now() + 600_000) },
    { name: 'the row icon', button: `Turn off ${NAME}`, call: 'switch.setState', mount: () => heroRow(kind, true, 'switch') },
    { name: 'the row control from the hub model', button: 'Turn off', call: 'switch.setState', mount: () => heroRow(kind, true, 'none') },
  ])('$name silences it at once', async ({ mount, button, call }) => {
    mount()
    await press(button)
    await waitFor(() => expect(commands()).toEqual([call]))
  })
})

it('a plug still switches on one tap', async () => {
  listRow({ type: 'switch', role: null }, ['switch', 'timed-run'], false)
  await press('Turn on')
  await waitFor(() => expect(commands()).toEqual(['switch.setState']))
})
