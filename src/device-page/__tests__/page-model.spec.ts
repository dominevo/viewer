/** Every part of the hub's model has one place on the page, and is said once. */
import { describe, expect, it } from 'vitest'
import type { HeroModel } from '@dominevo/types'
import { withUnit } from '../adjust-model.js'
import { linkedAction, pageView, type PageView } from '../page-model.js'
import { callWithValue } from '../hero-args.js'
import { fitsSegments, isStepped, levelText, pickerOptions } from '../adjust-model.js'
import { ageOf } from '../age.js'
import { automation, cover, failedAutomation, garage, heater, heatPump, humidifier, sensor, tx, unknownHeater, vacuum, waterHeater, named } from '../fixtures/device-models.js'

const valueNames = (view: PageView): readonly string[] => view.values.map((v) => ('text' in v.label ? v.label.text : v.label.key))

describe('pageView', () => {
  it('puts the state in the headline and the facts under it', () => {
    const view = pageView(waterHeater, 'it')
    expect(view.headline).toBe('48°')
    expect(view.subline).toBe('Riscalda fino a 55°')
    expect(view).toMatchObject({ tone: 'heat', lit: true, offline: false })
  })

  it('offers the power, and unknown stays unknown', () => {
    expect(pageView(heater, 'en').power?.on).toBe(true)
    expect(pageView(unknownHeater, 'en').power?.on).toBeNull()
  })

  it('takes a humidifier\'s and an automation\'s own switch as the power, and does not draw it twice', () => {
    const view = pageView(humidifier, 'en')
    expect(view.power?.id).toBe('humidifier.power')
    expect(view.adjustments.flatMap((b) => b.controls.map((c) => c.id))).toEqual(['humidifier.target', 'humidifier.mode'])
    expect(pageView(automation, 'en').power?.id).toBe('automation.enabled')
  })

  it('keeps every action of a row in one line, and the timer only as its button', () => {
    expect(pageView(cover, 'en').actions.map((r) => r.actions.map((a) => a.id))).toEqual([['cover.open', 'cover.stop', 'cover.close']])
    expect(pageView(heater, 'en')).toMatchObject({ timer: true, actions: [] })
  })

  it('hides what the session may not touch and keeps what it says', () => {
    const gated: HeroModel = { ...heatPump, gated: ['circuit', 'system-mode', 'own-power', 'timed-run'] }
    const view = pageView(gated, 'en')
    expect(view.adjustments.flatMap((b) => b.controls)).toEqual([])
    expect(view.adjustments[0]?.heading).toEqual({ label: { text: 'Circuit A' }, value: '35° (36°)' })
    expect(pageView({ ...heater, gated: ['own-power', 'timed-run'] }, 'en')).toMatchObject({ power: null, timer: false })
    expect(pageView({ ...cover, gated: ['cover'] }, 'en')).toMatchObject({ actions: [], adjustments: [] })
  })

  it('names the rows that repeat, their group and an unreported value', () => {
    const blocks = pageView(heatPump, 'en').adjustments
    expect(blocks.map((b) => b.heading?.value)).toEqual(['35° (36°)', '—', null, undefined])
    expect(blocks[3]?.group).toBe('System')
    expect(blocks[2]?.pills).toHaveLength(2)
  })

  it('says a sensor\'s first measurement large and the others once', () => {
    const view = pageView(sensor, 'en')
    expect(view.headline).toBe('19.5°C')
    expect(view.subline).toBe('Mild')
    // The hub's side tile and the measurement are one value.
    expect(valueNames(view)).toEqual(['Humidity', 'v2.devicePage.battery', 'v2.devicePage.link'])
  })

  it('an unmeasured or offline sensor claims no number', () => {
    const empty = sensor.measurements!.map((m) => ({ ...m, value: tx('—'), reading: null }))
    expect(pageView({ ...sensor, measurements: empty }, 'en').headline).toBe('—')
    const offline = pageView({ ...sensor, state: 'offline', title: tx('Offline'), measurements: empty }, 'en')
    expect(offline).toMatchObject({ headline: 'Offline', offline: true, lit: false })
  })

  it('does not repeat in the values what a control says, unless this person has no such control', () => {
    expect(valueNames(pageView(humidifier, 'en'))).toEqual([])
    expect(valueNames(pageView({ ...humidifier, gated: ['humidifier'] }, 'en'))).toEqual(['Target'])
  })

  it('does not repeat in the values what the consumption already says', () => {
    const twice: HeroModel = { ...heater, sideTiles: { left: [named('energy', { label: tx('Energy'), value: tx('42 kWh') })], right: [named('power', { label: tx('Power'), value: tx('1180 W') })] } }
    expect(valueNames(pageView(twice, 'en'))).toEqual([])
  })
})

describe('what a page must not lose', () => {
  it('a robot\'s own battery, once: from its fact, or from its badge when it has one', () => {
    const view = pageView(vacuum, 'it')
    expect(view.subline).toBe('Batteria 71% · 45%')
    expect(valueNames(view)).not.toContain('v2.devicePage.battery')
    const badged = pageView({ ...vacuum, badges: [{ id: 'battery', icon: 'battery', tone: 'success', value: 71, label: tx('Battery 71%') }] }, 'en')
    expect(badged.subline).toBe('45%')
    expect(valueNames(badged)).toContain('v2.devicePage.battery')
  })

  it('why an automation or a script failed, in the hub\'s words and without what is said already', () => {
    expect(pageView(failedAutomation, 'en')).toMatchObject({ headline: 'Failed', subline: '2 h ago', problem: 'The lamp did not answer · timeout' })
    expect(pageView(failedAutomation, 'it').problem).toBe('The lamp did not answer · timeout')
    const script: HeroModel = { ...failedAutomation, type: 'script', facts: [], rows: [{ ...failedAutomation.rows[0]!, id: 'script', status: tx('Failed · No such scene') }] }
    expect(pageView(script, 'en').problem).toBe('No such scene')
    // The hub knows no reason, or the device is not one that runs.
    expect(pageView({ ...script, rows: [{ ...script.rows[0]!, status: tx('Failed') }] }, 'en').problem).toBeNull()
    expect(pageView({ ...cover, rows: cover.rows.map((r) => ({ ...r, status: tx('Closed · 40%') })) }, 'en').problem).toBeNull()
  })

  it('a way in keeps its opening as a value and has no position to set', () => {
    const view = pageView(garage, 'en')
    expect(view.adjustments.flatMap((b) => b.controls.map((c) => c.id))).toEqual(['cover.tilt'])
    expect(valueNames(view)).toContain('Opening')
  })
})

describe('what is wrong, as a newer hub states it', () => {
  const NOW = 1_800_000_000_000
  const fault = (label: string, extra: object = {}): object => ({ code: 'E1', label: tx(label, `${label} it`), severity: 'error', ...extra })
  const offline: HeroModel = { ...cover, state: 'offline', title: tx('Offline', 'Non raggiungibile') }

  it('the faults are the problem line, in the person\'s language and once each', () => {
    const model: HeroModel = Object.assign({}, cover, { faults: [fault('Motor blocked', { since: NOW }), fault('Low battery'), fault('Low battery')] })
    expect(pageView(model, 'en').problem).toBe('Motor blocked · Low battery')
    expect(pageView(model, 'it').problem).toBe('Motor blocked it · Low battery it')
  })

  it('a fault the headline already says is not said again', () => {
    const model: HeroModel = { ...cover, title: tx('Motor blocked'), ...{ faults: [{ code: null, label: tx('Motor blocked'), severity: 'error' }] } }
    expect(pageView(model, 'en').problem).toBeNull()
  })

  it('offline says since when, only when the hub knows it', () => {
    expect(pageView({ ...offline, ...{ offlineSince: NOW } }, 'en').headlineSince).toEqual({ at: NOW, kind: 'changed' })
    expect(pageView(offline, 'en').headlineSince).toBeNull()
    expect(pageView({ ...cover, ...{ offlineSince: NOW } }, 'en').headlineSince).toBeNull()
  })

  it('a hub without the fields, one with no faults and an unreadable answer say nothing', () => {
    expect(pageView(cover, 'en').problem).toBeNull()
    for (const faults of [[], 'broken', [null, { label: 'Motor' }, {}]]) expect(pageView(Object.assign({}, cover, { faults }), 'en').problem).toBeNull()
    expect(pageView(Object.assign({}, offline, { offlineSince: 'yesterday' }), 'en').headlineSince).toBeNull()
  })
})

describe('linkedAction', () => {
  it('finds the door a link asks for, and nothing for a session that may not move it', () => {
    expect(linkedAction(cover, 'garage-open')?.id).toBe('cover.open')
    expect(linkedAction(cover, 'garage-close')?.id).toBe('cover.close')
    expect(linkedAction(cover, 'siren')).toBeNull()
    expect(linkedAction(heater, 'garage-open')).toBeNull()
    expect(linkedAction({ ...cover, gated: ['cover'] }, 'garage-open')).toBeNull()
  })
})

describe('callWithValue', () => {
  it('keeps the model\'s own arguments and reaches into a nested one', () => {
    const call = { cap: 'control', method: 'setValue', args: { control: { kind: 'numeric' } } }
    expect(callWithValue({ call, valueArg: 'control.value' }, 4).args).toEqual({ control: { kind: 'numeric', value: 4 } })
    expect(call.args).toEqual({ control: { kind: 'numeric' } })
    expect(callWithValue({ call: { ...call, args: { id: 'a' } }, valueArg: 'mode' }, 'eco').args).toEqual({ id: 'a', mode: 'eco' })
  })
})

describe('how an adjustment is drawn', () => {
  it('a temperature in steps, any other level on a slider', () => {
    expect(isStepped({ unit: '°', max: 30 })).toBe(true)
    expect(isStepped({ unit: '%', max: 100 })).toBe(false)
    expect(isStepped({ unit: '', max: Number.MAX_SAFE_INTEGER })).toBe(true)
  })

  it('an unreported level is a dash, and a number follows the language', () => {
    expect(levelText(null, '%', 'it')).toBe('—')
    expect(levelText(19.5, '°', 'it')).toBe('19,5°')
    expect(withUnit('8', 'W')).toBe('8 W')
    expect(withUnit('8', null)).toBe('8')
  })

  it('few short choices are segments, a long list is not; a repeated option is one', () => {
    const suction = vacuum.rows[1]!.controls[0]!
    if (suction.kind !== 'picker') throw new Error('not a picker')
    const options = pickerOptions(suction, 'en')
    expect(options.at(-1)).toEqual({ value: 'custom_mode', label: 'Custom mode' })
    expect(fitsSegments(options)).toBe(false)
    expect(fitsSegments(options.slice(0, 3))).toBe(true)
    expect(fitsSegments([])).toBe(false)
    expect(pickerOptions({ ...suction, options: ['a', 'a'] }, 'en')).toHaveLength(1)
  })

  it('an age is the coarsest unit that says it', () => {
    expect(ageOf(0, 59_000)).toEqual({ unit: 'now', count: 0 })
    expect(ageOf(0, 12 * 60_000)).toEqual({ unit: 'minutes', count: 12 })
    expect(ageOf(0, 49 * 3_600_000)).toEqual({ unit: 'days', count: 2 })
  })
})
