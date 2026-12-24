/**
 * What the Tile section reads out of the hub's answer (planning#1420): when a choice is offered at all, what each row
 * says, what each sheet lists and the patch one tap sends.
 */
import { describe, expect, it } from 'vitest'

import { fanOptions } from '../fixtures/tile-choice-fixtures.js'
import { patchFor, sheetOptions, shownOthers, tileChoiceRows, tileChoiceState } from '../tile-choice-model.js'

describe('whether a choice is offered', () => {
  it('is offered only over an answer that has something to choose', () => {
    expect(tileChoiceState({ status: 'answered', options: fanOptions() }).kind).toBe('offered')
    expect(tileChoiceState({ status: 'answered', options: null }).kind).toBe('absent')
    expect(tileChoiceState({ status: 'answered', options: { ...fanOptions(), values: [], controls: [] } }).kind).toBe('absent')
  })

  it('never reads an unanswered or failed read as absent', () => {
    expect(tileChoiceState({ status: 'pending' }).kind).toBe('pending')
    expect(tileChoiceState({ status: 'failed' }).kind).toBe('unknown')
  })
})

describe('the rows', () => {
  it('say the chosen names, Automatic where nothing is stored, and None for an emptied list', () => {
    expect(tileChoiceRows(fanOptions())).toEqual([
      { id: 'value', summary: { kind: 'names', names: ['Speed'] } },
      { id: 'control', summary: { kind: 'automatic' } },
      { id: 'others', summary: { kind: 'names', names: ['Speed', 'Mode'] } },
    ])
    expect(tileChoiceRows(fanOptions({ secondaryControls: [] }))[2]?.summary).toEqual({ kind: 'none' })
    expect(tileChoiceRows(fanOptions(null)).map((r) => r.summary.kind)).toEqual(['automatic', 'automatic', 'automatic'])
  })

  it('drop a row the device has no candidate for', () => {
    expect(tileChoiceRows({ ...fanOptions(), values: [] }).map((r) => r.id)).toEqual(['control', 'others'])
  })

  it('draw a stored key the device no longer offers as the automatic pick', () => {
    expect(tileChoiceRows(fanOptions({ primaryValue: 'value.gone' }))[0]?.summary).toEqual({ kind: 'automatic' })
  })
})

describe('the sheets', () => {
  it('list Automatic with what it picks now, then the values with their reading', () => {
    const list = sheetOptions(fanOptions(), 'value')
    expect(list[0]).toMatchObject({ key: null, now: ['Speed'], chosen: false })
    expect(list[1]).toMatchObject({ key: 'value.speed', label: 'Speed', display: '40%', chosen: true })
    expect(list.map((o) => o.key)).toEqual([null, 'value.speed', 'value.mode', 'value.power', 'value.temperature'])
  })

  it('offer each control only in the slot the hub gave it', () => {
    expect(sheetOptions(fanOptions(), 'control').map((o) => o.key)).toEqual([null, 'power', 'oscillation'])
    expect(sheetOptions(fanOptions(), 'others').map((o) => o.key)).toEqual([null, 'speed', 'mode', 'direction'])
  })

  it('number the other controls in their order and close the list at the limit', () => {
    const list = sheetOptions(fanOptions(), 'others')
    expect(list.map((o) => o.order)).toEqual([null, 1, 2, null])
    expect(list.map((o) => o.disabled)).toEqual([false, false, false, true])
    expect(sheetOptions(fanOptions(null), 'others')[0]).toMatchObject({ chosen: true, now: ['Speed'] })
  })
})

describe('the patch of a tap', () => {
  it('sends one field, null for Automatic, and nothing for what is already so', () => {
    expect(patchFor(fanOptions(), 'value', 'value.power')).toEqual({ primaryValue: 'value.power' })
    expect(patchFor(fanOptions(), 'value', null)).toEqual({ primaryValue: null })
    expect(patchFor(fanOptions(), 'value', 'value.speed')).toBeNull()
    expect(patchFor(fanOptions(), 'control', null)).toBeNull()
    expect(patchFor(fanOptions(), 'control', 'oscillation')).toEqual({ primaryControl: 'oscillation' })
  })

  it('clears a stored key the device dropped when Automatic is tapped', () => {
    expect(patchFor(fanOptions({ primaryValue: 'value.gone' }), 'value', null)).toEqual({ primaryValue: null })
  })

  it('keeps the other controls as an ordered list within the limit', () => {
    expect(patchFor(fanOptions(), 'others', 'speed')).toEqual({ secondaryControls: ['mode'] })
    expect(patchFor(fanOptions(), 'others', 'direction')).toBeNull()
    expect(patchFor(fanOptions({ secondaryControls: ['mode'] }), 'others', 'speed')).toEqual({ secondaryControls: ['mode', 'speed'] })
    expect(patchFor(fanOptions({ secondaryControls: ['mode'] }), 'others', 'mode')).toEqual({ secondaryControls: [] })
    expect(patchFor(fanOptions(), 'others', null)).toEqual({ secondaryControls: null })
    expect(patchFor(fanOptions(null), 'others', 'mode')).toEqual({ secondaryControls: ['mode'] })
  })
})

describe('the other controls the preview shows', () => {
  it('are the chosen ones, else the automatic pick', () => {
    expect(shownOthers(fanOptions())).toEqual(['Speed', 'Mode'])
    expect(shownOthers(fanOptions(null))).toEqual(['Speed'])
    expect(shownOthers(fanOptions({ secondaryControls: [] }))).toEqual([])
  })
})
