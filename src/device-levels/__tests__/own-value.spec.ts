/**
 * What a row says with and without a value of the person's own (planning#1543), from the hub's real projection.
 */
import { describe, expect, it } from 'vitest'
import { LEVEL_READINGS } from '@dominevo/types'

import { alarmIn, HUB_DEVICES, hubAnswer, rowOfHub, vacuumIn, wordsOf, type HubDevice } from '../../testing/hub-projection.js'
import { bindsOfValue, saysValue } from '../own-value.js'

const { plug, light, pressure, unread, climate } = HUB_DEVICES
const says = (device: HubDevice, key?: string): string => wordsOf(rowOfHub(device, key === undefined ? undefined : { primaryValue: key }))

describe('no choice of their own', () => {
  it.each<readonly [string, HubDevice, string]>([
    ['a plug', plug, 'On · 8.2 W · 0.1 kWh'],
    ['a light', light, 'On · 40%'],
    ['a sensor whose value the hub fills by itself', pressure, '21.5°'],
    ['a sensor that never reported', unread, '\u2014'],
  ])('%s says what its design says', (_, device, words) => {
    expect(says(device)).toBe(words)
  })

  it('the choice made for everybody changes nothing on these rows', () => {
    const household = { ...plug, household: { primaryValue: 'measurement:power' } }
    expect(hubAnswer(household).tile.value?.text).toBe('8 W')
    expect(says(household)).toBe('On · 8.2 W · 0.1 kWh')
  })
})

describe('a value of their own', () => {
  it.each<readonly [string, HubDevice, string, string]>([
    ['the state and that one reading, as the design writes it', plug, 'measurement:power', 'On · 8.2 W'],
    ['the same reading under its label', plug, 'side:vocab:hero.core.powerMeter.tiles.right.label', 'On · 8.2 W'],
    ['the other reading alone', plug, 'side:vocab:hero.core.powerMeter.tiles.left.label.else', 'On · 0.1 kWh'],
    ['a level', light, 'control:setLevel', 'On · 40%'],
    ['a value the state already is', pressure, 'measurement:temperature', '21.5°'],
    ['a value no design carries, in the hub\'s words', pressure, 'side:vocab:hero.climate.pressure', '21.5° · 1013 hPa'],
    ['a value not reported', unread, 'measurement:temperature', '\u2014'],
    ['a value headline, the other reading gone', climate, 'measurement:temperature', '21.5 °C'],
    ['a value headline that is not the state', climate, 'measurement:humidity', '35.0% · 21.5°'],
  ])('%s', (_, device, key, words) => {
    expect(says(device, key)).toBe(words)
  })

  it('every key a device offers has a line that says nothing twice', () => {
    for (const device of Object.values(HUB_DEVICES)) {
      for (const { key } of hubAnswer(device).options.values) {
        const parts = says(device, key).split(' · ')
        expect(new Set(parts.map((p) => p.replace(/\s|C$/g, ''))).size, `${device.name} ${key}`).toBe(parts.length)
      }
    }
  })

  it('names only readings the hub has', () => {
    const quantities = ['temperature', 'humidity', 'power', 'illuminance']
    expect(quantities.flatMap((q) => bindsOfValue(`measurement:${q}`)).filter((bind) => !(bind in LEVEL_READINGS))).toEqual([])
  })

  it('a unit cut short is the same value, another unit is not', () => {
    expect(saysValue('21.5°', '21.5 °C')).toBe(true)
    expect(saysValue('On · 40%', '40 %')).toBe(true)
    expect(saysValue('8 W', '8 Wh')).toBe(false)
    expect(saysValue('On', 'Online')).toBe(false)
    expect(saysValue('18 W', '8 W')).toBe(false)
  })
})

describe('a chosen button is the one drawn', () => {
  const button = (device: HubDevice, id: string) => rowOfHub(device, { primaryControl: id, secondaryControls: [] }).actions.map((a) => a.id)
  it('for each arm mode of a disarmed alarm, and for a robot at work', () => {
    expect(['armAway', 'armHome', 'armNight'].map((id) => button(alarmIn('disarmed'), id))).toEqual([['armAway'], ['armHome'], ['armNight']])
    expect(['start', 'dock'].map((id) => button(vacuumIn('cleaning'), id))).toEqual([['pause'], ['dock']])
  })
})
