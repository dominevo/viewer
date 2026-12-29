/**
 * What the pages of the kinds read from their own capability say (planning#1422): a station, a pet feeder, a pet fountain,
 * a firmware update and an event source. Pure: no hub, no screen.
 */
import { hasFirmwareUpdate, type HeroModel } from '@dominevo/types'
import { describe, expect, it } from 'vitest'

import { detailKind, nativePageCovers } from '../native-page.js'
import { pageView } from '../page-model.js'
import { modelOf, row, tx } from '../fixtures/device-models.js'
import { eventStatus, feederStatus, fountainStatus, stationStatus, updateStatus } from '../fixtures/status-answers.js'
import { kindView, type KindContext, type KindView } from '../kind-view.js'
import type { StatusAnswer } from '../kind-status.js'
import { withPhoneWords } from '../phone-view.js'
import { portionStep } from '../pet-view.js'

const NOW = 1_800_000_000_000
const context: KindContext = { word: (key) => key, language: 'en', units: { system: 'metric', temperature: 'celsius' }, now: NOW, mayCommand: true, admin: true }
const model = (type: string, part: Partial<HeroModel> = {}): HeroModel => modelOf(1, type, 'Sample', ['activity', 'muted'], 'idle', tx('Hub title'), part)
type Methods = Readonly<Record<string, readonly string[] | null>>
const answer = (status: StatusAnswer['status'], methods: Methods = {}): StatusAnswer => ({ status, methods: new Map([...Object.keys(status).map((cap): [string, null] => [cap, null]), ...Object.entries(methods)]) })
const view = (type: string, read: StatusAnswer | null | undefined, more: Partial<KindContext> = {}, part: Partial<HeroModel> = {}): KindView => {
  const shown = kindView(model(type, part), read, { ...context, ...more })
  if (shown === null) throw new Error('no view')
  return shown
}
const lines = (shown: KindView): Readonly<Record<string, string | null>> => Object.fromEntries(shown.groups.flatMap((g) => g.rows.map((r) => [r.key, r.value])))
const controls = (shown: KindView): readonly string[] => shown.model.rows.flatMap((r) => r.controls.map((c) => (c.kind === 'action' ? c.action.id : c.id)))

describe('a weather station', () => {
  const read = answer({ 'weather-station': stationStatus(NOW) })
  it('has every reading of the web card, in its groups', () => {
    const shown = view('weather-station', read)
    expect(shown.headline).toBe('18.4°C')
    expect(shown.since).toEqual({ at: NOW - 600_000, kind: 'updated' })
    expect(shown.groups.map((g) => g.key)).toEqual(['climate', 'wind', 'rain', 'sun', 'pressure'])
    expect(lines(shown)).toMatchObject({ humidity: '61%', dewPoint: '10.8°C', windSpeed: '3.2 m/s', windGust: '6.1 m/s', windBearing: 'SW', rainRate: '0.0 mm/h', rainDaily: '2.4 mm', rainEvent: '2.4 mm', solarRadiation: '412 W/m²', uv: '3.1', pressure: '1,014 hPa' })
  })
  it('reads in the units of the person', () => {
    const shown = view('weather-station', read, { units: { system: 'imperial', temperature: 'fahrenheit' } })
    expect(shown.headline).toBe('65.1°F')
    expect(lines(shown)).toMatchObject({ windSpeed: '7.2 mph', dewPoint: '51.4°F' })
  })
  it('keeps a gap as a dash, leaves out a group with nothing, and never says zero for unknown', () => {
    const shown = view('weather-station', answer({ 'weather-station': { ...stationStatus(NOW), temperature: null, windGust: null, uv: null, solarRadiation: null } }))
    expect(shown.headline).toBe('—')
    expect(lines(shown)).toMatchObject({ windGust: null })
    expect(shown.groups.map((g) => g.key)).not.toContain('sun')
  })
  it('draws the readings only some stations have when they are reported, and no dash for the others', () => {
    const shown = view('weather-station', answer({ 'weather-station': { ...stationStatus(NOW), illuminance: 53214, windChill: 16.2, rainTotal: null } }))
    expect(lines(shown)).toMatchObject({ illuminance: '53,214 lx', windChill: '16.2°C' })
    expect(lines(shown)).not.toHaveProperty('rainTotal')
    expect(lines(view('weather-station', read))).not.toHaveProperty('illuminance')
  })
  it('says that its readings could not be read, and claims none', () => {
    const shown = view('weather-station', answer({ 'weather-station': null }))
    expect(shown.groups).toEqual([])
    expect(shown.note).toBe('v2.devicePage.status.unread')
    expect(view('weather-station', undefined).note).toBeNull()
    expect(view('weather-station', null).note).toBe('v2.devicePage.status.unread')
  })
})

describe('a pet feeder', () => {
  const read = (part: object = {}, methods: Methods = {}): StatusAnswer => answer({ 'pet-feeder': { ...feederStatus(NOW), ...part } }, methods)
  it('offers a portion, the call and every setting', () => {
    const shown = view('pet-feeder', read({ supportsMarkRefilled: true }))
    expect(shown.feed).toMatchObject({ portions: { grams: 20 }, min: 4, max: 200, dual: false, held: false })
    expect(controls(shown)).toEqual(['feeder.call', 'feeder.refilled', 'feeder.child-lock', 'feeder.light', 'feeder.sound', 'feeder.volume'])
    expect(lines(shown)).toMatchObject({ food: '64%', bowl: '12 g', lastPortion: '20 g' })
  })
  it('offers only what the feeder takes', () => {
    const shown = view('pet-feeder', read({}, { 'pet-feeder': ['feed'] }))
    expect(controls(shown)).toEqual([])
    expect(shown.feed).not.toBeNull()
  })
  const cancel: HeroModel['rows'][number]['controls'][number] = { kind: 'action', action: { id: 'feeder.cancel', label: tx('Cancel'), icon: 'square', call: { cap: 'pet-feeder', method: 'cancelFeed', args: {} }, emphasis: 'primary', confirm: null } }
  const hubFeeds: Partial<HeroModel> = { rows: [row('feeder', 'bone', [cancel])] }
  it('cancels while it dispenses, and dispenses nothing more', () => {
    const shown = view('pet-feeder', read({ feeding: true }))
    expect([shown.feed, shown.dispensing]).toEqual([null, true])
    expect(controls(shown)[0]).toBe('feeder.cancel')
  })
  it('dispenses as soon as the hub says so, which is not yet the feeder saying it', () => {
    for (const status of [read(), answer({ 'pet-feeder': null })]) {
      const shown = view('pet-feeder', status, {}, hubFeeds)
      expect([shown.headline, shown.feed, controls(shown)[0], shown.dispensing]).toEqual(['v2.devicePage.feeder.feeding', null, 'feeder.cancel', false])
    }
  })
  it('claims nothing before its first read, and keeps the hoppers and the last portions', () => {
    const cold = { lastFetchedAt: 0, foodLevel: null, bowlFood: null, volume: 0 }
    const shown = view('pet-feeder', read({ ...cold, isDualHopper: true, lastFeedGrams: null, lastFeedHopper1: 60, lastFeedHopper2: 30 }))
    expect([shown.headline, shown.note, shown.groups]).toEqual(['—', 'v2.devicePage.status.never', []])
    expect(controls(shown)).toEqual(['feeder.cancel', 'feeder.call'])
    expect(shown.feed).toMatchObject({ dual: true, portions: { hopper1: 60, hopper2: 30 }, last: '60 + 30 g', readAt: null })
    expect(view('pet-feeder', read(cold), { mayCommand: false }).groups).toEqual([])
  })
  it('weighs the bowl in the unit of the person', () => {
    expect(lines(view('pet-feeder', read({ bowlFood: 0.1 }), { units: { system: 'imperial', temperature: 'fahrenheit' } }))).toMatchObject({ bowl: '3.5 oz' })
  })
  it('an offline feeder does not repeat its last words', () => {
    const shown = view('pet-feeder', read({ powerSource: 'mains' }), {}, { state: 'offline' })
    expect([shown.headline, shown.subline, shown.note]).toEqual(['', '', null])
  })
  it('a fault is told and holds the food; the sentinel of no fault is none', () => {
    const faulty = view('pet-feeder', read({ error: 'Outlet blocked' }))
    expect([faulty.headline, faulty.problem, faulty.feed?.held]).toEqual(['v2.devicePage.feeder.fault', 'Outlet blocked', true])
    expect(faulty.held.has('feeder.call')).toBe(true)
    const healthy = view('pet-feeder', read({ error: 'no_error' }))
    expect([healthy.headline, healthy.problem, healthy.model.state]).toEqual(['v2.devicePage.feeder.ready', null, 'idle'])
  })
  it('two hoppers have a level each', () => {
    const shown = view('pet-feeder', read({ isDualHopper: true, food1: 70, food2: null, lastFeedGrams: null, lastFeedHopper1: 60 }))
    expect(shown.feed).toMatchObject({ dual: true, portions: { hopper1: 60, hopper2: 20 } })
    expect(lines(shown)).toMatchObject({ food1: '70%', food2: null, lastPortion: '60 + — g' })
  })
  it('a mains feeder names its battery as the backup', () => {
    expect(lines(view('pet-feeder', read({ powerSource: 'mains', batteryPower: 88 })))).toMatchObject({ backupBattery: '88%' })
  })
  it('keeps its other commands and invents no reading when its status was never read', () => {
    const shown = view('pet-feeder', answer({ 'pet-feeder': null }))
    expect(controls(shown)).toEqual(['feeder.cancel', 'feeder.call'])
    // One hopper or two is not known: no amount can be named.
    expect([shown.feed, shown.headline, shown.groups, shown.note]).toEqual([null, '—', [], 'v2.devicePage.status.unread'])
  })
  it('a person who may only look has its settings as values', () => {
    const shown = view('pet-feeder', read(), { mayCommand: false })
    expect([controls(shown), shown.feed]).toEqual([[], null])
    expect(lines(shown)).toMatchObject({ 'feeder.child-lock': 'v2.devicePage.off', 'feeder.volume': '4' })
  })
})

describe('the portion', () => {
  it('moves by the 5 g of the web card, and stops at both ends', () => {
    expect([portionStep(20, 1), portionStep(20, -1), portionStep(6, -1), portionStep(4, -1), portionStep(198, 1), portionStep(200, 1)]).toEqual([25, 15, 4, null, 200, null])
  })
})

describe('a phone', () => {
  const battery: HeroModel['facts'][number] = { id: 'battery', icon: 'battery', text: { en: 'Battery 82%', it: 'Batteria 82%' }, tone: 'success' }
  const phone = (part: Partial<HeroModel>): HeroModel => ({ ...model('personal-device'), role: 'phone', state: 'unknown', title: tx('—'), look: { ...model('sensor').look, icon: 'power' }, ...part })
  const word = (key: string): string => key
  it('says its battery, or that it is online, instead of a dash', () => {
    const shown = withPhoneWords(phone({ facts: [battery] }), word)
    expect([shown.title, shown.look.icon]).toEqual([battery.text, 'smartphone'])
    expect(withPhoneWords(phone({ facts: [] }), word).title.en).toBe('v2.common.online')
  })
  it('leaves an offline phone and every other kind as the hub says', () => {
    expect(withPhoneWords(phone({ state: 'offline', title: tx('Offline') }), word).title.en).toBe('Offline')
    const person = { ...phone({}), type: 'presence' }
    expect(withPhoneWords(person, word)).toBe(person)
  })
})

describe('a pet fountain', () => {
  it('has its water in millilitres, its pump and its cycle', () => {
    const shown = view('pet-fountain', answer({ 'pet-fountain': fountainStatus(NOW), 'pump-cycle': { enabled: true, onTime: 300, offTime: 900 } }))
    expect(shown.headline).toBe('v2.devicePage.fountain.running')
    expect(lines(shown)).toMatchObject({ waterLevel: '72%', waterVolume: '1,450 mL' })
    expect(shown.model.rows.flatMap((r) => r.controls)).toMatchObject([{ id: 'fountain.pump', on: true }, { id: 'pump-cycle.enabled', on: true }, { id: 'pump-cycle.run', value: 5 }, { id: 'pump-cycle.rest', value: 15 }])
  })
  it('has minutes to set only while the cycle is on', () => {
    for (const enabled of [false, null]) {
      const shown = view('pet-fountain', answer({ 'pet-fountain': fountainStatus(NOW), 'pump-cycle': { enabled, onTime: 0, offTime: 900 } }))
      expect(controls(shown)).toEqual(['fountain.pump', 'pump-cycle.enabled'])
    }
  })
  it('has no cycle without the capability, and an unknown pump is neither on nor off', () => {
    const shown = view('pet-fountain', answer({ 'pet-fountain': { ...fountainStatus(NOW), pumpRunning: null, waterLevel: null } }))
    expect(shown.headline).toBe('—')
    expect(shown.model.rows.flatMap((r) => r.controls)).toMatchObject([{ id: 'fountain.pump', on: null }])
    expect(lines(shown)).toMatchObject({ waterLevel: null })
  })
  it('an empty tank and little water are told', () => {
    expect(view('pet-fountain', answer({ 'pet-fountain': { ...fountainStatus(NOW), empty: true } })).headline).toBe('v2.devicePage.fountain.empty')
    expect(view('pet-fountain', answer({ 'pet-fountain': { ...fountainStatus(NOW), waterLevel: 8 } })).note).toBe('v2.devicePage.fountain.low')
  })
})

describe('a firmware update', () => {
  const read = (part: object = {}): StatusAnswer => answer({ update: { ...updateStatus, ...part } })
  it('has both versions, and installs with the hub question', () => {
    const shown = view('update', read())
    expect(shown.headline).toBe('v2.devicePage.update.available')
    expect(lines(shown)).toMatchObject({ installed: '1.4.0', available: '1.5.2' })
    expect(shown.model.rows[0]?.controls).toMatchObject([{ action: { id: 'update.install', confirm: 'install', call: { cap: 'update', method: 'installUpdate' } } }])
  })
  it('only an administrator installs, and only when there is something to install', () => {
    expect(controls(view('update', read(), { admin: false }))).toEqual([])
    expect(controls(view('update', read({ availableVersion: '1.4.0' })))).toEqual([])
    expect(controls(view('update', read({ inProgress: true })))).toEqual([])
  })
  it('has nothing to install where the capability says so: 0.0.0 is no firmware file', () => {
    const versions = [null, '0.0.0', '1.4.0', '1.5.2']
    for (const currentVersion of versions) {
      for (const availableVersion of versions) {
        const shown = view('update', read({ currentVersion, availableVersion }))
        const pending = hasFirmwareUpdate({ currentVersion, availableVersion })
        expect([controls(shown).length > 0, shown.headline === 'v2.devicePage.update.available'], `${currentVersion} > ${availableVersion}`).toEqual([pending, pending])
      }
    }
    expect(lines(view('update', read({ availableVersion: '0.0.0' })))).toMatchObject({ installed: '1.4.0', available: null })
  })
  it('unknown versions are not "up to date", and a step is said in words', () => {
    expect(view('update', read({ currentVersion: null, availableVersion: null })).headline).toBe('—')
    expect(lines(view('update', read({ inProgress: true, state: 'DELIVER_FIRMWARE_IMAGE' })))).toMatchObject({ step: 'v2.devicePage.update.step.sending' })
    expect(lines(view('update', read({ state: 'SOME_STEP' })))).toMatchObject({ step: 'Some step' })
  })
})

describe('an event source', () => {
  it('groups its events by part and marks the last one, which another part shares by token', () => {
    const shown = view('event-emitter', answer({ 'event-emitter': eventStatus(NOW) }))
    expect(shown.headline).toBe('Button 2 · Short press')
    expect(shown.since).toEqual({ at: NOW - 300_000, kind: 'changed' })
    expect(shown.groups.map((g) => [g.title, g.rows.map((r) => [r.label, r.at !== null])])).toEqual([
      ['Button 1', [['Short press', false], ['Long press', false]]],
      ['Button 2', [['Short press', true]]],
      ['v2.devicePage.values', [['v2.devicePage.events.count', false]]],
    ])
  })
  it('reads a status older than the vocabulary by its tokens, and says when nothing has fired', () => {
    const shown = view('event-emitter', answer({ 'event-emitter': { eventTypes: ['ring'], lastEvent: null, eventCountSinceStart: 0 } }))
    expect(shown.headline).toBe('v2.devicePage.events.none')
    expect(shown.groups[0]?.rows[0]?.label).toBe('ring')
  })
})

describe('which detail these kinds get', () => {
  const said: Partial<HeroModel> = { rows: [row('feeder', 'bone', [])] }
  const ask = (hero: HeroModel, webOnly: boolean | null | undefined) => detailKind({ knownType: hero.type, model: hero, failed: false, reachable: true, webOnly })
  it('is the app page, also with the hub row the page replaces', () => {
    for (const type of ['weather-station', 'pet-feeder', 'pet-fountain', 'update', 'event-emitter']) expect(nativePageCovers(model(type, said))).toBe(true)
  })
  it('a person or a phone keeps the web card when it has a position, or when that could not be read', () => {
    for (const type of ['presence', 'personal-device']) {
      expect([true, false, null, undefined].map((webOnly) => ask(model(type), webOnly))).toEqual(['web', 'native', 'web', 'pending'])
    }
  })
  it('a page draws its headline without the hub facts it replaces', () => {
    const shown = view('pet-fountain', answer({ 'pet-fountain': fountainStatus(NOW) }), {}, { facts: [{ id: 'level', icon: 'droplets', text: tx('Water 72%'), tone: 'primary' }] })
    expect(pageView(shown.model, 'en').subline).toBe('')
  })
})
