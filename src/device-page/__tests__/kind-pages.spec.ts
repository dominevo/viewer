/** Light, lock, control, fan and siren on the app's own page: what the hub states is drawn, nothing is lost or guessed (planning#1422). */
import { describe, expect, it } from 'vitest'
import type { HeroModel } from '@dominevo/types'
import { DEFAULT_UNITS, readUnitPreference, type UnitPreference } from '../../account/use-unit-preference.js'
import { refusalOf } from '../../data/command-refusal.js'
import { commandRule } from '../command-safety.js'
import { kindSample, kindSamples, type KindSample } from '../fixtures/kind-models.js'
import { callWithValue } from '../hero-args.js'
import { nativePageCovers } from '../native-page.js'
import { asReported, settingReading, withPageParts } from '../page-compose.js'
import { pageView, type PageView } from '../page-model.js'

const sample = (name: KindSample): HeroModel => kindSample(name)
const [lamp, lampWhite, lampOff, lampUnknown, lampGated] = [sample('lamp'), sample('lampWhite'), sample('lampOff'), sample('lampUnknown'), sample('lampGated')]
const [lock, lockedOpenDoor, lockOpenDoor, lockSaysOpen] = [sample('lock'), sample('lockedOpenDoor'), sample('lockOpenDoor'), sample('lockSaysOpen')]
const [lockJammed, lockMoving, lockUnknown, lockGated] = [sample('lockJammed'), sample('lockMoving'), sample('lockUnknown'), sample('lockGated')]
const [number, temperature, select, text] = [sample('number'), sample('temperature'), sample('select'), sample('text')]
const [fan, fanOneSwitch, fanOff, fanUnknown, fanGated] = [sample('fan'), sample('fanOneSwitch'), sample('fanOff'), sample('fanUnknown'), sample('fanGated')]
const [siren, sirenSounding, sirenUnknown, sirenGated] = [sample('siren'), sample('sirenSounding'), sample('sirenUnknown'), sample('sirenGated')]

const word = (key: string): string => key
const view = (model: HeroModel, units: UnitPreference = DEFAULT_UNITS): PageView => pageView(withPageParts(model, word, units), 'en', word)
const valueKeys = (model: HeroModel): readonly string[] => view(model).values.map((v) => ('text' in v.label ? v.label.text : v.label.key))
const withPart = (model: HeroModel, page: unknown): HeroModel => Object.assign({}, model, { page })
const actionIds = (model: HeroModel): readonly string[] => view(model).actions.flatMap((r) => r.actions.map((a) => a.id))
const controlIds = (model: HeroModel): readonly string[] => view(model).adjustments.flatMap((b) => b.controls.map((c) => c.id))
const control = (model: HeroModel, id: string) => {
  const found = view(model).adjustments.flatMap((b) => b.controls).find((c) => c.id === id)
  if (found === undefined) throw new Error(`no control ${id}`)
  return found
}

describe('which hub gives these pages', () => {
  it('every state is drawn here from a hub that sends the part, and by the web card from one that does not', () => {
    for (const [name, model] of kindSamples()) {
      expect(nativePageCovers(model), name).toBe(true)
      const older = withPart(model, undefined)
      expect(nativePageCovers(older), `${name}, older hub`).toBe(false)
      const broken: HeroModel = withPart(model, { light: 1, lock: [], control: 'x', fan: {}, siren: null })
      expect(nativePageCovers(broken), `${name}, unreadable`).toBe(false)
    }
  })

  it('a date control keeps the web card, which has its editor', () => {
    const dated: HeroModel = withPart(text, { control: { reads: null, precision: null, dateTime: { shape: 'date' } } })
    expect(nativePageCovers(dated)).toBe(false)
  })
})

describe('a light', () => {
  it('has its level, any white and the colours, in place of the preset words', () => {
    expect(controlIds(lamp)).toEqual(['brightness.level', 'color.white'])
    expect(actionIds(lamp)).toEqual([])
    expect(control(lamp, 'brightness.level')).toMatchObject({ min: 1 })
    expect(view(lamp).swatches.map((s) => s.selected)).toContain(true)
    expect(view(lampWhite).swatches.map((s) => s.selected)).not.toContain(true)
  })

  it('sends the white it shows in kelvin as the lamp takes it', () => {
    const white = control(lamp, 'color.white')
    if (!('valueArg' in white)) throw new Error('no value')
    expect(callWithValue(white, 4000).args).toEqual({ color: { mode: 'mired', colorTemperature: 250 } })
  })

  it('holds colours and white while it is off, never its level; an unknown lamp holds nothing', () => {
    expect([...view(lampOff).held]).toEqual(['color.white', 'color.swatch'])
    expect([...view(lampUnknown).held]).toEqual([])
    expect(view(lampGated)).toMatchObject({ swatches: [], adjustments: [] })
  })
})

describe('a lamp and a fan are what their switch says', () => {
  it.each([['lamp', 'v2.devicePage.on', true], ['lampOff', 'v2.devicePage.off', false], ['fan', 'v2.devicePage.on', true], ['fanOff', 'v2.devicePage.off', false], ['fanUnknown', '—', false]] as const)('%s', (name, headline, lit) => {
    expect(view(sample(name))).toMatchObject({ headline, lit, subline: '' })
  })
})

describe('what the screenshots showed', () => {
  it('a fan or a lamp that is off, or that has not said, has no colour of its own', () => {
    expect([fanOff, fanUnknown, lampOff, lampUnknown].map((m) => view(m).tone)).toEqual(['muted', 'muted', 'muted', 'muted'])
    expect(view(fan).tone).not.toBe('muted')
  })

  it('the battery of a lock is said once, with its voltage', () => {
    const rows = view(lockUnknown).values.filter((v) => ('text' in v.label ? v.label.text === 'Battery' : v.label.key === 'v2.devicePage.battery'))
    expect(rows.map((r) => r.value)).toEqual(['64% · 5.6 V'])
  })
})

describe('what the hub sends for these pages', () => {
  it('a siren has its own icon, and alarms while it sounds', () => {
    expect(view(siren)).toMatchObject({ icon: 'siren', tone: 'muted' })
    expect(view(sirenSounding)).toMatchObject({ icon: 'siren', tone: 'danger', lit: true })
  })

  it('a bolt that opens shows the open padlock, one that closes the closed one', () => {
    expect(view(lockMoving).icon).toBe('lock-open')
    expect(view(sample('lockClosing')).icon).toBe('lock')
  })
})

describe('a lock', () => {
  it('asks before anything that opens, and locks at once', () => {
    for (const method of ['unlock', 'open', 'something-new']) expect(commandRule({ type: 'lock', role: null }, { cap: 'lock-control', method }), method).toBe('ask')
    expect(commandRule({ type: 'lock', role: null }, { cap: 'lock-control', method: 'lock' })).toBe('run')
  })

  it('offers its latch in every state but jammed, once', () => {
    expect(actionIds(lock)).toEqual(['lock.unlock', 'lock.open'])
    expect(actionIds(lockMoving)).toEqual(['lock.open'])
    expect(actionIds(lockUnknown)).toEqual(['lock.lock', 'lock.unlock', 'lock.open'])
    expect(actionIds(lockJammed)).toEqual(['lock.lock', 'lock.unlock'])
    expect(view(lockJammed).actions[0]?.actions[0]?.label.en).toBe('v2.devicePage.lock.retry')
    expect(view(lockUnknown).actions[0]?.actions[0]?.label.en).toBe('Lock')
    expect(actionIds(lockGated)).toEqual([])
  })

  it('waits for a closed door, says so, and says how the door is', () => {
    expect(view(lockOpenDoor)).toMatchObject({ note: { key: 'v2.devicePage.lock.closeDoorFirst' } })
    expect([...view(lockOpenDoor).held]).toEqual(['lock.lock'])
    // The lock's own word for it: the bolt is drawn, and waits.
    expect(actionIds(lockSaysOpen)).toEqual(['lock.lock', 'lock.open'])
    expect(view(lockSaysOpen)).toMatchObject({ note: { key: 'v2.devicePage.lock.closeDoorFirst' } })
    expect([...view(lockSaysOpen).held]).toEqual(['lock.lock'])
    for (const name of ['lockJammedOpenDoor', 'lockUnknownOpenDoor'] as const) {
      expect(view(sample(name)), name).toMatchObject({ note: { key: 'v2.devicePage.lock.closeDoorFirst' } })
      expect([...view(sample(name)).held], name).toEqual(['lock.lock'])
    }
    for (const model of [lock, lockedOpenDoor, lockMoving, lockUnknown, lockJammed, lockGated]) expect(view(model).note).toBeNull()
    expect(view(lockOpenDoor).values).toContainEqual({ key: 'door', label: { text: 'Sample contact' }, value: 'devices.open', at: null })
    expect(view(lockUnknown).values).toContainEqual({ key: 'door', label: { text: 'Sample contact' }, value: null, at: null })
  })
})

describe('nothing is said twice', () => {
  it('a lock says its state and its age in the headline alone', () => {
    expect(valueKeys(lock)).toEqual(['Sample contact', 'v2.devicePage.battery'])
    expect(view(lock).values).toContainEqual({ key: 'battery', label: { key: 'v2.devicePage.battery' }, value: '64% · 5.6 V', at: null })
  })
  it('a fan with a switch for each axis has no other for both', () => {
    expect(controlIds(fan)).not.toContain('fan.oscillating')
    expect(controlIds(fanOneSwitch)).toContain('fan.oscillating')
    for (const model of [fan, fanOneSwitch]) expect(valueKeys(model)).toEqual(['Temperature', 'v2.devicePage.measure.humidity'])
  })
  it('a lamp says its level at its slider', () => expect(valueKeys(lamp)).toEqual([]))
})

describe('the reading of a setting', () => {
  const fahrenheit: UnitPreference = { system: 'metric', temperature: 'fahrenheit' }
  it('has its unit and the decimals chosen for the device', () => {
    expect(view(number).headline).toBe('45%')
    expect(view(temperature).headline).toBe('21°C')
    expect(view(select).headline).toBe('Eco')
  })
  it('follows the units of the person, its limits and its step too', () => {
    expect(view(temperature, fahrenheit).headline).toBe('71°F')
    const shown = view(temperature, fahrenheit).adjustments[0]?.controls[0]
    expect(shown).toMatchObject({ unit: '°F', value: 70.628, min: 41, max: 86, step: 0.9 })
    expect(view(number, fahrenheit).headline).toBe('45%')
  })
  it('is sent in the unit of the device', () => {
    const reading = settingReading(temperature, fahrenheit)
    expect(asReported(reading, 'control.value', 68)).toBe(20)
    expect(asReported(reading, 'another', 68)).toBe(68)
    expect(asReported(null, 'control.value', 68)).toBe(68)
  })
  it('is a dash when it is empty, never nothing', () => {
    for (const name of ['textEmpty', 'selectEmpty'] as const) expect(view(sample(name)).headline, name).toBe('—')
  })
  it('the account row is read as the hub keeps it, and anything else reads in the default units', () => {
    expect(readUnitPreference({ rows: [{ namespace: 'admin.units', value: fahrenheit }] })).toEqual(fahrenheit)
    for (const answer of [undefined, { rows: [] }, { rows: [{ namespace: 'admin.units', value: { temperature: 'x' } }] }]) expect(readUnitPreference(answer)).toEqual(DEFAULT_UNITS)
  })
})

describe('a control', () => {
  it('sets a number in its unit, a choice and a text, and says since when', () => {
    expect(control(number, 'control.value')).toMatchObject({ kind: 'slider', unit: '%' })
    expect(control(select, 'control.value')).toMatchObject({ kind: 'picker' })
    expect(control(text, 'control.value')).toMatchObject({ kind: 'text' })
    expect(view(number).headlineSince).toMatchObject({ kind: 'changed' })
  })
})

describe('a fan', () => {
  it('has speed, mode, direction, saved presets and each axis with the angles the hub offers', () => {
    expect(controlIds(fan)).toEqual(['fan.speed', 'fan.preset', 'fan.direction'])
    expect(actionIds(fan)).toEqual(['fan-saved.night'])
    expect(view(fan).axes.map((a) => a.axis)).toEqual(['horizontal', 'vertical'])
    expect(control(fan, 'fan.direction')).toMatchObject({ optionLabels: { forward: { en: 'v2.devicePage.fan.forward' } } })
  })

  it('holds them while it is off, and draws none for a person without the right', () => {
    expect([...view(fanOff).held]).toEqual(['fan.speed', 'fan.preset', 'fan.direction', 'fan-saved.night', 'fan.axis'])
    expect([...view(fanUnknown).held]).toEqual([])
    expect(view(fanGated)).toMatchObject({ axes: [], actions: [], adjustments: [], power: null })
  })

  it('a refusal the hub answers is a failure with its reason, never a code of the hub alone when it has words', () => {
    // The keys stand for the words.
    const t = word
    expect(refusalOf({ status: 'refused', reason: 'x', detail: 'The angle is out of range' }, t)).toBe('The angle is out of range')
    expect(refusalOf({ accepted: false, reason: 'x', message: 'It is running' }, t)).toBe('It is running')
    expect(refusalOf({ status: 'refused', reason: 'no-axis' }, t)).toBe('no-axis')
    expect(refusalOf({ status: 'refused' }, t)).toBe('v2.commandError.refused')
    expect(refusalOf({ status: 'partial', fields: [{ field: 'speed', outcome: 'applied' }, { field: 'oscillationAxes.horizontal.angle', outcome: 'failed', message: 'no answer' }] }, t)).toBe('v2.devicePage.fan.oscillation: no answer')
    expect(refusalOf({ status: 'partial', fields: [{ field: 'someNewField', outcome: 'failed', message: 'no answer' }] }, t)).toBe('no answer')
    expect(refusalOf({ status: 'partial', fields: [{ field: 'someNewField', outcome: 'not-run' }] }, t)).toBe('v2.commandError.refused')
    for (const fine of [undefined, null, {}, { status: 'applied' }, { accepted: true }, { status: 'applied', fields: [] }]) expect(refusalOf(fine, t)).toBeNull()
  })
})

describe('a siren', () => {
  it('sounds by its own button, never by a power switch, and an unknown one can always be stopped', () => {
    expect(view(siren)).toMatchObject({ power: null, headline: 'Silent', siren: { offered: ['siren.sound'] } })
    expect(view(sirenSounding)).toMatchObject({ headline: 'Sounding', siren: { offered: ['siren.stop'] } })
    expect(view(sirenUnknown)).toMatchObject({ siren: { offered: ['siren.sound', 'siren.stop'] } })
    expect(view(sirenGated).siren).toBeNull()
  })

  it('asks before it sounds, a timer included, and stops at once', () => {
    expect(commandRule({ type: 'siren', role: null }, { cap: 'siren', method: 'trigger' })).toBe('ask')
    expect(commandRule({ type: 'siren', role: null }, { cap: 'siren', method: 'stop' })).toBe('run')
    expect(commandRule({ type: 'switch', role: 'siren' }, { cap: 'timed-run', method: 'runFor' })).toBe('ask')
  })
})
