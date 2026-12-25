/**
 * @vitest-environment jsdom
 *
 * The full-screen remote, mounted against a stub hub: it draws the saved
 * layout, a press is `remote.sendCommand`, a refusal and a failure are
 * SHOWN, an unknown power says unknown, and a group's title is never drawn.
 *
 * `REMOTE_SHOTS_DIR=<dir> npx vitest run src/screens/__tests__/remote-screen-mount.spec.ts`
 * also dumps the rendered page as standalone HTML per theme and width, for
 * the web screenshots (the viewer's own Expo web build needs a live hub).
 */
import { CommandOutcomeUnknownError } from '@dominevo/sdk'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import AsyncStorage from '@react-native-async-storage/async-storage'
import fs from 'node:fs'
import path from 'node:path'
import React from 'react'

import { hubCalls } from '../../testing/hub-stub.js'
import { mountScreen } from '../../testing/mount.js'
import { THEME_STORAGE_KEY } from '../../theme/resolve-theme.js'
import { RemoteScreen } from '../RemoteScreen.js'

// The shared stub draws `Svg`/`Path` as plain Views, so a vector icon would be
// blank in the HTML dump. Here they are the real SVG elements, as on the web.
vi.mock('react-native-svg', async () => {
  const React = await import('react')
  const tag = (name: string) => {
    const Node = ({ children, ...props }: Record<string, unknown>) => {
      const { style: _style, ...rest } = props
      return React.createElement(name, rest, children as React.ReactNode)
    }
    return Node
  }
  const Svg = tag('svg')
  return {
    __esModule: true,
    default: Svg,
    Svg,
    Circle: tag('circle'),
    Ellipse: tag('ellipse'),
    G: tag('g'),
    Line: tag('line'),
    Path: tag('path'),
    Polygon: tag('polygon'),
    Polyline: tag('polyline'),
    Rect: tag('rect'),
    Defs: tag('defs'),
    ClipPath: tag('clipPath'),
  }
})

// The remote reads need the `device.remote` feature (planning#921): mount holding it.
const features = vi.hoisted(() => ({ remote: true }))
vi.mock('../../data/use-me.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../data/use-me.js')>()),
  useHasFeature: () => features.remote,
}))

vi.mock('../../connection/ConnectionProvider.js', async () =>
  (await import('../../testing/connection-stub.js')).connectionStubModule(),
)

function screenFor(name: string): React.ReactElement {
  return React.createElement(RemoteScreen, { deviceId: 5, deviceName: name })
}

const r = (row: number, col: number, rowSpan = 1, colSpan = 1) => ({ row, col, rowSpan, colSpan })
const LAYOUT = {
  columns: 4,
  rows: 9,
  buttons: [
    { id: 'pw', ...r(0, 0), role: 'power', icon: 'power', tone: 'danger', shape: 'round' },
    { id: 'in', ...r(0, 1), role: 'input', icon: 'log-in', shape: 'rounded' },
    { id: 'nf', ...r(0, 2), role: 'custom:netflix', icon: 'app:netflix', label: 'Netflix', shape: 'pill', colSpan: 2 },
    { id: 'up', ...r(2, 1), role: 'up', icon: 'chevron-up', groupId: 'dpad', shape: 'round' },
    { id: 'lf', ...r(3, 0), role: 'left', icon: 'chevron-left', groupId: 'dpad', shape: 'round' },
    { id: 'ok', ...r(3, 1), role: 'ok', label: 'OK', groupId: 'dpad', shape: 'round', tone: 'accent' },
    { id: 'rt', ...r(3, 2), role: 'right', icon: 'chevron-right', groupId: 'dpad', shape: 'round' },
    { id: 'dn', ...r(4, 1), role: 'down', icon: 'chevron-down', groupId: 'dpad', shape: 'round' },
    { id: 'vu', ...r(2, 3), role: 'volume_up', icon: 'plus', groupId: 'vol', shape: 'round' },
    { id: 'vd', ...r(3, 3), role: 'volume_down', icon: 'minus', groupId: 'vol', shape: 'round' },
    { id: 'rd', ...r(6, 0), role: 'custom:red', tone: 'red' },
    { id: 'gr', ...r(6, 1), role: 'custom:green', tone: 'green' },
    { id: 'ye', ...r(6, 2), role: 'custom:yellow', tone: 'yellow' },
    { id: 'bl', ...r(6, 3), role: 'custom:blue', tone: 'blue' },
    { id: 'd1', ...r(7, 0), role: 'digit_1', label: '1', groupId: 'num' },
    { id: 'd2', ...r(7, 1), role: 'digit_2', label: '2', groupId: 'num' },
    { id: 'd3', ...r(7, 2), role: 'digit_3', label: '3', groupId: 'num' },
    { id: 'mu', ...r(8, 3), role: 'mute', icon: 'volume-x' },
    { id: 'src', ...r(8, 0, 1, 2), role: 'source_select' },
  ],
  groups: [
    { id: 'div1', componentId: 'core:divider', frame: 'divider', ...r(1, 0, 1, 4), title: 'Navigation' },
    { id: 'dpad', componentId: 'core:dpad', frame: 'dpad', ...r(2, 0, 3, 3), title: 'Pad' },
    { id: 'vol', componentId: 'core:rocker', frame: 'rocker-v', ...r(2, 3, 2, 1), title: 'Volume' },
    { id: 'div2', componentId: 'core:divider', frame: 'divider', ...r(5, 0, 1, 4), title: 'Colours' },
    { id: 'num', componentId: 'core:keypad', frame: 'keypad', ...r(7, 0, 1, 3), title: 'Numbers' },
  ],
}
const BOUND = ['power', 'input', 'custom:netflix', 'up', 'left', 'ok', 'right', 'down', 'volume_up', 'volume_down', 'custom:red', 'custom:green', 'custom:yellow', 'custom:blue', 'digit_1', 'digit_2', 'digit_3']

function roleOf(role: string, resolution = 'native', label = role): Record<string, unknown> {
  return { role, resolution, label }
}

function describeOf(roles: readonly Record<string, unknown>[], sources: readonly unknown[] = []): Record<string, unknown> {
  return { roles, power: 'discrete', sources }
}

function hub(extra: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    'mediaPlayerCommands.describe': describeOf(BOUND.map((role) => roleOf(role))),
    'remote.getLayout': LAYOUT,
    'mediaPlayer.getStatus': { state: 'on', assumedFields: [] },
    'remote.sendCommand': { status: 'sent', sends: 1 },
    ...extra,
  }
}

function sends(): readonly unknown[] {
  return hubCalls().filter((c) => c.path === 'remote.sendCommand').map((c) => c.input)
}

const SOURCES = [
  { kind: 'digits', id: 'rai-1', name: 'Rai 1', number: '1' },
  { kind: 'digits', id: 'rai-2', name: 'Rai 2', number: '2' },
  { kind: 'digits', id: 'la7', name: 'La7', number: '7' },
  { kind: 'sequence', id: 'hdmi-1', name: 'HDMI 1', steps: ['source', 'down', 'ok'] },
  { kind: 'sequence', id: 'console', name: 'Console', steps: ['source', 'down', 'down', 'ok'] },
]

function sourceHub(extra: Record<string, unknown> = {}): Record<string, unknown> {
  return hub({
    'mediaPlayerCommands.describe': describeOf(BOUND.map((role) => roleOf(role)), SOURCES),
    'mediaPlayer.getStatus': { state: 'on', assumedFields: [], source: 'Rai 2' },
    'remote.sendMediaCommand': { status: 'sent', sends: 3 },
    ...extra,
  })
}

function mediaSends(): readonly unknown[] {
  return hubCalls().filter((c) => c.path === 'remote.sendMediaCommand').map((c) => c.input)
}

afterEach(() => cleanup())

const COLOUR_LAYOUT = {
  columns: 4,
  rows: 1,
  buttons: [
    { id: 'ca', ...r(0, 0), role: 'custom:color_a', label: 'A', shape: 'rounded' },
    { id: 'cb', ...r(0, 1), role: 'custom:color_b', label: 'B', shape: 'rounded' },
    { id: 'cy', ...r(0, 2), role: 'custom:k_yellow', shape: 'rounded' },
    { id: 'cd', ...r(0, 3), role: 'custom:k_blue', label: 'Blue', shape: 'rounded' },
  ],
  groups: [],
}

const COLOUR_COMMANDS = [
  roleOf('custom:color_a', 'override', 'A'),
  roleOf('custom:color_b', 'override', 'B'),
  roleOf('custom:k_yellow', 'override', 'Yellow'),
  roleOf('custom:k_blue', 'override', 'Blue'),
]

function colourHub(): Record<string, unknown> {
  return hub({
    'mediaPlayerCommands.describe': describeOf(COLOUR_COMMANDS),
    'remote.getLayout': COLOUR_LAYOUT,
  })
}

describe('RemoteScreen source key', () => {
  it('with no declared sources the key is not drawn at all', async () => {
    mountScreen(screenFor('TV'), { hub: hub() })
    await screen.findByTestId('remote-key-pw')
    expect(screen.queryByTestId('remote-key-src')).toBeNull()
  })

  it('shows the current source; a pick sends selectSource by name and closes the sheet', async () => {
    mountScreen(screenFor('TV'), { hub: sourceHub() })
    const key = await screen.findByTestId('remote-key-src')
    await waitFor(() => expect(key.textContent).toContain('Rai 2'))
    fireEvent.click(key)
    expect(await screen.findByTestId('remote-source-option-rai-2')).toBeTruthy()
    fireEvent.click(screen.getByTestId('remote-source-option-hdmi-1'))
    await waitFor(() => expect(mediaSends()).toEqual([{ deviceId: 5, command: 'selectSource', source: 'HDMI 1', repeat: 1 }]))
    await waitFor(() => expect(screen.queryByTestId('remote-source-option-hdmi-1')).toBeNull())
    expect(sends()).toEqual([])
  })

  it('says "Sources" when the current one is unknown', async () => {
    mountScreen(screenFor('TV'), { hub: sourceHub({ 'mediaPlayer.getStatus': { state: 'on', assumedFields: [] } }) })
    expect((await screen.findByTestId('remote-key-src')).textContent).toContain('Sources')
  })

  it('a typed refusal is shown in words', async () => {
    mountScreen(screenFor('TV'), {
      hub: sourceHub({ 'remote.sendMediaCommand': { status: 'refused', reason: 'unbound-step', step: { index: 2, role: 'down' } } }),
    })
    fireEvent.click(await screen.findByTestId('remote-key-src'))
    fireEvent.click(await screen.findByTestId('remote-source-option-console'))
    expect((await screen.findByTestId('remote-failure')).textContent).toContain('A key of this source has no command yet.')
  })
})

describe('RemoteScreen without the device.remote feature', () => {
  afterEach(() => {
    features.remote = true
  })

  it('a revoked user is told it is not for the account, never that there is no remote', async () => {
    features.remote = false
    mountScreen(screenFor('TV'), {
      hub: hub({ 'mediaPlayerCommands.describe': describeOf([]) }),
    })
    await screen.findByTestId('remote-no-access')
    expect(screen.queryByTestId('remote-none')).toBeNull()
  })
})

describe('RemoteScreen', () => {
  it('colour keys wear their standard colour as a bar, whichever way they are named', async () => {
    mountScreen(screenFor('TV'), { hub: colourHub() })
    expect(await screen.findByTestId('remote-key-ca-colour-red')).toBeTruthy()
    expect(screen.getByTestId('remote-key-cb-colour-green')).toBeTruthy()
    expect(screen.getByTestId('remote-key-cy-colour-yellow')).toBeTruthy()
    expect(screen.getByTestId('remote-key-cd-colour-blue')).toBeTruthy()
    expect(screen.getByText('A')).toBeTruthy()
    // an ordinary custom key and a toned one get no bar
    cleanup()
    mountScreen(screenFor('TV'), { hub: hub() })
    await screen.findByTestId('remote-key-nf')
    expect(document.querySelector('[data-testid*="-colour-"]')).toBeNull()
  })

  it('draws the saved layout, with no group title anywhere', async () => {
    mountScreen(screenFor("Living room TV"), { hub: hub() })
    await screen.findByTestId('remote-key-pw')
    expect(screen.getAllByRole('button').length).toBeGreaterThan(15)
    for (const title of ['Navigation', 'Pad', 'Volume', 'Colours', 'Numbers']) {
      expect(screen.queryByText(title)).toBeNull()
    }
    expect(screen.getByTestId('remote-group-dpad')).toBeTruthy()
    expect(screen.queryByTestId('remote-group-div1')).toBeNull()
  })

  it('a press sends remote.sendCommand with the key\'s role', async () => {
    mountScreen(screenFor("TV"), { hub: hub() })
    fireEvent.click(await screen.findByTestId('remote-key-vu'))
    await waitFor(() => expect(sends()).toEqual([{ deviceId: 5, role: 'volume_up', repeat: 1 }]))
    expect(screen.queryByTestId('remote-failure')).toBeNull()
  })

  it('a typed refusal is shown, not swallowed', async () => {
    mountScreen(screenFor("TV"), {
      hub: hub({ 'remote.sendCommand': { status: 'refused', reason: 'action-failed', detail: 'the board is off' } }),
    })
    fireEvent.click(await screen.findByTestId('remote-key-ok'))
    const failure = await screen.findByTestId('remote-failure')
    expect(failure.textContent).toContain('The command could not be sent.')
    expect(failure.textContent).toContain('the board is off')
  })

  it('a failed send shows what the hub said', async () => {
    mountScreen(screenFor("TV"), {
      hub: hub({ 'remote.sendCommand': () => { throw new Error('FORBIDDEN: not allowed') } }),
    })
    fireEvent.click(await screen.findByTestId('remote-key-pw'))
    expect((await screen.findByTestId('remote-failure')).textContent).toContain('FORBIDDEN: not allowed')
  })

  it('a press whose answer was lost says so, without telling the person to try again', async () => {
    mountScreen(screenFor("TV"), {
      hub: hub({ 'remote.sendCommand': () => { throw new CommandOutcomeUnknownError() } }),
    })
    fireEvent.click(await screen.findByTestId('remote-key-pw'))
    expect((await screen.findByTestId('remote-failure')).textContent).toBe(
      'Connection lost: it is not known whether the command was carried out. Check before trying again.',
    )
  })

  it('an unwired key does nothing', async () => {
    mountScreen(screenFor("TV"), { hub: hub() })
    fireEvent.click(await screen.findByTestId('remote-key-mu'))
    await act(async () => { await Promise.resolve() })
    expect(sends()).toEqual([])
  })

  it('an absent role, or a resolution this app does not know, is not an active key', async () => {
    mountScreen(screenFor('TV'), {
      hub: hub({
        'mediaPlayerCommands.describe': describeOf([
          roleOf('power'),
          roleOf('volume_up', 'absent'),
          roleOf('ok', 'from-the-future'),
        ]),
      }),
    })
    await screen.findByTestId('remote-key-pw')
    expect(screen.getByTestId('remote-key-pw').getAttribute('aria-disabled')).not.toBe('true')
    expect(screen.getByTestId('remote-key-vu').getAttribute('aria-disabled')).toBe('true')
    expect(screen.getByTestId('remote-key-ok').getAttribute('aria-disabled')).toBe('true')
    fireEvent.click(screen.getByTestId('remote-key-vu'))
    await act(async () => { await Promise.resolve() })
    expect(sends()).toEqual([])
  })

  it('reads the commands from describe and the layout without any linked template; listCommands is never asked', async () => {
    mountScreen(screenFor('TV'), { hub: hub() })
    await screen.findByTestId('remote-key-pw')
    const paths = hubCalls().map((c) => c.path)
    expect(paths).toContain('mediaPlayerCommands.describe')
    expect(paths).toContain('remote.getLayout')
    expect(paths).not.toContain('remote.listCommands')
  })

  it('an unknown power says unknown; a known one says on', async () => {
    mountScreen(screenFor("TV"), {
      hub: (() => { const h = hub(); delete h['mediaPlayer.getStatus']; return h })(),
    })
    await screen.findByTestId('remote-key-pw')
    await waitFor(() => expect(screen.getByText('State unknown')).toBeTruthy())
  })

  it('keeps clear of the home indicator, and never names a guessed state', async () => {
    mountScreen(screenFor('TV'), { hub: hub() })
    await screen.findByTestId('remote-key-pw')
    // The test safe area is 47 pt on top and 34 pt below.
    const body = screen.getByTestId('remote-body').firstElementChild as HTMLElement
    expect(parseFloat(getComputedStyle(body).paddingBottom)).toBeGreaterThanOrEqual(34)
    // The top inset is the shell bar's (planning#956): the screen draws only its toolbar.
    expect(screen.getByTestId('screen-toolbar')).toBeTruthy()
    await waitFor(() => expect(screen.getByText('On')).toBeTruthy())
    expect(screen.queryByText(/assumed/i)).toBeNull()
  })

  it('a device with no remote says so, and a failed list is an error, not "none"', async () => {
    mountScreen(screenFor("TV"), {
      hub: hub({ 'mediaPlayerCommands.describe': describeOf([]) }),
    })
    await screen.findByTestId('remote-none')
    cleanup()
    const failing = hub({ 'mediaPlayerCommands.describe': () => { throw new Error('node not answering') } })
    mountScreen(screenFor("TV"), { hub: failing })
    expect((await screen.findByTestId('remote-error')).textContent).toContain('node not answering')
  })
})

/**
 * The rendered page as one standalone HTML string, styles included, laid out
 * as the web build lays it out: `#root` is a full-height flex column that the
 * screen's `flex: 1` root fills, and the text uses the platform font stack
 * (react-native-web resolves `System` to it; a bare dump would fall back to the
 * browser's serif).
 */
function snapshotHtml(): string {
  const rules: string[] = []
  for (const sheet of Array.from(document.styleSheets)) {
    for (const rule of Array.from(sheet.cssRules)) rules.push(rule.cssText)
  }
  const page = [
    'html,body{height:100%;margin:0}',
    '#root{display:flex;flex-direction:column;height:100%}',
    '#root>div{flex:1;display:flex;flex-direction:column;min-height:0}',
    '#root,#root *{font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif}',
  ]
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>${rules.join('\n')}\n${page.join('\n')}</style></head><body><div id="root">${document.body.innerHTML}</div></body></html>`
}

const SHOTS = process.env.REMOTE_SHOTS_DIR
describe.skipIf(SHOTS === undefined)('remote shots', () => {
  for (const mode of ['light', 'dark'] as const) {
    for (const [size, width] of [['phone', 390], ['tablet', 820], ['desktop', 1440]] as const) {
      it(`dumps the ${size} ${mode} page`, async () => {
        // jsdom reports no window width; a device has one.
        Object.defineProperty(document.documentElement, 'clientWidth', { configurable: true, value: width })
        Object.defineProperty(document.documentElement, 'clientHeight', { configurable: true, value: 844 })
        window.dispatchEvent(new Event('resize'))
        await AsyncStorage.setItem(THEME_STORAGE_KEY, mode)
        const colourRow = COLOUR_LAYOUT.buttons.map((b) => ({ ...b, ...r(9, b.col) }))
        mountScreen(screenFor('Living room TV'), {
          hub: hub({
            'mediaPlayerCommands.describe': describeOf([...BOUND.map((role) => roleOf(role)), ...COLOUR_COMMANDS], SOURCES),
            'mediaPlayer.getStatus': { state: 'on', assumedFields: [], source: 'Rai 2' },
            'remote.getLayout': { ...LAYOUT, rows: 10, buttons: [...LAYOUT.buttons, ...colourRow] },
          }),
        })
        await screen.findByTestId('remote-key-pw')
        await screen.findByTestId('remote-key-ca-colour-red')
        await waitFor(() => expect(screen.getByText('On')).toBeTruthy())
        fs.mkdirSync(SHOTS!, { recursive: true })
        fs.writeFileSync(path.join(SHOTS!, `remote-${size}-${mode}.html`), snapshotHtml())
        fireEvent.click(screen.getByTestId('remote-key-src'))
        await screen.findByTestId('remote-source-option-hdmi-1')
        fs.writeFileSync(path.join(SHOTS!, `remote-picker-${size}-${mode}.html`), snapshotHtml())
      })
    }
  }
})
