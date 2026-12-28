/** A vehicle, a generic device and a switch of a role this app does not list, on the app's own page (planning#1422). */
import type { HeroModel } from '@dominevo/types'
import { describe, expect, it } from 'vitest'

import { parseHeroModel } from '../../hero/hero-parse.js'
import { commandRule } from '../command-safety.js'
import { modelOf, row, tx } from '../fixtures/device-models.js'
import { kindSample, statusSamples } from '../fixtures/kind-models.js'
import { vehicleStatus } from '../fixtures/status-answers.js'
import type { StatusAnswer } from '../kind-status.js'
import { kindView, type KindContext, type KindView } from '../kind-view.js'
import { detailKind, nativePageCovers, webOnlyCaps } from '../native-page.js'
import { pageView } from '../page-model.js'

const NOW = 1_800_000_000_000
const context: KindContext = { word: (key) => key.replace('v2.devicePage.', ''), language: 'en', units: { system: 'metric', temperature: 'celsius' }, now: NOW, mayCommand: true, admin: false }
function sample(name: string): HeroModel {
  const model = statusSamples().get(name)
  if (model === undefined) throw new Error(`no sample ${name}`)
  return model
}
const answer = (part: object = {}): StatusAnswer => ({ status: { vehicle: { ...vehicleStatus(NOW), ...part } }, methods: new Map([['vehicle', null]]) })
function car(read: StatusAnswer | null | undefined, more: Partial<KindContext> = {}, model: HeroModel = sample('vehicle')): KindView {
  const shown = kindView(model, read, { ...context, ...more })
  if (shown === null) throw new Error('no view')
  return shown
}
const lines = (shown: KindView): readonly (readonly [string, string | null])[] => shown.groups.flatMap((g) => g.rows.map((r) => [r.label, r.value] as const))
const ask = (model: HeroModel, webOnly: boolean | null | undefined, reachable = true) => detailKind({ knownType: model.type, model, failed: false, reachable, webOnly })

describe('a vehicle', () => {
  it('says its range large, and what it reports of itself by the hub\'s names', () => {
    const shown = car(answer())
    expect([shown.headline, shown.subline, shown.since]).toEqual(['318 km', 'Range', { at: NOW - 25 * 60_000, kind: 'updated' }])
    expect(lines(shown)).toEqual([['Engine on', 'charts.no'], ['Trunk open', 'charts.yes'], ['Hood open', null], ['12 V battery', '81%']])
    expect(lines(car(answer(), { language: 'it' })).map(([label]) => label)).not.toContain('Engine on')
  })
  it('counts in miles for who does', () => {
    expect(car(answer(), { units: { system: 'imperial', temperature: 'celsius' } }).headline).toBe('198 mi')
  })
  it('never takes what it does not know for off, closed or zero', () => {
    const shown = car(answer({ range: null, engineOn: null, trunkOpen: null, auxBatteryLevel: null, reportedAt: null }))
    expect([shown.headline, shown.since]).toEqual(['—', null])
    expect(lines(shown).map(([, value]) => value)).toEqual([null, null, null, null])
    expect(car(answer({ range: 0 })).headline).toBe('0 km')
  })
  it('tells unread, unreachable and still read apart', () => {
    expect([car(null).note, car(null).groups]).toEqual(['status.unread', []])
    expect(car(undefined).note).toBeNull()
    expect(car({ status: { vehicle: 'broken' }, methods: new Map([['vehicle', null]]) }).note).toBe('status.unread')
    const off = car(answer(), {}, sample('vehicleOffline'))
    expect([off.headline, off.note, off.since]).toEqual(['', null, null])
    expect(pageView(off.model, 'en').offline).toBe(true)
  })
  it('keeps what the hub\'s model carries: its consumables, its rows and its facts', () => {
    const model: HeroModel = { ...sample('vehicle'), rows: [row('lock', 'lock', [])], facts: [{ id: 'battery', icon: 'battery', text: tx('Battery 58%'), tone: 'muted' }] }
    const shown = car(answer(), {}, model).model
    expect(shown.consumables?.items).toHaveLength(1)
    expect([shown.rows.map((r) => r.id), shown.facts.length, shown.look.icon]).toEqual([['lock'], 1, 'car'])
  })
  it('offers no refresh: its web card has none, and it costs the car\'s quota', () => {
    const page = pageView(car(answer()).model, 'en')
    expect([page.actions, page.adjustments, page.power]).toEqual([[], [], null])
  })
  it('asks before it is unlocked or opened, whatever it is opened by', () => {
    for (const device of [{ type: 'vehicle' }, { type: 'lock', role: 'lock-vehicle' }]) {
      for (const method of ['unlock', 'open']) expect(commandRule(device, { cap: 'lock-control', method })).toBe('ask')
      expect(commandRule(device, { cap: 'lock-control', method: 'lock' })).toBe('run')
    }
    expect(['open', 'close', 'setPosition', 'stop'].map((method) => commandRule({ type: 'vehicle' }, { cap: 'cover', method }))).toEqual(['ask', 'ask', 'never', 'run'])
  })
})

describe('a generic device', () => {
  it('is drawn with all its web card has', () => {
    const model = sample('generic')
    expect(nativePageCovers(model)).toBe(true)
    const page = pageView(model, 'en')
    expect(page.power?.on).toBe(true)
    expect(page.timer).toBe(true)
    expect(JSON.stringify(page.values)).toContain('58%')
    expect(JSON.stringify(page.values)).toContain('21.4')
  })
  it('says since when it is on, never as the time of a reading', () => {
    expect(pageView(sample('generic'), 'en')).toMatchObject({ headline: '21.4°', headlineSince: null })
    expect(pageView(sample('genericGated'), 'en')).toMatchObject({ headline: 'On', headlineSince: { at: expect.any(Number), kind: 'changed' } })
    const older = parseHeroModel(Object.assign({}, sample('genericGated'), { provenance: undefined }))
    expect(older === null ? null : pageView(older, 'en')).toMatchObject({ headline: 'On', headlineSince: null })
  })
  it('says whether its switch is on when its headline is a reading', () => {
    const values = (name: string): readonly string[] => pageView(sample(name), 'en').values.map((v) => v.key)
    expect(values('generic')).toContain('switch')
    expect(values('genericGated')).not.toContain('switch')
    expect(values('genericOffline')).not.toContain('switch')
  })
  it('says once that its contact is open', () => {
    for (const name of ['genericDoor', 'genericContact']) expect(pageView(sample(name), 'en').values.filter((v) => v.value === 'Open'), name).toHaveLength(1)
  })
  it('sends nothing its web card would not: no restart', () => {
    const model = sample('generic')
    expect(JSON.stringify(model)).toContain('switch.power-cycle')
    expect(pageView(model, 'en').actions).toEqual([])
  })
  it('claims nothing it was not told, and takes no command from who may give none', () => {
    const bare = pageView(sample('genericBare'), 'en')
    expect([bare.headline, bare.power, bare.offline]).toEqual(['—', null, false])
    expect(pageView(sample('genericOffline'), 'en').offline).toBe(true)
    expect(pageView(sample('genericGated'), 'en')).toMatchObject({ power: null, timer: false })
  })
  it('keeps the web card for a row the page cannot draw, and when it sends infrared', () => {
    expect(nativePageCovers({ ...sample('generic'), rows: [row('where', 'bell', [])] })).toBe(false)
    expect(nativePageCovers({ ...sample('genericBare'), role: 'ir-transmitter' })).toBe(false)
  })
})

describe('what only the web card has', () => {
  it('is asked of a vehicle and a generic device before their page is drawn', () => {
    for (const name of ['vehicle', 'generic']) {
      expect([true, false, null, undefined].map((webOnly) => ask(sample(name), webOnly))).toEqual(['web', 'native', 'web', 'pending'])
      expect(ask(sample(name), undefined, false)).toBe('web')
    }
  })
  it('is the map of a position, and the learning of an infrared sender', () => {
    expect([...webOnlyCaps('vehicle')]).toEqual(['location'])
    expect([...webOnlyCaps('generic')]).toEqual(['location', 'ir-transmitter'])
    expect([...webOnlyCaps('cover')]).toEqual([])
  })
  it('does not make the page flash the web card before the model is there', () => {
    for (const knownType of ['vehicle', 'generic']) expect(detailKind({ knownType, model: undefined, failed: false, reachable: true })).toBe('pending')
  })
})

describe('a switch of another role', () => {
  it('is the plug its web card draws', () => {
    for (const model of [kindSample('plugNewRole'), kindSample('floodlight')]) expect(nativePageCovers(model), model.role ?? '').toBe(true)
    const page = pageView(kindSample('plugNewRole'), 'en')
    expect([page.power?.on, page.timer, page.actions.flatMap((r) => r.actions.map((a) => a.id))]).toEqual([true, true, ['switch.power-cycle']])
    expect(pageView(kindSample('floodlight'), 'en').actions).toEqual([])
  })
  it('keeps the web card when a newer hub draws that role as something else', () => {
    const model = kindSample('plugNewRole')
    expect(nativePageCovers({ ...model, scene: { ...model.scene, id: 'fan' } })).toBe(false)
  })
  it('keeps the web card when the hub does not say whether it restarts', () => {
    expect(nativePageCovers(Object.assign({}, kindSample('plugNewRole'), { page: undefined }))).toBe(false)
    expect(nativePageCovers(modelOf(1, 'switch', 'x', ['plug', 'primary'], 'on', tx('On'), { role: 'pump' }))).toBe(false)
  })
})
