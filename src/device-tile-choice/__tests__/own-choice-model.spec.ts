import { describe, expect, it } from 'vitest'
import type { TileChoice, TileChoiceOptions, TileText } from '@dominevo/types/client'

import {
  automaticValueText,
  controlsView,
  pickedValue,
  toggledControls,
  valueRows,
  type OwnChoice,
  type RowRoom,
} from '../own-choice-model.js'

const text = (value: string): TileText => ({ key: `spec.${value}`, params: {}, text: value })
const toggle = (id: string) => ({ id, kind: 'toggle' as const, label: text(id), slots: ['primary' as const] })
const stepper = (id: string) => ({ id, kind: 'stepper' as const, label: text(id), slots: ['secondary' as const] })
const modes = (id: string) => ({ id, kind: 'modes' as const, label: text(id), slots: ['secondary' as const] })

/** A dimmable light with a meter. */
const LIGHT: TileChoiceOptions = {
  deviceId: 1,
  stored: null,
  stale: [],
  values: [
    { key: 'power', label: text('Power'), display: text('8 W') },
    { key: 'energy', label: text('Energy today'), display: null },
  ],
  controls: [toggle('switch'), stepper('level')],
  automatic: { value: null, primaryControl: toggle('switch'), secondaryControls: ['level'] },
}
const ROOM: RowRoom = { fixedControls: false, stepper: true }
const own = (choice?: TileChoice, noControls = false): OwnChoice => ({ choice, noControls })
const ticked = (options: TileChoiceOptions, mine: OwnChoice, room = ROOM) =>
  controlsView(options, mine, room)?.rows.filter((r) => r.ticked).map((r) => r.id)

describe('the value', () => {
  it('is Automatic with no own key, and the household\'s choice is what Automatic gives', () => {
    expect(valueRows(LIGHT, own())?.map((o) => [o.key, o.chosen])).toEqual([[null, true], ['power', false], ['energy', false]])
    expect(automaticValueText(LIGHT)).toBeNull()
    const household = { ...LIGHT, stored: { primaryValue: 'power' } }
    expect(valueRows(household, own())?.[0]?.chosen).toBe(true)
    expect(automaticValueText(household)).toBe('Power')
    expect(automaticValueText({ ...household, stored: { primaryValue: 'gone' }, stale: ['gone'] })).toBeNull()
  })

  it('names an automatic value that has no label by its reading', () => {
    expect(automaticValueText({ ...LIGHT, automatic: { ...LIGHT.automatic, value: { key: '', label: text(''), display: text('21.5°') } } })).toBe('21.5°')
  })

  it('a tap stores the key, Automatic stores none, the chosen one changes nothing', () => {
    expect(pickedValue(LIGHT, own(), 'power')).toBe('power')
    expect(pickedValue(LIGHT, own({ primaryValue: 'power' }), 'power')).toBeUndefined()
    expect(pickedValue(LIGHT, own({ primaryValue: 'power' }), null)).toBeNull()
    expect(pickedValue(LIGHT, own(), null)).toBeUndefined()
    // The household holds the same key: picking it is still this person's own choice.
    expect(pickedValue({ ...LIGHT, stored: { primaryValue: 'power' } }, own(), 'power')).toBe('power')
  })

  it('a key the device dropped draws as Automatic', () => {
    expect(valueRows(LIGHT, own({ primaryValue: 'gone' }))?.[0]?.chosen).toBe(true)
  })

  it('nothing offered is no row', () => {
    expect(valueRows({ ...LIGHT, values: [] }, own())).toBeNull()
  })
})

describe('the controls: one list over the hub\'s two fields', () => {
  it('Automatic and None tick no control', () => {
    expect(controlsView(LIGHT, own(), ROOM)?.mode).toBe('automatic')
    expect(ticked(LIGHT, own())).toEqual([])
    expect(controlsView(LIGHT, own(undefined, true), ROOM)?.mode).toBe('none')
  })

  it('a first tick on the button is the primary with no other, so nothing extra appears', () => {
    expect(toggledControls(LIGHT, own(), ROOM, 'switch')).toEqual({ kind: 'chosen', primary: 'switch', secondary: [] })
    expect(ticked(LIGHT, own({ primaryControl: 'switch', secondaryControls: [] }))).toEqual(['switch'])
  })

  it('a tick on the stepper alone leaves the automatic button drawn, so it is ticked too', () => {
    expect(toggledControls(LIGHT, own(), ROOM, 'level')).toEqual({ kind: 'chosen', secondary: ['level'] })
    expect(ticked(LIGHT, own({ secondaryControls: ['level'] }))).toEqual(['switch', 'level'])
  })

  it('that button cannot be ticked off while another stays: the row would draw it all the same', () => {
    expect(toggledControls(LIGHT, own({ primaryControl: 'switch', secondaryControls: ['level'] }), ROOM, 'switch')).toBeNull()
    expect(toggledControls(LIGHT, own({ primaryControl: 'switch', secondaryControls: ['level'] }), ROOM, 'level')).toEqual({
      kind: 'chosen',
      primary: 'switch',
      secondary: [],
    })
  })

  it('ticking the last one off is None', () => {
    expect(toggledControls(LIGHT, own({ primaryControl: 'switch', secondaryControls: [] }), ROOM, 'switch')).toEqual({ kind: 'none' })
  })

  it('from None a tick starts the list again', () => {
    expect(toggledControls(LIGHT, own(undefined, true), ROOM, 'switch')).toEqual({ kind: 'chosen', primary: 'switch', secondary: [] })
  })

  it('the household\'s button is the one ticked beside an own stepper', () => {
    const noButton = { ...LIGHT, automatic: { ...LIGHT.automatic, primaryControl: null } }
    expect(ticked(noButton, own({ secondaryControls: ['level'] }))).toEqual(['level'])
    expect(ticked({ ...noButton, stored: { primaryControl: 'switch' } }, own({ secondaryControls: ['level'] }))).toEqual(['switch', 'level'])
  })

  it('controls the device dropped draw as Automatic', () => {
    expect(controlsView(LIGHT, own({ primaryControl: 'gone', secondaryControls: ['old'] }), ROOM)?.mode).toBe('automatic')
  })

  it('a person who only watches is offered none', () => {
    expect(controlsView({ ...LIGHT, controls: [] }, own(), ROOM)).toBeNull()
  })
})

describe('a control that could be ticked and not drawn is not in the list', () => {
  const ids = (options: TileChoiceOptions, room = ROOM) => controlsView(options, own(), room)?.rows.map((r) => r.id)

  it('modes, and a stepper with no room', () => {
    expect(ids({ ...LIGHT, controls: [...LIGHT.controls, modes('mode')] })).toEqual(['switch', 'level'])
    expect(ids(LIGHT, { ...ROOM, stepper: false })).toEqual(['switch'])
  })

  it('only Automatic and None for two buttons, two steppers, or a player', () => {
    expect(ids({ ...LIGHT, controls: [toggle('home'), toggle('away')] })).toEqual([])
    expect(ids({ ...LIGHT, controls: [stepper('a'), stepper('b')] })).toEqual([])
    expect(ids(LIGHT, { ...ROOM, fixedControls: true })).toEqual([])
    expect(toggledControls(LIGHT, own(), { ...ROOM, fixedControls: true }, 'switch')).toBeNull()
  })
})
