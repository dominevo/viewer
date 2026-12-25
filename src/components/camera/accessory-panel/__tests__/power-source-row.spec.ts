/**
 * @vitest-environment jsdom
 *
 * The camera's power row: a Row like the devices' (tile, "Power", the state under it) with two neutral icon buttons,
 * Restart and Power. Cutting the power asks first; giving it back does not.
 */
import { CommandOutcomeUnknownError, HubNotConnectedError } from '@dominevo/sdk'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import React from 'react'

import { hubCalls } from '../../../../testing/hub-stub.js'
import { mountScreen } from '../../../../testing/mount.js'
import { PowerSourceRow } from '../PowerSourceRow.js'

vi.mock('../../../../connection/ConnectionProvider.js', async () =>
  (await import('../../../../testing/connection-stub.js')).connectionStubModule(),
)

afterEach(() => cleanup())

const ACCEPTED = { accepted: true }

const status = (switchOn: boolean | null, extra: Record<string, unknown> = {}): Record<string, unknown> => ({
  linked: true,
  switchName: 'Room 2 plug',
  switchOn,
  switchOnline: true,
  restartInProgress: false,
  ...extra,
})

function mount(raw: unknown, extra: Record<string, unknown> = {}): void {
  mountScreen(React.createElement(PowerSourceRow, { deviceId: 101 }), {
    hub: {
      'powerSource.getStatus': raw,
      'powerSource.powerOn': ACCEPTED,
      'powerSource.powerOff': ACCEPTED,
      'powerSource.forceRestart': ACCEPTED,
      ...extra,
    },
  })
}

const stateText = async (): Promise<string> => (await screen.findByTestId('power-source-state')).textContent ?? ''
const toggle = (): HTMLElement => screen.getByTestId('power-source-toggle')
const restart = (): HTMLElement => screen.getByTestId('power-source-restart')
const inert = (el: HTMLElement): boolean => el.getAttribute('aria-disabled') === 'true'
const tileColour = (): string => getComputedStyle(screen.getByTestId('power-source-tile')).backgroundColor
const called = (method: string): boolean => hubCalls().some((call) => call.path === `powerSource.${method}`)

/** The tile's colour for a state, read from a row of its own. */
async function tileOf(raw: Record<string, unknown>): Promise<string> {
  mount(raw)
  await stateText()
  const colour = tileColour()
  cleanup()
  return colour
}

describe('what the row says', () => {
  it('on: the state under "Power", the way off on the button, never the switch name', async () => {
    mount(status(true))
    expect(await stateText()).toBe('On')
    expect(screen.getByText('Power')).toBeTruthy()
    expect(toggle().getAttribute('aria-label')).toBe('Power off')
    expect(restart().getAttribute('aria-label')).toBe('Restart')
    expect(screen.queryByText(/Room 2 plug/)).toBeNull()
  })

  it('off: the way on', async () => {
    mount(status(false))
    expect(await stateText()).toBe('Off')
    expect(toggle().getAttribute('aria-label')).toBe('Power on')
  })

  it('only a source that is on lights the tile', async () => {
    const on = await tileOf(status(true))
    const off = await tileOf(status(false))
    expect(on).not.toBe(off)
    expect(await tileOf(status(null))).toBe(off)
    expect(await tileOf(status(true, { restartInProgress: true }))).toBe(off)
  })

  it('a switch that has not reported claims no direction, and is not drawn as off', async () => {
    mount(status(null))
    expect(await stateText()).toBe('Unknown')
    expect(inert(toggle())).toBe(true)
    expect(['Power on', 'Power off']).not.toContain(toggle().getAttribute('aria-label'))
    expect(inert(restart())).toBe(false)
  })

  it('restarting: both buttons are inert', async () => {
    mount(status(true, { restartInProgress: true }))
    expect(await stateText()).toBe('Restarting')
    expect(inert(toggle())).toBe(true)
    expect(inert(restart())).toBe(true)
  })

  it('a failed read says so, with both buttons inert', async () => {
    mount(() => {
      throw new Error('unreachable')
    })
    expect(await stateText()).toBe('Unknown')
    expect(screen.getByText('The power source could not be read.')).toBeTruthy()
    expect(inert(toggle())).toBe(true)
    expect(inert(restart())).toBe(true)
  })

  it('a read that fails later does not keep the tile lit from the earlier answer', async () => {
    const off = await tileOf(status(false))
    let reachable = true
    mount(
      () => {
        if (!reachable) throw new Error('unreachable')
        return status(true)
      },
      {
        'powerSource.forceRestart': () => {
          reachable = false
          return ACCEPTED
        },
      },
    )
    expect(await stateText()).toBe('On')
    fireEvent.click(restart())
    fireEvent.click(await screen.findByText('Restart'))
    await waitFor(() => expect(screen.getByTestId('power-source-state').textContent).toBe('Unknown'))
    expect(tileColour()).toBe(off)
    expect(inert(toggle())).toBe(true)
  })

  it('a camera with no source linked has no row', async () => {
    mount({ ...status(null), linked: false })
    await waitFor(() => expect(called('getStatus')).toBe(true))
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(screen.queryByTestId('power-source-row')).toBeNull()
  })
})

describe('a switch that answered whether it can be set', () => {
  it('reports-only (false) has no toggle and keeps Restart', async () => {
    mount(status(true, { switchSettable: false }))
    expect(await stateText()).toBe('On')
    expect(screen.queryByTestId('power-source-toggle')).toBeNull()
    expect(inert(restart())).toBe(false)
  })

  it.each([
    ['settable', { switchSettable: true }],
    ['not known', { switchSettable: null }],
    ['an older hub that sends no field', {}],
  ])('%s keeps the toggle', async (_name, extra) => {
    mount(status(false, extra))
    await stateText()
    expect(inert(toggle())).toBe(false)
  })
})

describe('commands', () => {
  it('Power off asks first, and sends nothing when it is refused', async () => {
    mount(status(true))
    await stateText()
    fireEvent.click(toggle())
    expect(await screen.findByText('Power off this device?')).toBeTruthy()
    expect(called('powerOff')).toBe(false)
    fireEvent.click(screen.getByText('Cancel'))
    await waitFor(() => expect(screen.queryByText('Power off this device?')).toBeNull())
    expect(called('powerOff')).toBe(false)
  })

  it('Power off is sent once confirmed', async () => {
    mount(status(true))
    await stateText()
    fireEvent.click(toggle())
    fireEvent.click(await screen.findByText('Power off'))
    await waitFor(() => expect(called('powerOff')).toBe(true))
    expect(await screen.findByText('Done.')).toBeTruthy()
  })

  it('Power on is sent at once, with no question', async () => {
    mount(status(false))
    await stateText()
    fireEvent.click(toggle())
    await waitFor(() => expect(called('powerOn')).toBe(true))
    expect(screen.queryByText('Power off this device?')).toBeNull()
  })

  it('Restart asks first', async () => {
    mount(status(true))
    await stateText()
    fireEvent.click(restart())
    expect(await screen.findByText('Restart this device?')).toBeTruthy()
    expect(called('forceRestart')).toBe(false)
    fireEvent.click(screen.getByText('Restart'))
    await waitFor(() => expect(called('forceRestart')).toBe(true))
  })

  it('shows the progress on the pressed button only, and holds the other', async () => {
    mount(status(false), { 'powerSource.powerOn': () => new Promise(() => undefined) })
    await stateText()
    fireEvent.click(toggle())
    await waitFor(() => expect(toggle().getAttribute('aria-busy')).toBe('true'))
    expect(restart().getAttribute('aria-busy')).not.toBe('true')
    expect(inert(restart())).toBe(true)
  })

  it.each([
    ['whose outcome is not known', new CommandOutcomeUnknownError(), 'Connection lost: it is not known whether the command was carried out. Check before trying again.'],
    ['that was never sent', new HubNotConnectedError(), 'Not connected: the command was not sent.'],
    ['that failed otherwise', new Error('boom'), 'Could not reach the hub. Try again.'],
  ])('a restart %s says that', async (_what, error, words) => {
    mount(status(true), {
      'powerSource.forceRestart': () => {
        throw error
      },
    })
    await stateText()
    fireEvent.click(restart())
    fireEvent.click(await screen.findByText('Restart'))
    expect(await screen.findByText(words)).toBeTruthy()
  })

  it('a refusal is read under the row', async () => {
    mount(status(false), {
      'powerSource.powerOn': { accepted: false, reason: 'not-settable', message: 'The switch only reports its state.' },
    })
    await stateText()
    fireEvent.click(toggle())
    expect(
      await screen.findByText('This power switch only reports its state; it cannot be switched from here.'),
    ).toBeTruthy()
  })
})
