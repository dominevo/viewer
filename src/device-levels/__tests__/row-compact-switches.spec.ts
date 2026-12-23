/**
 * @vitest-environment jsdom
 *
 * Grouped setting switches and the compact (phone) row (planning#1524, planning#1407): a fan's two oscillation
 * switches are the device page's there, whatever priority the hub gives them, and take no slot; the two-level row
 * keeps them together. And an action the hub offers disabled is not pressable and is dimmed once, alone or in a group.
 */
import type { DeviceTile, WidgetControl, WidgetNode } from '@dominevo/types/client'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import React from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import '../../app/i18n.js'
import { ThemeProvider } from '../../theme/theme-provider.js'
import { FIXTURE_DESIGNS, FIXTURE_TILES, KITCHEN_ID, type DesignFixture } from '../fixtures/row-fixtures.js'
import { joinedDim, RowActions } from '../RowActions.js'
import type { ActionView } from '../row-types.js'
import { itemOf, mount, nodeOf, PHONE_LIST, WIDE_LIST } from './row-test-kit.js'

vi.stubGlobal('__DEV__', true)
vi.mock('../level-retry.js', () => ({ LEVEL_RETRY: { retry: 1, retryDelay: () => 1 } }))
vi.mock('expo-modules-core', () => ({ requireOptionalNativeModule: () => null }))

afterEach(cleanup)

const REF = { kind: 'device', deviceId: KITCHEN_ID } as const
const SWITCH_IDS = ['fan.oscillation.horizontal', 'fan.oscillation.vertical'] as const

const switches: unknown = {
  kind: 'buttons',
  buttons: SWITCH_IDS.map((id) => ({
    id,
    icon: id.endsWith('horizontal') ? 'move-horizontal' : 'move-vertical',
    command: { ref: REF, action: `control:${id}`, operand: { kind: 'text', value: 'toggle' } },
    selectedBind: `tile.oscillation.${id.slice('fan.oscillation.'.length)}.on`,
  })),
}

/** The hub's wire data for a control the installed union does not list: it comes off the wire as JSON, untyped. */
function asControl(wire: unknown): WidgetControl {
  return JSON.parse(JSON.stringify(wire))
}

/** The kitchen fixture (power and its own stepper, droppable at 10) with the two switches added at `priority`. */
function fanWithSwitches(priority: number | undefined): DesignFixture {
  const base = FIXTURE_DESIGNS[KITCHEN_ID]!
  const row = base.design.sizes.row
  if (row === undefined || row.kind !== 'row') throw new Error('the kitchen fixture has no Row tree')
  const node: WidgetNode = { kind: 'controls', bind: 'controls.osc.switches', size: 's', slot: 'action', ...(priority === undefined ? {} : { priority }) }
  const design = { ...base.design, sizes: { ...base.design.sizes, row: { ...row, children: [...row.children, node] } } }
  return { design, commands: base.commands, controls: { ...base.controls, 'osc.switches': asControl(switches) } }
}

const TILE: DeviceTile = Object.assign({}, FIXTURE_TILES[KITCHEN_ID]!, {
  oscillation: { horizontal: { on: true }, vertical: { on: false } },
})

const options = (priority: number | undefined) => ({
  designs: { ...FIXTURE_DESIGNS, [KITCHEN_ID]: fanWithSwitches(priority) },
  tiles: { ...FIXTURE_TILES, [KITCHEN_ID]: TILE },
})

/** The right side, left to right: `stepper` or an action id. */
function rightOf(id: number): readonly string[] {
  return Array.from(nodeOf(`device-row-actions-${id}`).querySelectorAll('[data-testid]'))
    .map((n) => n.getAttribute('data-testid') ?? '')
    .filter((testId) => testId === `device-row-stepper-${id}` || testId.startsWith(`device-row-action-${id}-`))
    .filter((testId) => !testId.startsWith(`device-row-action-box-${id}-`) && !testId.startsWith(`device-row-action-group-${id}`))
    .map((testId) => (testId === `device-row-stepper-${id}` ? 'stepper' : testId.slice(`device-row-action-${id}-`.length)))
}

describe('a fan with oscillation switches on the phone row', () => {
  // `undefined` and 0: the hub never drops them. 5: droppable, but ranked above the stepper (10), so by priority
  // alone they would take two slots and push the stepper out.
  it.each([undefined, 0, 5])('draws neither switch at priority %s, and keeps the stepper and power', async (priority) => {
    mount([itemOf(KITCHEN_ID, vi.fn())], options(priority), PHONE_LIST)
    await screen.findByTestId(`device-row-${KITCHEN_ID}`)
    expect(rightOf(KITCHEN_ID)).toEqual(['stepper', 'turnOff'])
    for (const id of SWITCH_IDS) expect(screen.queryByTestId(`device-row-action-${KITCHEN_ID}-${id}`)).toBeNull()
    // One plain action left: it is drawn alone, not as a joined group that lost its other members.
    expect(screen.queryByTestId(`device-row-action-group-${KITCHEN_ID}`)).toBeNull()
  })
})

describe('the same fan on the two-level row', () => {
  it('still draws both switches, together in their group, the one that is on selected', async () => {
    mount([itemOf(KITCHEN_ID, vi.fn())], options(0), WIDE_LIST)
    await screen.findByTestId(`device-row-${KITCHEN_ID}`)
    const group = nodeOf(`device-row-group-${KITCHEN_ID}-osc.switches`)
    expect(Array.from(group.children).map((n) => n.getAttribute('data-testid'))).toEqual(SWITCH_IDS.map((id) => `device-row-action-${KITCHEN_ID}-${id}`))
    const paint = (id: string): string => getComputedStyle(nodeOf(`device-row-action-${KITCHEN_ID}-${id}`)).backgroundColor
    expect(paint(SWITCH_IDS[1])).toBe(paint('turnOff'))
    expect(paint(SWITCH_IDS[0])).not.toBe(paint('turnOff'))
    expect(rightOf(KITCHEN_ID)).toEqual(['turnOff', ...SWITCH_IDS, 'stepper'])
  })
})

describe('an action the hub offers disabled, on the compact row', () => {
  const DEVICE = 7
  const plain = (id: string, disabled: boolean): ActionView => ({
    id,
    iconKey: 'power',
    label: id,
    effect: { kind: 'run', action: id },
    confirm: null,
    priority: 0,
    selected: false,
    disabled,
    group: null,
  })
  const opacityOf = (testId: string): number => Number(getComputedStyle(nodeOf(testId)).opacity)
  const draw = (actions: readonly ActionView[], state: { readonly disabled: boolean; readonly pending: boolean }): ReturnType<typeof vi.fn> => {
    const onPress = vi.fn()
    render(
      React.createElement(
        ThemeProvider,
        null,
        React.createElement(RowActions, { deviceId: DEVICE, name: 'Fan', actions, stepper: null, labels: false, compact: true, ...state, onPress, onStep: vi.fn() }),
      ),
    )
    return onPress
  }

  it('alone: is not pressable and its box is dimmed once, also while the row is waiting on a send', () => {
    for (const pending of [false, true]) {
      const onPress = draw([plain('idle', true)], { disabled: false, pending })
      const button = nodeOf(`device-row-action-${DEVICE}-idle`)
      expect(button.getAttribute('aria-disabled')).toBe('true')
      fireEvent.click(button)
      expect(onPress).not.toHaveBeenCalled()
      expect(opacityOf(`device-row-action-box-${DEVICE}-idle`)).toBe(0.4)
      expect(opacityOf(`device-row-action-${DEVICE}-idle`)).toBe(1)
      cleanup()
    }
  })

  it('in a group: the group and the button together are the disabled look, never darker', () => {
    const total = (): number => opacityOf(`device-row-action-group-${DEVICE}`) * opacityOf(`device-row-action-${DEVICE}-idle`)
    for (const state of [
      { disabled: false, pending: false },
      { disabled: false, pending: true },
      { disabled: true, pending: false },
    ]) {
      const onPress = draw([plain('idle', true), plain('go', false)], state)
      fireEvent.click(nodeOf(`device-row-action-${DEVICE}-idle`))
      expect(onPress).not.toHaveBeenCalled()
      expect(total()).toBeCloseTo(0.4, 5)
      // The enabled neighbour carries the group's opacity and nothing of its own.
      expect(opacityOf(`device-row-action-${DEVICE}-go`)).toBe(1)
      cleanup()
    }
  })

  it('joinedDim adds nothing to a group that is already at the disabled look', () => {
    expect(joinedDim(0.4)).toBe(1)
    expect(joinedDim(1)).toBe(0.4)
    expect(joinedDim(0.6) * 0.6).toBeCloseTo(0.4, 10)
  })
})
