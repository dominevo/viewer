/**
 * @vitest-environment jsdom
 *
 * A fan's oscillation on the Row (planning#1407): a box gated by `showIf`, a stepper that reads its value (`valueBind`) and
 * is enabled by the tile (`enabledBind`), switches selected by the tile (`selectedBind`) and kept together, and a design
 * that uses none of it drawn exactly as before. The fields are not in the installed types yet, so the specs build them as
 * the hub's own wire data (`Object.assign` on a typed tile, a literal design) and the Row reads them at the boundary.
 */
import type { DeviceTile, WidgetControl, WidgetNode } from '@dominevo/types/client'
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import '../../app/i18n.js'
import { log } from '../../lib/logger.js'
import { FIXTURE_DESIGNS, FIXTURE_TILES, KITCHEN_ID, type DesignFixture } from '../fixtures/row-fixtures.js'
import { resolveRow } from '../row-resolve.js'
import { parseRowDesign } from '../row-spec.js'
import type { RowView } from '../row-types.js'
import { itemOf, mount, nodeOf } from './row-test-kit.js'

vi.stubGlobal('__DEV__', true)
vi.mock('../level-retry.js', () => ({ LEVEL_RETRY: { retry: 1, retryDelay: () => 1 } }))
vi.mock('expo-modules-core', () => ({ requireOptionalNativeModule: () => null }))

afterEach(cleanup)

const REF = { kind: 'device', deviceId: KITCHEN_ID } as const
const AXIS = {
  on: true,
  sweeping: true,
  fixed: false,
  span: '90',
  from: '-45°',
  to: null,
  angle: null,
  can: { fromMinus: true, fromPlus: false },
}

/** The tile with the hub's `oscillation` mirror, which the installed `DeviceTile` type does not know yet. */
function fanTile(oscillation: object | undefined): DeviceTile {
  return Object.assign({}, FIXTURE_TILES[KITCHEN_ID]!, oscillation === undefined ? {} : { oscillation })
}

const fromStepper: unknown = {
  kind: 'stepper',
  minus: {
    id: 'from.minus',
    icon: 'minus',
    command: { ref: REF, action: 'control:fan.oscillation.horizontal.from', operand: { kind: 'step', value: -1 } },
    enabledBind: 'tile.oscillation.horizontal.can.fromMinus',
  },
  value: '99',
  valueBind: 'tile.oscillation.horizontal.from',
  plus: {
    id: 'from.plus',
    icon: 'plus',
    command: { ref: REF, action: 'control:fan.oscillation.horizontal.from', operand: { kind: 'step', value: 1 } },
    enabledBind: 'tile.oscillation.horizontal.can.fromPlus',
  },
}

const switches: unknown = {
  kind: 'buttons',
  buttons: ['horizontal', 'vertical'].map((axis) => ({
    id: `fan.oscillation.${axis}`,
    icon: axis === 'horizontal' ? 'move-horizontal' : 'move-vertical',
    command: { ref: REF, action: `control:fan.oscillation.${axis}`, operand: { kind: 'text', value: 'toggle' } },
    selectedBind: `tile.oscillation.${axis}.on`,
  })),
}

const noCommand: unknown = { kind: 'buttons', buttons: [{ id: 'idle', icon: 'move-vertical', selectedBind: 'tile.oscillation.on' }] }

const gated = (showIf: string, bind: string): WidgetNode => ({
  kind: 'column',
  showIf,
  children: [{ kind: 'controls', bind, size: 's', slot: 'action' }],
})

/** The state strip's own text node gated by a flag: the part is read only while the flag is true. */
function gateState(node: WidgetNode, showIf: string): WidgetNode {
  if (node.kind === 'row' && node.slot === 'state') {
    return { ...node, children: node.children.map((c) => ({ ...c, showIf })) }
  }
  if (node.kind === 'column') return { ...node, children: node.children.map((c) => gateState(c, showIf)) }
  return node
}

/** The kitchen fixture's design with the oscillation boxes added to its Row tree and their controls beside it. */
function fanFixture(switchesControl: unknown = switches, stateGate?: string): DesignFixture {
  const base = FIXTURE_DESIGNS[KITCHEN_ID]!
  const row = base.design.sizes.row
  if (row === undefined || row.kind !== 'row') throw new Error('the kitchen fixture has no Row tree')
  const extra: readonly WidgetNode[] = [
    gated('tile.oscillation.horizontal.sweeping', 'controls.osc.from'),
    gated('tile.oscillation.horizontal.fixed', 'controls.osc.angle'),
    { kind: 'controls', bind: 'controls.osc.switches', size: 's', slot: 'action' },
  ]
  const kept = row.children
    .filter((child) => child.kind !== 'controls')
    .map((child) => (stateGate === undefined ? child : gateState(child, stateGate)))
  const design = { ...base.design, sizes: { ...base.design.sizes, row: { ...row, children: [...kept, ...extra] } } }
  const controls: Record<string, unknown> = {
    ...base.controls,
    'osc.from': fromStepper,
    'osc.angle': fromStepper,
    'osc.switches': switchesControl,
  }
  return { design, commands: base.commands, controls: Object.fromEntries(Object.entries(controls).map(([k, v]) => [k, asControl(v)])) }
}

/** The hub's wire data for a control the installed union does not list: it comes off the wire as JSON, untyped. */
function asControl(wire: unknown): WidgetControl {
  return JSON.parse(JSON.stringify(wire))
}

function viewOf(fixture: DesignFixture, tile: DeviceTile): RowView {
  const spec = parseRowDesign(fixture.design)
  if (spec === null) throw new Error('no Row in fixture')
  return resolveRow(spec, { ...fixture, tile, values: new Map() })
}

describe('showIf on the Row tree', () => {
  it('hides a box whose flag is missing, false or not on the tile, and draws it while it is true', () => {
    const fixture = fanFixture()
    const stepperOf = (tile: DeviceTile): string | undefined => viewOf(fixture, tile).stepper?.text
    expect(stepperOf(fanTile(undefined))).toBeUndefined()
    expect(stepperOf(fanTile({ horizontal: { ...AXIS, sweeping: false } }))).toBeUndefined()
    expect(stepperOf(fanTile({ horizontal: { ...AXIS, sweeping: null } }))).toBeUndefined()
    expect(stepperOf(fanTile({ horizontal: AXIS }))).toBe('-45°')
  })

  it('hides what is inside a hidden box with it, and a gate nobody sets leaves the tree as it was', () => {
    const old = FIXTURE_DESIGNS[KITCHEN_ID]!
    const spec = parseRowDesign(old.design)
    expect(spec?.actions.every((a) => a.gates.length === 0)).toBe(true)
    expect(spec?.state.every((s) => s.gates.length === 0)).toBe(true)
    const view = viewOf(old, FIXTURE_TILES[KITCHEN_ID]!)
    expect(view.actions.map((a) => ({ id: a.id, selected: a.selected, disabled: a.disabled, group: a.group }))).toEqual([
      { id: 'turnOff', selected: false, disabled: false, group: null },
    ])
  })
})

describe('showIf on the state strip', () => {
  it('reads a state part only while its flag is true', () => {
    const fixture = fanFixture(switches, 'tile.oscillation.on')
    expect(viewOf(fixture, fanTile({ on: true })).state.length).toBeGreaterThan(0)
    expect(viewOf(fixture, fanTile({ on: false })).state).toEqual([])
    expect(viewOf(fixture, fanTile(undefined)).state).toEqual([])
  })
})

describe('a stepper the tile describes', () => {
  it('reads its value from valueBind and draws a dash while the tile has none', () => {
    const fixture = fanFixture()
    expect(viewOf(fixture, fanTile({ horizontal: AXIS })).stepper?.text).toBe('-45°')
    expect(viewOf(fixture, fanTile({ horizontal: { ...AXIS, from: null } })).stepper?.text).toBe('—')
    expect(viewOf(fixture, fanTile({ horizontal: { ...AXIS, from: '' } })).stepper?.text).toBe('—')
  })

  it('has no step to take when enabledBind is not true, and never computes one', () => {
    const stepper = viewOf(fanFixture(), fanTile({ horizontal: AXIS })).stepper
    expect(stepper).toMatchObject({ controlId: 'fan.oscillation.horizontal.from', minusTo: -1, plusTo: null })
  })
})

describe('the oscillation switches', () => {
  it('are selected by the tile, share one group, and a button with no command is disabled', () => {
    const view = viewOf(fanFixture(), fanTile({ horizontal: AXIS, vertical: { ...AXIS, on: false } }))
    const found = view.actions.filter((a) => a.group === 'osc.switches')
    expect(found.map((a) => [a.id, a.selected, a.disabled])).toEqual([
      ['fan.oscillation.horizontal', true, false],
      ['fan.oscillation.vertical', false, false],
    ])
    expect(found[1]?.effect).toEqual({ kind: 'control', controlId: 'fan.oscillation.vertical', value: 'toggle' })
    const fixture = fanFixture()
    const idle = { ...fixture, controls: { ...fixture.controls, 'osc.switches': asControl(noCommand) } }
    expect(viewOf(idle, fanTile({ horizontal: AXIS })).actions.find((a) => a.id === 'idle')?.disabled).toBe(true)
  })
})

describe('a mounted Row', () => {
  const options = (tile: DeviceTile) => ({
    designs: { ...FIXTURE_DESIGNS, [KITCHEN_ID]: fanFixture() },
    tiles: { ...FIXTURE_TILES, [KITCHEN_ID]: tile },
  })

  it('keeps the two switches in one group and sends the hub the toggle word it wrote', async () => {
    const hub = mount([itemOf(KITCHEN_ID, vi.fn())], options(fanTile({ horizontal: AXIS, vertical: { ...AXIS, on: false } })))
    await screen.findByTestId(`device-row-${KITCHEN_ID}`)
    const group = nodeOf(`device-row-group-${KITCHEN_ID}-osc.switches`)
    expect(group.querySelectorAll('[data-testid^="device-row-action-"]')).toHaveLength(2)
    fireEvent.click(nodeOf(`device-row-action-${KITCHEN_ID}-fan.oscillation.vertical`))
    await waitFor(() => expect(hub.calls.controls).toHaveLength(1))
    expect(hub.calls.controls[0]).toMatchObject({ controlId: 'fan.oscillation.vertical', value: 'toggle' })
  })

  it('sends the step as -1 and runs nothing for a step whose enabledBind is false', async () => {
    const hub = mount([itemOf(KITCHEN_ID, vi.fn())], options(fanTile({ horizontal: AXIS })))
    await screen.findByTestId(`device-row-${KITCHEN_ID}`)
    fireEvent.click(nodeOf(`device-row-stepper-plus-${KITCHEN_ID}`))
    expect(hub.calls.controls).toHaveLength(0)
    fireEvent.click(nodeOf(`device-row-stepper-minus-${KITCHEN_ID}`))
    await waitFor(() => expect(hub.calls.controls).toHaveLength(1))
    expect(hub.calls.controls[0]).toMatchObject({ controlId: 'fan.oscillation.horizontal.from', value: -1 })
  })

  it('opens nothing and runs nothing from a button the hub gave no command', async () => {
    const onOpen = vi.fn()
    const designs = { ...FIXTURE_DESIGNS, [KITCHEN_ID]: fanFixture(noCommand) }
    const hub = mount([itemOf(KITCHEN_ID, onOpen)], { designs, tiles: { ...FIXTURE_TILES, [KITCHEN_ID]: fanTile({ horizontal: AXIS }) } })
    await screen.findByTestId(`device-row-${KITCHEN_ID}`)
    const idle = nodeOf(`device-row-action-${KITCHEN_ID}-idle`)
    expect(idle.hasAttribute('disabled')).toBe(true)
    fireEvent.click(idle)
    expect(onOpen).not.toHaveBeenCalled()
    expect(hub.calls.controls).toHaveLength(0)
  })

  it('draws a tile with no oscillation with no gated box: no stepper, and its switches unselected', async () => {
    mount([itemOf(KITCHEN_ID, vi.fn())], options(fanTile(undefined)))
    await screen.findByTestId(`device-row-${KITCHEN_ID}`)
    expect(screen.queryByTestId(`device-row-stepper-${KITCHEN_ID}`)).toBeNull()
    expect(nodeOf(`device-row-action-${KITCHEN_ID}-fan.oscillation.vertical`).getAttribute('aria-selected')).not.toBe('true')
  })
})

describe('a Row design without the new fields', () => {
  const plainButtons: unknown = {
    kind: 'buttons',
    buttons: [
      { id: 'open', icon: 'arrow-up', command: { ref: REF, action: 'control:cover.open' } },
      { id: 'stop', icon: 'square', command: { ref: REF, action: 'control:cover.stop' } },
    ],
  }
  const plainStepper: unknown = {
    kind: 'stepper',
    minus: { id: 'm', icon: 'minus', command: { ref: REF, action: 'control:level', operand: { kind: 'step', value: -1 } } },
    value: '3',
    plus: { id: 'p', icon: 'plus', command: { ref: REF, action: 'control:level', operand: { kind: 'step', value: 1 } } },
  }

  it('draws no action from a cover or a switch buttons control that carries none of them', () => {
    const view = viewOf(fanFixture(plainButtons), fanTile({ horizontal: AXIS }))
    expect(view.actions.map((a) => a.id)).toEqual(['turnOff'])
  })

  it('draws no stepper from a stepper control that carries none of them', () => {
    const fixture = fanFixture()
    const plain = { ...fixture, controls: { ...fixture.controls, 'osc.from': asControl(plainStepper) } }
    expect(viewOf(plain, fanTile({ horizontal: AXIS })).stepper).toBeNull()
  })
})

describe('a bind the row cannot read', () => {
  it('leaves a showIf outside tile. drawn, says so once, while a missing tile. flag still hides', () => {
    const warn = vi.spyOn(log, 'warn').mockImplementation(() => undefined)
    const fixture = fanFixture(switches, 'device.unreadable.flag')
    expect(viewOf(fixture, fanTile(undefined)).state.length).toBeGreaterThan(0)
    expect(viewOf(fixture, fanTile({ on: false })).state.length).toBeGreaterThan(0)
    const said = warn.mock.calls.filter((c) => JSON.stringify(c).includes('device.unreadable.flag'))
    expect(said).toHaveLength(1)
    expect(viewOf(fanFixture(switches, 'tile.oscillation.on'), fanTile(undefined)).state).toEqual([])
    warn.mockRestore()
  })
})

describe('a stepper that is not drawn', () => {
  it('says why, once, when minus and plus name different controls or carry no command', () => {
    const warn = vi.spyOn(log, 'warn').mockImplementation(() => undefined)
    const wire = JSON.parse(JSON.stringify(fromStepper))
    const split = JSON.parse(JSON.stringify(wire))
    split.plus.command.action = 'control:fan.oscillation.vertical.from'
    const bare = JSON.parse(JSON.stringify(wire))
    delete bare.minus.command
    for (const [name, control] of [
      ['split', split],
      ['bare', bare],
    ] as const) {
      const base = fanFixture()
      const fixture = { ...base, controls: { ...base.controls, 'osc.from': asControl(control) } }
      expect(viewOf(fixture, fanTile({ horizontal: AXIS })).stepper).toBeNull()
      viewOf(fixture, fanTile({ horizontal: AXIS }))
    }
    const said = warn.mock.calls.map((c) => String(c[1]))
    expect(said.filter((m) => m.includes('different controls'))).toHaveLength(1)
    expect(said.filter((m) => m.includes('no control command'))).toHaveLength(1)
    warn.mockRestore()
  })
})
