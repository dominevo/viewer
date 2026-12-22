import { describe, expect, it } from 'vitest'

import { previewControls } from '../grid-preview-model.js'
import { tileAction, tileOf } from '../fixtures/fixture-tiles.js'

describe('previewControls', () => {
  it('draws minus and plus for a level, a speed and a setpoint', () => {
    for (const secondary of [
      { type: 'level', value: 40, step: 10 },
      { type: 'speed', value: 1, steps: 3 },
      { type: 'setpoint', value: 20, unit: '°C', min: 10, max: 30, step: 0.5 },
    ] as const) {
      expect(previewControls(tileOf(101, 'Kitchen', { secondary: [secondary] })).map((c) => c.kind)).toEqual(['minus', 'plus'])
    }
  })

  it('draws up and down for a position, with stop only when the device can stop', () => {
    expect(previewControls(tileOf(103, 'Living room blind', { secondary: [{ type: 'position', value: 30, canStop: true }] })).map((c) => c.kind)).toEqual(['up', 'stop', 'down'])
    expect(previewControls(tileOf(103, 'Living room blind', { secondary: [{ type: 'position', value: 30, canStop: false }] })).map((c) => c.kind)).toEqual(['up', 'down'])
  })

  it('draws a position or level even when the device has not reported a value', () => {
    expect(previewControls(tileOf(103, 'Blind', { secondary: [{ type: 'position', value: null, canStop: false }] })).map((c) => c.kind)).toEqual(['up', 'down'])
  })

  it('falls back to the primary action label, ignoring a modes control', () => {
    const modes = { type: 'modes', current: null, options: [] } as const
    expect(previewControls(tileOf(102, 'Room 2', { secondary: [modes] }))).toEqual([{ kind: 'label', text: 'Turn off' }])
    expect(previewControls(tileOf(102, 'Room 2', { primary: tileAction('Open') }))).toEqual([{ kind: 'label', text: 'Open' }])
  })

  it('draws nothing for a device with no action and no secondary control', () => {
    expect(previewControls(tileOf(102, 'Room 2', { primary: null }))).toEqual([])
  })
})
