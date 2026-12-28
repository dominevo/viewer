/** "40 min" beside the headline is the headline's own time (planning#1422): never that of a switch the device has besides. */
import { describe, expect, it } from 'vitest'
import type { HeroModel } from '@dominevo/types'

import { cover, humidifier, switchPower, tx, vacuum } from '../fixtures/device-models.js'
import { earlierSamples, kindSample } from '../fixtures/kind-models.js'
import { pageView, type PageView } from '../page-model.js'

const AT = Date.now() - 40 * 60_000
/** The device with a switch besides, as the hub's builder writes it: each capability that has a reading says so, in its order. */
const withSwitch = (model: HeroModel, cap: string, part: Partial<HeroModel> = {}): HeroModel =>
  Object.assign({}, model, { ownPower: switchPower(true), provenance: ['switch', cap].map((from) => ({ partId: 'state', cap: from })), page: { since: AT, powerCycle: null } }, part)
const view = (model: HeroModel): PageView => pageView(model, 'en')
const switchRow = (model: HeroModel): string | null | undefined => view(model).values.find((v) => v.key === 'switch')?.value

describe('a kind with a headline of its own and a switch', () => {
  it.each([
    ['a cover', withSwitch(cover, 'cover'), 'Open'],
    ['a humidifier', withSwitch(humidifier, 'humidifier'), 'Humidifying'],
    ['a robot', withSwitch(vacuum, 'vacuum-control'), 'Cleaning'],
    ['a plug that is titled with its temperature', Object.assign({}, kindSample('plug'), { title: tx('21.4°') }), '21.4°'],
  ])('%s says no time that is the switch\'s, and that it is on further down', (_name, model, headline) => {
    expect(view(model)).toMatchObject({ headline, headlineSince: null })
    expect(switchRow(model)).toBe('v2.devicePage.on')
  })

  it('a humidifier whose own word is "On" does not lend itself the time either', () => {
    expect(view(withSwitch(humidifier, 'humidifier', { title: tx('On', 'Acceso') }))).toMatchObject({ headline: 'On', headlineSince: null })
  })
})

describe('a device whose headline is its switch', () => {
  it.each(['plug', 'plugOff', 'plugUntouched', 'floodlight', 'role:doorbell', 'lamp', 'lampOff', 'fan', 'fanOff', 'siren', 'sirenSounding', 'sirenSwitch'] as const)('%s keeps its time', (name) => {
    expect(view(kindSample(name)).headlineSince).toMatchObject({ kind: 'changed' })
    expect(switchRow(kindSample(name))).toBeUndefined()
  })
  it('so does a heater that is a switch', () => {
    const heater = earlierSamples().get('heater')
    if (heater === undefined) throw new Error('no sample')
    expect(view(heater).headlineSince).toMatchObject({ kind: 'changed' })
  })
  it('one that has not said adds no second dash', () => {
    for (const name of ['plugUnknown', 'lampUnknown', 'fanUnknown'] as const) expect(switchRow(kindSample(name)), name).toBeUndefined()
  })
})
