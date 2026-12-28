/**
 * @vitest-environment jsdom
 *
 * A garage door, a gate and a door never move on one tap, whichever control of the page is used: the question comes from the
 * page's one sender. The rule is the web card's own: a blind, a cover with no role and one with a role nobody knows move at once.
 */
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { HeroControl, HeroModel } from '@dominevo/types'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import React from 'react'

import { armDeviceCardConfirm, dropDeviceCard, presentDeviceCard } from '../../device-embed/device-card-session.js'
import { DeviceDetailBody } from '../../screens/DeviceDetailBody.js'
import { hubCalls } from '../../testing/hub-stub.js'
import { mountScreen } from '../../testing/mount.js'
import { commandRule } from '../command-safety.js'
import { act as heroAct, cover, garage, picker, row, tx, vacuum } from '../fixtures/device-models.js'

vi.mock('../../connection/ConnectionProvider.js', async () => (await import('../../testing/connection-stub.js')).connectionStubModule())

const SECURE = ['cover-garage', 'cover-gate', 'cover-door'] as const
const FREE = ['cover-blind', null, 'cover-from-a-newer-hub'] as const
const settle = (): Promise<void> => act(async () => void (await new Promise((r) => setTimeout(r, 30))))
const last = (text: string): HTMLElement => {
  const all = screen.getAllByText(text)
  const node = all[all.length - 1]
  if (node === undefined) throw new Error(text)
  return node
}
const commands = (): readonly string[] => hubCalls().map((c) => c.path).filter((p) => /^(cover|switch|timedRun|vacuumControl)\.(?!getStatus)/.test(p))

/** The garage with one more control of every kind, as a newer hub could send: none has a rule of its own. */
const EXTRA: readonly HeroControl[] = [
  picker('cover.preset', tx('Preset'), 'a', { a: tx('Low'), b: tx('Half') }, 'cover', 'setPreset', 'preset'),
  { kind: 'toggle', id: 'cover.vent', label: tx('Vent'), on: false, turnOn: heroAct('vent.on', tx('Vent on'), 'power', 'cover', 'ventOn'), turnOff: heroAct('vent.off', tx('Vent off'), 'power', 'cover', 'ventOff') },
]
const withRole = (role: string | null): HeroModel => ({
  ...garage,
  role,
  ownPower: { source: 'switch', on: false, assumed: false, turnOn: heroAct('own-power.on', tx('Turn on'), 'power', 'switch', 'setOn'), turnOff: heroAct('own-power.off', tx('Turn off'), 'power', 'switch', 'setOff') },
  timedRun: { activeUntil: null, quickRun: { duration: 30, unit: 'min' }, run: heroAct('timed-run.run', tx('Run'), 'timer', 'timed-run', 'runFor'), cancel: heroAct('timed-run.cancel', tx('Stop'), 'square', 'timed-run', 'cancel'), remaining: null },
  rows: [...garage.rows, row('valve', 'power', EXTRA)],
})

async function open(model: HeroModel): Promise<void> {
  mountScreen(React.createElement(DeviceDetailBody, { deviceId: model.deviceId, deviceName: model.name }), {
    hub: {
      'auth.me': { id: 'u2', username: 'guest', isAdmin: false },
      'deviceManager.listAll': [{ id: model.deviceId, name: model.name, type: model.type, online: true, features: [] }],
      'heroLayout.getHeroModel': model,
      'timedRun.getStatus': { activeUntil: null, quickRun: { duration: 30, unit: 'min' } },
      ...Object.fromEntries(['cover.open', 'cover.close', 'cover.stop', 'cover.setPosition', 'cover.setTiltPosition', 'cover.setPreset', 'cover.ventOn', 'switch.setOn', 'vacuumControl.stop'].map((p) => [p, {}])),
      'timedRun.runFor': { ok: true },
    },
  })
  await screen.findByTestId('device-page')
}

afterEach(() => {
  cleanup()
  dropDeviceCard()
})

/** Every way the page has to move it, and the words of its question. */
const PATHS: readonly { readonly name: string; readonly call: string; readonly title: string; readonly yes: string; readonly go: () => void | Promise<void> }[] = [
  { name: 'open', call: 'cover.open', title: 'Open: Sample garage', yes: 'Open', go: () => void fireEvent.click(screen.getByTestId('device-page-cover.open')) },
  { name: 'close', call: 'cover.close', title: 'Close: Sample garage', yes: 'Close', go: () => void fireEvent.click(screen.getByTestId('device-page-cover.close')) },
  { name: 'tilt slider', call: 'cover.setTiltPosition', title: 'Tilt: Sample garage', yes: 'Run', go: () => void fireEvent.keyDown(screen.getByTestId('device-page-cover.tilt'), { key: 'ArrowRight' }) },
  { name: 'chip', call: 'cover.setPreset', title: 'Preset: Sample garage', yes: 'Run', go: () => void fireEvent.click(screen.getByRole('button', { name: 'Half' })) },
  { name: 'switch', call: 'cover.ventOn', title: 'Vent on: Sample garage', yes: 'Vent on', go: () => void fireEvent.click(screen.getByRole('button', { name: 'On' })) },
  { name: 'power', call: 'switch.setOn', title: 'Turn on: Sample garage', yes: 'Turn on', go: () => void fireEvent.click(screen.getByTestId('device-page-own-power.on')) },
  { name: 'timer', call: 'timedRun.runFor', title: 'Run 30 min: Sample garage', yes: 'Run', go: async () => void fireEvent.click(await screen.findByTestId('device-page-timer')) },
]

describe.each(SECURE)('a cover that is a way in (%s)', (role) => {
  it.each(PATHS)('$name asks first, and only a yes sends it', async ({ call, title, yes, go }) => {
    await open(withRole(role))
    await go()
    // The timer's words carry its length: the device's name is what every question ends with.
    await screen.findByText(call.startsWith('timedRun') ? /: Sample garage$/ : title)
    expect(commands()).toEqual([])
    fireEvent.click(screen.getByText('Cancel'))
    await settle()
    expect(commands()).toEqual([])
    await go()
    await screen.findByText(/: Sample garage$/)
    fireEvent.click(last(yes))
    await waitFor(() => expect(commands()).toEqual([call]))
  })

  it('stops at once, and has no position to set', async () => {
    await open(withRole(role))
    expect(screen.queryByTestId('device-page-cover.position')).toBeNull()
    fireEvent.click(screen.getByTestId('device-page-cover.stop'))
    await waitFor(() => expect(commands()).toEqual(['cover.stop']))
  })

  it('a link asks once', async () => {
    presentDeviceCard({ deviceId: garage.deviceId, deviceName: garage.name, deviceType: 'cover' })
    armDeviceCardConfirm(garage.deviceId, 'garage-open')
    await open(withRole(role))
    await screen.findByText('Open: Sample garage')
    fireEvent.click(last('Open'))
    await waitFor(() => expect(commands()).toEqual(['cover.open']))
    await settle()
    expect(screen.queryByText('Open: Sample garage')).toBeNull()
  })
})

describe.each(FREE)('a cover that is not (%s)', (role) => {
  it('moves at once and takes a position, as its web card', async () => {
    await open({ ...cover, role })
    fireEvent.click(screen.getByTestId('device-page-cover.open'))
    await waitFor(() => expect(commands()).toEqual(['cover.open']))
    expect(screen.getByTestId('device-page-cover.position')).toBeTruthy()
  })
})

describe('the question the hub states', () => {
  /** A cover the page has no rule for, on a hub that says its movements ask. */
  const asking = (word: string): HeroModel => ({
    ...cover,
    role: 'cover-from-a-newer-hub',
    rows: cover.rows.map((r) => ({ ...r, controls: r.controls.map((c) => (c.kind === 'slider' ? Object.assign({}, c, { confirm: word }) : c)) })),
  })
  it.each(['press', 'a-word-from-a-newer-hub'])('a slider that says it asks (%s) is not moved on one touch', async (word) => {
    await open(asking(word))
    fireEvent.keyDown(screen.getByTestId('device-page-cover.position'), { key: 'ArrowRight' })
    await screen.findByText(/^Position: /)
    expect(commands()).toEqual([])
    fireEvent.click(last('Run'))
    await waitFor(() => expect(commands()).toEqual(['cover.setPosition']))
  })
  it('a way in is asked for by its own name, whoever states the question', async () => {
    const stated: HeroModel = { ...garage, rows: garage.rows.map((r) => ({ ...r, controls: r.controls.map((c) => (c.kind === 'action' && c.action.call.method !== 'stop' ? { ...c, action: { ...c.action, confirm: 'press' as const } } : c)) })) }
    await open(stated)
    fireEvent.click(screen.getByTestId('device-page-cover.open'))
    await screen.findByText('Open: Sample garage')
    expect(commands()).toEqual([])
  })
})

it('a robot\'s stop ends its task, so it asks, as on its web card', async () => {
  const stopping: HeroModel = { ...vacuum, rows: [row('vacuum', 'bot', [{ kind: 'action', action: heroAct('vacuum.stop', tx('Stop'), 'square', 'vacuum-control', 'stop') }])] }
  await open(stopping)
  fireEvent.click(screen.getByTestId('device-page-vacuum.stop'))
  await screen.findByText('Stop: Sample robot')
  expect(commands()).toEqual([])
})

describe('the rule', () => {
  it('a position is never sent to a way in, whatever carries it', () => {
    expect(commandRule({ type: 'cover', role: 'cover-garage' }, { cap: 'cover', method: 'setPosition' })).toBe('never')
    expect(commandRule({ type: 'cover', role: 'cover-blind' }, { cap: 'cover', method: 'setPosition' })).toBe('run')
  })

  it('no other file of the page has a sender of its own', () => {
    const dir = join(process.cwd(), 'src/device-page')
    const senders = readdirSync(dir).filter((f) => /\.tsx?$/.test(f) && /useHeroCaller\(|useCapMutator\(|useAlarmCommands\(|capMutate/.test(readFileSync(join(dir, f), 'utf8')))
    // Consumables have one command, "mark as replaced", with a question of its own. An alarm shares its row's sender
    // and asks through the page (`alarm-page.spec.ts`).
    expect(senders.sort()).toEqual(['AlarmBlock.tsx', 'use-consumables.ts', 'use-page-commands.ts'])
  })
  it.each([
    ['workload', 'stop', 'ask'],
    ['workload', 'restart', 'ask'],
    ['workload', 'forceStop', 'ask'],
    ['workload', 'start', 'run'],
    ['workload', 'pause', 'run'],
    ['workload', 'resume', 'run'],
    ['reboot', 'reboot', 'ask'],
  ])('%s.%s: %s, as on its web card', (cap, method, rule) => {
    expect(commandRule({ type: 'workload', role: 'host' }, { cap, method, args: {} })).toBe(rule)
  })
})
