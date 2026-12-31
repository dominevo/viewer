/**
 * @vitest-environment jsdom
 *
 * `KitRemotePad` (planning#1696): what it says before the hub answered, when it stops repeating a held key, and what
 * of one device never reaches the next. The hooks, the key pad and the source picker are the real ones; the wire and
 * the connection are stood in for.
 */
import { CommandOutcomeUnknownError } from '@dominevo/sdk'
import { deriveDefaultLayout } from '@dominevo/types'
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import React, { useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { emitAppState } from '../../testing/app-state-control.js'
import { resetStubConnection, setStubConnection } from '../../testing/connection-stub.js'
import { setTestFocused } from '../../testing/focus-control.js'
import { hubCalls } from '../../testing/hub-stub.js'
import { mountScreen } from '../../testing/mount.js'
import { useRemoteReads } from '../../components/remote/RemotePad.js'
import { HOLD_DELAY_MS, REPEAT_GAP_MS } from '../../components/remote/remote-hold-repeat.js'
import { KitFrameContext } from '../kit-frame.js'
import { KitRemotePad, type KitRemotePadProps, type KitRemotePadStatus } from '../KitRemotePad.js'

vi.mock('../../connection/ConnectionProvider.js', async () =>
  (await import('../../testing/connection-stub.js')).connectionStubModule(),
)
// The real package loads the untranspiled `react-native`; only the context is read here.
vi.mock('@react-navigation/native', async () => ({ NavigationContext: (await import('react')).createContext(undefined) }))

const ADMIN = { id: 'u1', username: 'tester', isAdmin: true }
const at = (row: number, col: number) => ({ row, col, rowSpan: 1, colSpan: 1 })
const LAYOUT = {
  columns: 3,
  rows: 1,
  buttons: [
    { id: 'up', ...at(0, 0), role: 'up', icon: 'chevron-up' },
    { id: 'mu', ...at(0, 1), role: 'mute', icon: 'volume-x' },
    { id: 'src', ...at(0, 2), role: 'source_select' },
  ],
  groups: [],
}
const SOURCES = [{ kind: 'sequence', id: 'hdmi-1', name: 'HDMI 1', steps: ['source', 'ok'] }]
const describeOf = (roles: readonly string[], sources: readonly unknown[] = SOURCES) => ({
  roles: roles.map((role) => ({ role, resolution: 'native', label: role })),
  power: 'none',
  sources,
})

function hub(extra: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    'auth.me': ADMIN,
    'mediaPlayerCommands.describe': describeOf(['up', 'mute']),
    'remote.getLayout': LAYOUT,
    'mediaPlayer.getStatus': { state: 'on', assumedFields: [] },
    'remote.sendCommand': { status: 'sent', sends: 1 },
    'remote.sendMediaCommand': { status: 'sent', sends: 2 },
    ...extra,
  }
}

const sends = (): readonly unknown[] => hubCalls().filter((c) => c.path === 'remote.sendCommand').map((c) => c.input)

interface Controls {
  setDevice: (id: number) => void
  setShown: (shown: boolean) => void
  setVisible: (visible: boolean) => void
  rerender: () => void
}

interface Mounted extends Controls {
  readonly states: KitRemotePadStatus[]
}

/** Keeps the reads of device 6 in the cache, as a device seen a moment ago: its pad is ready at once. */
function KnownDevice(): null {
  useRemoteReads(6, true)
  return null
}

function mountPad(responses: Record<string, unknown> = hub(), props: Partial<KitRemotePadProps> = {}): Mounted {
  const states: KitRemotePadStatus[] = []
  const controls: Controls = { setDevice: () => undefined, setShown: () => undefined, setVisible: () => undefined, rerender: () => undefined }
  function Host(): React.JSX.Element {
    const [deviceId, setDevice] = useState(5)
    const [shown, setShown] = useState(true)
    const [visible, setVisible] = useState(true)
    const [, setTick] = useState(0)
    Object.assign(controls, { setDevice, setShown, setVisible, rerender: () => setTick((n) => n + 1) })
    return React.createElement(
      KitFrameContext.Provider,
      { value: { appId: 'dash', visible } },
      React.createElement(KnownDevice),
      shown ? React.createElement(KitRemotePad, { ...props, deviceId, onStatusChange: (s) => states.push(s) }) : null,
    )
  }
  mountScreen(React.createElement(Host), { hub: responses })
  return Object.assign(controls, { states })
}

const settle = (ms = 0): Promise<void> => act(async () => { await vi.advanceTimersByTimeAsync(ms) })
const key = (id: string): HTMLElement => screen.getByTestId(`remote-key-${id}`)
const press = (element: HTMLElement): void => { fireEvent.mouseDown(element) }
const release = (element: HTMLElement): void => {
  fireEvent.mouseUp(element)
  fireEvent.click(element)
}

/**
 * A hold that the web renderer does not end by itself when the key goes, as a phone does not either: a mouse press on a
 * removed node is terminated by the renderer, a key held down is not.
 */
const holdByKeyboard = (element: HTMLElement): void => { fireEvent.keyDown(element, { key: 'Enter' }) }

/** Hold `up` until it has repeated, and say how many sends there were. */
async function holdUp(hold: (element: HTMLElement) => void = press): Promise<number> {
  await settle()
  hold(key('up'))
  await settle(HOLD_DELAY_MS + REPEAT_GAP_MS * 3)
  const count = sends().length
  expect(count).toBeGreaterThan(1)
  return count
}

async function noMoreSends(before: number): Promise<void> {
  await settle(REPEAT_GAP_MS * 6)
  expect(sends()).toHaveLength(before)
}

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  cleanup()
  resetStubConnection()
  setTestFocused(true)
  vi.useRealTimers()
})

describe('KitRemotePad: what it says', () => {
  it('draws the saved layout and reports ready', async () => {
    const pad = mountPad()
    await settle(50)
    expect(key('up')).toBeTruthy()
    expect(pad.states.at(-1)).toBe('ready')
  })

  it('a read not answered yet is loading, never "no layout" or "no remote"', async () => {
    const pad = mountPad(hub({ 'remote.getLayout': () => new Promise(() => undefined) }))
    await settle(50)
    expect(screen.getByTestId('kit-remote-pad-loading')).toBeTruthy()
    expect(new Set(pad.states)).toEqual(new Set(['loading']))
  })

  it('with no hub and nothing read yet it is loading', async () => {
    setStubConnection({ state: 'offline' })
    const pad = mountPad()
    await settle(50)
    expect(pad.states.at(-1)).toBe('loading')
  })

  it('a failed read is failed, with a retry that reads again', async () => {
    let attempts = 0
    const pad = mountPad(hub({
      'remote.getLayout': (input: unknown) => {
        if (JSON.stringify(input).includes('"deviceId":6')) return LAYOUT
        attempts += 1
        if (attempts === 1) throw new Error('boom for Living room TV')
        return LAYOUT
      },
    }))
    await settle(50)
    expect(pad.states.at(-1)).toBe('failed')
    expect(document.body.textContent).toContain('The remote could not be loaded')
    expect(document.body.textContent).not.toContain('boom')
    fireEvent.click(screen.getByTestId('kit-remote-pad-retry'))
    await settle(50)
    expect(pad.states.at(-1)).toBe('ready')
  })

  it('an answer with no layout says no layout', async () => {
    const pad = mountPad(hub({ 'remote.getLayout': null }))
    await settle(50)
    expect(pad.states.at(-1)).toBe('no-layout')
    expect(document.body.textContent).toContain('This device has no remote layout yet.')
  })

  it('a device that is not a remote says so', async () => {
    const pad = mountPad(hub({ 'mediaPlayerCommands.describe': null, 'remote.getLayout': null }))
    await settle(50)
    expect(pad.states.at(-1)).toBe('no-remote')
    expect(document.body.textContent).toContain('This device has no remote.')
  })

  it('a device the hub refuses to this person is not for the account, and no name shows', async () => {
    const refusal = () => {
      throw Object.assign(new Error('FORBIDDEN: no access to Living room TV'), { data: { code: 'FORBIDDEN' } })
    }
    const pad = mountPad(hub({ 'mediaPlayerCommands.describe': refusal, 'remote.getLayout': refusal }))
    await settle(50)
    expect(pad.states.at(-1)).toBe('unavailable')
    expect(document.body.textContent).not.toContain('Living room')
    expect(screen.queryByTestId('kit-remote-pad-retry')).toBeNull()
  })

  it('a person without the remote feature is told it is not for the account', async () => {
    const pad = mountPad(hub({ 'auth.me': { ...ADMIN, isAdmin: false } }))
    await settle(50)
    expect(pad.states.at(-1)).toBe('unavailable')
    expect(screen.queryByTestId('remote-grid')).toBeNull()
  })

  it('a role, shape, tone and frame it does not know are drawn, not thrown on', async () => {
    mountPad(hub({
      'mediaPlayerCommands.describe': describeOf(['warp_drive', 'another_thing']),
      'remote.getLayout': {
        columns: 2,
        rows: 1,
        buttons: [
          { id: 'x', ...at(0, 0), role: 'warp_drive', shape: 'hexagon', tone: 'plaid', kind: 'slider' },
          { id: 'y', ...at(0, 1), role: 'another_thing', icon: 'no-such-icon' },
        ],
        groups: [{ id: 'g', frame: 'spiral', ...at(0, 0) }],
      },
    }))
    await settle(50)
    expect(key('x')).toBeTruthy()
    expect(key('y')).toBeTruthy()
  })

  it('takes the width the app gives it', async () => {
    mountPad(hub(), { maxWidth: 260 })
    await settle(50)
    expect(screen.getByTestId('remote-grid').style.maxWidth).toBe('260px')
  })
})

describe('KitRemotePad: a held key', () => {
  it('repeats, and a release ends it', async () => {
    mountPad()
    await settle(50)
    await holdUp()
    release(key('up'))
    await noMoreSends(sends().length)
  })

  it('stops when the hub is lost', async () => {
    const pad = mountPad()
    await settle(50)
    const count = await holdUp()
    setStubConnection({ state: 'offline' })
    act(() => pad.rerender())
    await noMoreSends(count)
  })

  it('stops when the pad is unmounted', async () => {
    const pad = mountPad()
    await settle(50)
    const count = await holdUp(holdByKeyboard)
    act(() => pad.setShown(false))
    await noMoreSends(count)
  })

  it('stops when the app goes to the background', async () => {
    mountPad()
    await settle(50)
    const count = await holdUp()
    act(() => emitAppState('background'))
    await noMoreSends(count)
  })

  it('stops when another app is put in front', async () => {
    const pad = mountPad()
    await settle(50)
    const count = await holdUp()
    act(() => pad.setVisible(false))
    await noMoreSends(count)
  })

  it('stops when a page covers the app', async () => {
    mountPad()
    await settle(50)
    const count = await holdUp()
    act(() => setTestFocused(false))
    await noMoreSends(count)
  })

  it('stops when the device changes, and nothing of the old one is sent for the new one', async () => {
    const pad = mountPad()
    await settle(50)
    const count = await holdUp()
    act(() => pad.setDevice(6))
    await noMoreSends(count)
  })

  it('a late refusal of the old device does not show on the new one', async () => {
    let answer: (value: unknown) => void = () => undefined
    const pad = mountPad(hub({ 'remote.sendCommand': () => new Promise((resolve) => { answer = resolve }) }))
    await settle(50)
    release(key('mu'))
    await settle()
    act(() => pad.setDevice(6))
    await settle(50)
    await act(async () => answer({ status: 'refused', reason: 'unbound-role' }))
    await settle(50)
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('a refused command ends the repeat and shows the reason', async () => {
    mountPad(hub({ 'remote.sendCommand': { status: 'refused', reason: 'unbound-role', detail: 'Teach the key.' } }))
    await settle(50)
    press(key('up'))
    await settle(HOLD_DELAY_MS + REPEAT_GAP_MS * 6)
    expect(sends()).toHaveLength(1)
    expect(screen.getByRole('alert').textContent).toBe('That button has no command yet. Teach the key.')
  })

  it('a command nobody answered is not reported as refused', async () => {
    mountPad(hub({ 'remote.sendCommand': () => { throw new CommandOutcomeUnknownError() } }))
    await settle(50)
    release(key('mu'))
    await settle(50)
    expect(screen.getByRole('alert').textContent).toBe('Connection lost: it is not known whether the command was carried out. Check before trying again.')
  })
})

describe('KitRemotePad: the source picker', () => {
  it('opens inside an app frame and a pick is sent', async () => {
    mountPad()
    await settle(50)
    fireEvent.click(key('src'))
    await settle(50)
    fireEvent.click(screen.getByTestId('remote-source-option-hdmi-1'))
    await settle(50)
    expect(hubCalls().filter((c) => c.path === 'remote.sendMediaCommand').map((c) => c.input)).toEqual([
      { deviceId: 5, command: 'selectSource', source: 'HDMI 1', repeat: 1 },
    ])
  })

  it('does not stay over another app', async () => {
    const pad = mountPad()
    await settle(50)
    fireEvent.click(key('src'))
    await settle(50)
    expect(screen.getByTestId('remote-source-option-hdmi-1')).toBeTruthy()
    act(() => pad.setVisible(false))
    await settle(500)
    expect(screen.queryByTestId('remote-source-option-hdmi-1')).toBeNull()
  })
})

describe('KitRemotePad: after a wait', () => {
  it('reports each state once, as it changes', async () => {
    vi.useRealTimers()
    const pad = mountPad()
    await waitFor(() => expect(pad.states.at(-1)).toBe('ready'))
    expect(pad.states).toEqual(['loading', 'ready'])
  })
})

const TV_ROLES = ['power', 'up', 'down', 'left', 'right', 'ok', 'back', 'home', 'menu', 'pause', 'volume_up', 'volume_down', 'mute', 'channel_up', 'channel_down']

/** A television with no layout template: the hub answers the layout it derives. */
function television(roles: readonly string[] = TV_ROLES): Record<string, unknown> {
  return hub({
    'mediaPlayerCommands.describe': describeOf(roles, []),
    'remote.getLayout': deriveDefaultLayout((role) => roles.includes(role), []),
  })
}

const drawnRoles = (): readonly string[] => screen.queryAllByTestId(/^remote-key-/).map((node) => node.getAttribute('data-testid')!.replace('remote-key-', ''))

describe('KitRemotePad: the default pad', () => {
  it('is a ring and large keys, with the two captions, not a grid', async () => {
    mountPad(television())
    await settle(50)
    expect(screen.getByTestId('remote-ring')).toBeTruthy()
    expect(screen.queryByTestId('remote-grid')).toBeNull()
    for (const name of ['Power', 'Up', 'OK', 'Back', 'Home', 'Menu', 'Pause', 'Volume down', 'Volume up', 'Channel down', 'Channel up']) {
      expect(screen.getByRole('button', { name })).toBeTruthy()
    }
    expect(document.body.textContent).toContain('Volume')
    expect(document.body.textContent).toContain('Channel')
  })

  it('draws no key the device lacks, and no caption over nothing', async () => {
    mountPad(television(['up', 'ok', 'home']))
    await settle(50)
    expect(drawnRoles()).toEqual(['dpad-up', 'dpad-ok', 'back-home-menu-home'])
    expect(document.body.textContent).not.toContain('Volume')
    expect(document.body.textContent).not.toContain('Channel')
  })

  it('hides its power key when the app draws one', async () => {
    mountPad(television(), { hidePower: true })
    await settle(50)
    expect(screen.queryByRole('button', { name: 'Power' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Back' })).toBeTruthy()
  })

  it('in a short box is the ring and one row', async () => {
    mountPad(television(), { height: 320 })
    await settle(50)
    expect(screen.getByTestId('remote-ring')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Menu' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Power' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Channel up' })).toBeNull()
    for (const name of ['Back', 'Home', 'Volume down', 'Volume up']) expect(screen.getByRole('button', { name })).toBeTruthy()
  })

  it('a held arrow repeats and a release ends it', async () => {
    mountPad(television())
    await settle(50)
    press(screen.getByRole('button', { name: 'Up' }))
    await settle(HOLD_DELAY_MS + REPEAT_GAP_MS * 3)
    expect(sends().length).toBeGreaterThan(1)
    release(screen.getByRole('button', { name: 'Up' }))
    await noMoreSends(sends().length)
  })

  it('a held key stops repeating when the pad goes', async () => {
    const pad = mountPad(television())
    await settle(50)
    holdByKeyboard(screen.getByRole('button', { name: 'Volume up' }))
    await settle(HOLD_DELAY_MS + REPEAT_GAP_MS * 3)
    const count = sends().length
    expect(count).toBeGreaterThan(1)
    act(() => pad.setShown(false))
    await noMoreSends(count)
  })

  it('two quick taps are both sent, in order, while the first is still unanswered', async () => {
    mountPad({ ...television(), 'remote.sendCommand': () => new Promise(() => undefined) })
    await settle(50)
    release(screen.getByRole('button', { name: 'Back' }))
    release(screen.getByRole('button', { name: 'Home' }))
    await settle(50)
    expect(sends()).toEqual([
      { deviceId: 5, role: 'back', repeat: 1 },
      { deviceId: 5, role: 'home', repeat: 1 },
    ])
  })
})

describe('KitRemotePad: a saved layout', () => {
  it('keeps its arrangement and leaves out what the device lacks', async () => {
    mountPad(hub({ 'mediaPlayerCommands.describe': describeOf(['up']) }))
    await settle(50)
    expect(screen.getByTestId('remote-grid')).toBeTruthy()
    expect(screen.queryByTestId('remote-default-pad')).toBeNull()
    expect(screen.queryByTestId('remote-key-mu')).toBeNull()
    expect(key('up')).toBeTruthy()
  })

  it('hides its power key when the app draws one', async () => {
    const layout = { ...LAYOUT, buttons: [...LAYOUT.buttons.slice(0, 1), { id: 'pw', ...at(0, 1), role: 'power', icon: 'power' }] }
    mountPad(hub({ 'mediaPlayerCommands.describe': describeOf(['up', 'power']), 'remote.getLayout': layout }), { hidePower: true })
    await settle(50)
    expect(screen.queryByTestId('remote-key-pw')).toBeNull()
    expect(key('up')).toBeTruthy()
  })
})
