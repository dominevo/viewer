import { describe, expect, it } from 'vitest'

import {
  EMPTY_ACCESSORY_PREFS,
  parseAccessoryPrefs,
  setAccessoryControlsEntry,
  setAccessoryHiddenEntry,
  setAccessoryNameEntry,
  setAccessoryValueEntry,
} from '../accessory-prefs.js'

const parsed = (entry: unknown) => parseAccessoryPrefs({ byId: { 7: entry } })?.byId[7]

describe('a person\'s own tile choice in the panel document (planning#1543)', () => {
  it('survives a round trip through storage', () => {
    const choice = { primaryValue: 'sensor.power', primaryControl: 'switch', secondaryControls: ['dimmer'] }
    expect(parsed({ choice })).toEqual({ choice })
    expect(parsed({ noControls: true })).toEqual({ noControls: true })
  })

  it('drops a malformed field on its own and keeps the good ones', () => {
    expect(parsed({ choice: { primaryValue: 'sensor.power', primaryControl: 12, secondaryControls: ['a', 'b', 'c'] } })).toEqual({
      choice: { primaryValue: 'sensor.power' },
    })
    expect(parsed({ name: 'Lamp', choice: 'nonsense', noControls: 'yes' })).toEqual({ name: 'Lamp' })
    expect(parsed({ choice: {} })).toBeUndefined()
  })

  it('keeps "no other control" apart from "automatic"', () => {
    expect(parsed({ choice: { secondaryControls: [] } })).toEqual({ choice: { secondaryControls: [] } })
  })

  it('sets and clears the value without touching the controls', () => {
    const controls = setAccessoryControlsEntry(EMPTY_ACCESSORY_PREFS, 7, { kind: 'chosen', secondary: [], primary: 'switch' })
    const both = setAccessoryValueEntry(controls, 7, 'sensor.power')
    expect(both.byId[7]).toEqual({ choice: { primaryValue: 'sensor.power', primaryControl: 'switch', secondaryControls: [] } })
    expect(setAccessoryValueEntry(both, 7, null).byId[7]).toEqual({ choice: { primaryControl: 'switch', secondaryControls: [] } })
    expect(setAccessoryValueEntry(EMPTY_ACCESSORY_PREFS, 7, null).byId).toEqual({})
  })

  it('controls: none replaces a list, a list replaces none, automatic clears both and keeps the value', () => {
    const value = setAccessoryValueEntry(EMPTY_ACCESSORY_PREFS, 7, 'sensor.power')
    const list = setAccessoryControlsEntry(value, 7, { kind: 'chosen', primary: 'switch', secondary: ['dimmer'] })
    const none = setAccessoryControlsEntry(list, 7, { kind: 'none' })
    expect(none.byId[7]).toEqual({ choice: { primaryValue: 'sensor.power' }, noControls: true })
    expect(setAccessoryControlsEntry(none, 7, { kind: 'chosen', secondary: ['dimmer'] }).byId[7]).toEqual({
      choice: { primaryValue: 'sensor.power', secondaryControls: ['dimmer'] },
    })
    expect(setAccessoryControlsEntry(none, 7, { kind: 'automatic' }).byId[7]).toEqual({ choice: { primaryValue: 'sensor.power' } })
  })

  it('another edit of the device keeps the choice', () => {
    const chosen = setAccessoryValueEntry(setAccessoryControlsEntry(EMPTY_ACCESSORY_PREFS, 7, { kind: 'none' }), 7, 'sensor.power')
    const renamed = setAccessoryHiddenEntry(setAccessoryNameEntry(chosen, 7, 'Lamp'), 7, true)
    expect(renamed.byId[7]).toEqual({ name: 'Lamp', hidden: true, choice: { primaryValue: 'sensor.power' }, noControls: true })
  })
})
