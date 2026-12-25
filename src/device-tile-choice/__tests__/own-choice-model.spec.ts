import { describe, expect, it } from 'vitest'
import type { TileChoice, TileChoiceOptions, TileText } from '@dominevo/types/client'

import { alarmIn, dishwasherIn, HUB_DEVICES, hubAnswer, rowOfHub, vacuumIn, type HubDevice } from '../../testing/hub-projection.js'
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
    { key: 'measurement:power', label: text('Power'), display: text('8 W') },
    { key: 'side:energy', label: text('Energy today'), display: null },
  ],
  controls: [toggle('turnOn'), stepper('setLevel')],
  automatic: { value: null, primaryControl: toggle('turnOn'), secondaryControls: ['setLevel'] },
}
const ROOM: RowRoom = { fixedControls: false, stepper: true, commands: true }
const own = (choice?: TileChoice, noControls = false): OwnChoice => ({ choice, noControls })
const ticked = (options: TileChoiceOptions, mine: OwnChoice, room = ROOM) =>
  controlsView(options, mine, room)?.rows.filter((r) => r.ticked).map((r) => r.id)

describe('the value', () => {
  it('is Automatic with no own key, and the household\'s choice is what Automatic gives', () => {
    expect(valueRows(LIGHT, own())?.map((o) => [o.key, o.chosen])).toEqual([[null, true], ['measurement:power', false], ['side:energy', false]])
    expect(automaticValueText(LIGHT)).toBeNull()
    const household = { ...LIGHT, stored: { primaryValue: 'measurement:power' } }
    expect(valueRows(household, own())?.[0]?.chosen).toBe(true)
    expect(automaticValueText(household)).toBe('Power')
    expect(automaticValueText({ ...household, stored: { primaryValue: 'gone' }, stale: ['gone'] })).toBeNull()
  })

  it('names an automatic value that has no label by its reading', () => {
    expect(automaticValueText({ ...LIGHT, automatic: { ...LIGHT.automatic, value: { key: '', label: text(''), display: text('21.5°') } } })).toBe('21.5°')
  })

  it('a tap stores the key, Automatic stores none, the chosen one changes nothing', () => {
    expect(pickedValue(LIGHT, own(), 'measurement:power')).toBe('measurement:power')
    expect(pickedValue(LIGHT, own({ primaryValue: 'measurement:power' }), 'measurement:power')).toBeUndefined()
    expect(pickedValue(LIGHT, own({ primaryValue: 'measurement:power' }), null)).toBeNull()
    expect(pickedValue(LIGHT, own(), null)).toBeUndefined()
    // The household holds the same key: picking it is still this person's own choice.
    expect(pickedValue({ ...LIGHT, stored: { primaryValue: 'measurement:power' } }, own(), 'measurement:power')).toBe('measurement:power')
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
    expect(toggledControls(LIGHT, own(), ROOM, 'turnOn')).toEqual({ kind: 'chosen', primary: 'turnOn', secondary: [] })
    expect(ticked(LIGHT, own({ primaryControl: 'turnOn', secondaryControls: [] }))).toEqual(['turnOn'])
  })

  it('a tick on the stepper alone leaves the automatic button drawn, so it is ticked too', () => {
    expect(toggledControls(LIGHT, own(), ROOM, 'setLevel')).toEqual({ kind: 'chosen', secondary: ['setLevel'] })
    expect(ticked(LIGHT, own({ secondaryControls: ['setLevel'] }))).toEqual(['turnOn', 'setLevel'])
  })

  it('that button cannot be ticked off while another stays: the row would draw it all the same', () => {
    expect(toggledControls(LIGHT, own({ primaryControl: 'turnOn', secondaryControls: ['setLevel'] }), ROOM, 'turnOn')).toBeNull()
    expect(toggledControls(LIGHT, own({ primaryControl: 'turnOn', secondaryControls: ['setLevel'] }), ROOM, 'setLevel')).toEqual({
      kind: 'chosen',
      primary: 'turnOn',
      secondary: [],
    })
  })

  it('ticking the last one off is None', () => {
    expect(toggledControls(LIGHT, own({ secondaryControls: ['setLevel'], primaryControl: 'gone' }), ROOM, 'turnOn')).toBeNull()
    const alone = { ...LIGHT, automatic: { ...LIGHT.automatic, primaryControl: null } }
    expect(toggledControls(alone, own({ secondaryControls: ['setLevel'] }), ROOM, 'setLevel')).toEqual({ kind: 'none' })
  })

  it('from None a tick starts the list again', () => {
    expect(toggledControls(LIGHT, own(undefined, true), ROOM, 'turnOn')).toEqual({ kind: 'chosen', primary: 'turnOn', secondary: [] })
  })

  it('the household\'s button is the one ticked beside an own stepper', () => {
    const noButton = { ...LIGHT, automatic: { ...LIGHT.automatic, primaryControl: null } }
    expect(ticked(noButton, own({ secondaryControls: ['setLevel'] }))).toEqual(['setLevel'])
    expect(ticked({ ...noButton, stored: { primaryControl: 'turnOn' } }, own({ secondaryControls: ['setLevel'] }))).toEqual(['turnOn', 'setLevel'])
  })

  it('controls the device dropped draw as Automatic', () => {
    expect(controlsView(LIGHT, own({ primaryControl: 'gone', secondaryControls: ['old'] }), ROOM)?.mode).toBe('automatic')
  })

  it('a person who only watches is offered none', () => {
    expect(controlsView({ ...LIGHT, controls: [] }, own(), { ...ROOM, commands: false })).toBeNull()
  })
})

describe('a control that could be ticked and not drawn is not in the list', () => {
  const ids = (options: TileChoiceOptions, room = ROOM) => controlsView(options, own(), room)?.rows.map((r) => r.id)

  it('modes, and a stepper with no room', () => {
    expect(ids({ ...LIGHT, controls: [...LIGHT.controls, modes('mode')] })).toEqual(['turnOn', 'setLevel'])
    expect(ids(LIGHT, { ...ROOM, stepper: false })).toEqual(['turnOn'])
  })

  it('only Automatic and None for two steppers, or a row that draws its own controls', () => {
    expect(ids({ ...LIGHT, controls: [stepper('a'), stepper('b')] })).toEqual([])
    expect(ids(LIGHT, { ...ROOM, fixedControls: true })).toEqual([])
    expect(toggledControls(LIGHT, own(), { ...ROOM, fixedControls: true }, 'turnOn')).toBeNull()
  })
})

describe('real devices', () => {
  const room = (device: HubDevice): RowRoom => {
    const row = rowOfHub(device)
    return { fixedControls: row.fromUnits, stepper: true, commands: row.actions.length > 0 }
  }
  const view = (device: HubDevice, mine: OwnChoice = own()) => controlsView(hubAnswer(device).options, mine, room(device))
  const shape = (device: HubDevice, mine?: OwnChoice) => {
    const seen = view(device, mine)
    return seen === null ? null : [seen.mode, seen.single, ...seen.rows.map((r) => (r.ticked ? `[${r.id}]` : r.id))]
  }

  it('the arm modes of an alarm are a single choice', () => {
    const alarm = alarmIn('disarmed')
    expect(shape(alarm)).toEqual(['automatic', true, 'armAway', 'armHome', 'armNight'])
    const pick = toggledControls(hubAnswer(alarm).options, own({ primaryControl: 'armAway', secondaryControls: [] }), room(alarm), 'armHome')
    expect(pick).toEqual({ kind: 'chosen', primary: 'armHome', secondary: [] })
    expect(shape(alarm, own({ primaryControl: 'armHome', secondaryControls: [] }))).toEqual(['chosen', true, 'armAway', '[armHome]', 'armNight'])
  })

  it('a tap on the one already chosen changes nothing', () => {
    const alarm = alarmIn('disarmed')
    expect(toggledControls(hubAnswer(alarm).options, own({ primaryControl: 'armHome', secondaryControls: [] }), room(alarm), 'armHome')).toBeNull()
  })

  it('a robot: Start chosen while docked stays chosen at work, Dock chosen at work reads Automatic while docked', () => {
    const start = own({ primaryControl: 'start', secondaryControls: [] })
    const dock = own({ primaryControl: 'dock', secondaryControls: [] })
    expect(shape(vacuumIn('docked'), start)).toEqual(['chosen', true, '[start]'])
    expect(shape(vacuumIn('cleaning'), start)).toEqual(['chosen', true, '[start]', 'dock'])
    expect(shape(vacuumIn('cleaning'), dock)).toEqual(['chosen', true, 'start', '[dock]'])
    expect(shape(vacuumIn('docked'), dock)).toEqual(['automatic', true, 'start'])
  })

  // Not a robot in error: the hub lists Dock there and gives its tile no button.
  it('the sheet and the row agree in every state', () => {
    const drawn = (device: HubDevice, mine?: OwnChoice) => rowOfHub(device, mine?.choice).actions.map((a) => a.id)
    const devices = [
      ...['docked', 'cleaning', 'paused', 'returning', 'idle'].map(vacuumIn),
      ...['disarmed', 'armed-away', 'triggered'].map(alarmIn),
    ]
    for (const device of devices) {
      for (const id of ['start', 'dock', 'armAway', 'armHome', 'armNight']) {
        const mine = own({ primaryControl: id, secondaryControls: [] })
        const seen = view(device, mine)
        if (seen === null) continue
        const where = `${device.name} ${JSON.stringify(device.status)} ${id}`
        if (seen.mode === 'automatic') expect(drawn(device, mine), where).toEqual(drawn(device))
        else expect([seen.rows.filter((r) => r.ticked).map((r) => r.id), drawn(device, mine).length], where).toEqual([[id], 1])
      }
    }
  })

  it('a stored choice where nothing can be picked reads Automatic, never None', () => {
    const { options } = hubAnswer(vacuumIn('cleaning'))
    const drawnWithoutDesign: RowRoom = { fixedControls: true, stepper: false, commands: true }
    expect(controlsView(options, own({ primaryControl: 'start', secondaryControls: [] }), drawnWithoutDesign)).toEqual({ mode: 'automatic', single: true, rows: [] })
  })

  it('an appliance the hub lists no control for: None while its row draws a command', () => {
    expect(hubAnswer(dishwasherIn('running')).options.controls).toEqual([])
    expect(rowOfHub(dishwasherIn('running')).actions.map((a) => a.id)).toEqual(['pause'])
    expect(shape(dishwasherIn('running'))).toEqual(['automatic', true])
    expect(shape(dishwasherIn('idle'))).toBeNull()
  })

  it('a person who only watches has no list', () => {
    expect(shape({ ...HUB_DEVICES.light, viewOnly: true })).toBeNull()
  })
})
