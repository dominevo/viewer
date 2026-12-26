/** Light, lock, control, fan and siren on the app's own page: what the hub states is drawn, nothing is lost or guessed (planning#1422). */
import { describe, expect, it } from 'vitest'
import type { HeroModel } from '@dominevo/types'
import { refusalOf } from '../../data/command-refusal.js'
import { commandRule } from '../command-safety.js'
import { KIND_SAMPLES } from '../fixtures/kind-models.js'
import { callWithValue } from '../hero-args.js'
import { nativePageCovers } from '../native-page.js'
import { withPageParts } from '../page-compose.js'
import { pageView, type PageView } from '../page-model.js'

const { lamp, lampOff, lampUnknown, lampGated, lock, lockOpenDoor, lockJammed, lockMoving, lockUnknown, lockGated, number, select, text, fan, fanOff, fanGated, siren, sirenSounding, sirenUnknown, sirenGated } = KIND_SAMPLES

const word = (key: string): string => key
const view = (model: HeroModel): PageView => pageView(withPageParts(model, word), 'en')
const actionIds = (model: HeroModel): readonly string[] => view(model).actions.flatMap((r) => r.actions.map((a) => a.id))
const controlIds = (model: HeroModel): readonly string[] => view(model).adjustments.flatMap((b) => b.controls.map((c) => c.id))
const control = (model: HeroModel, id: string) => {
  const found = view(model).adjustments.flatMap((b) => b.controls).find((c) => c.id === id)
  if (found === undefined) throw new Error(`no control ${id}`)
  return found
}

describe('which hub gives these pages', () => {
  it('every state is drawn here from a hub that sends the part, and by the web card from one that does not', () => {
    for (const [name, model] of Object.entries(KIND_SAMPLES)) {
      expect(nativePageCovers(model), name).toBe(true)
      const { page: _page, ...older } = model
      expect(nativePageCovers(older), `${name}, older hub`).toBe(false)
      const broken: HeroModel = Object.assign({}, model, { page: { light: 1, lock: [], control: 'x', fan: {}, siren: null } })
      expect(nativePageCovers(broken), `${name}, unreadable`).toBe(false)
    }
  })

  it('a date control keeps the web card, which has its editor', () => {
    const dated: HeroModel = Object.assign({}, text, { page: { control: { unit: null, precision: null, dateTime: { shape: 'date' } } } })
    expect(nativePageCovers(dated)).toBe(false)
  })
})

describe('a light', () => {
  it('has its level, any white and the colours, in place of the preset words', () => {
    expect(controlIds(lamp)).toEqual(['brightness.level', 'color.white'])
    expect(actionIds(lamp)).toEqual([])
    expect(control(lamp, 'brightness.level')).toMatchObject({ min: 1 })
    expect(view(lamp).swatches.map((s) => s.selected)).toEqual([true, false, false, false])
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

describe('a lock', () => {
  it('asks before anything that opens, and locks at once', () => {
    for (const method of ['unlock', 'open', 'something-new']) expect(commandRule(null, { cap: 'lock-control', method }), method).toBe('ask')
    expect(commandRule(null, { cap: 'lock-control', method: 'lock' })).toBe('run')
  })

  it('offers its latch in every state but jammed, once', () => {
    expect(actionIds(lock)).toEqual(['lock.unlock', 'lock.open'])
    expect(actionIds(lockMoving)).toEqual(['lock.open'])
    expect(actionIds(lockUnknown)).toEqual(['lock.lock', 'lock.unlock', 'lock.open'])
    expect(actionIds(lockJammed)).toEqual(['lock.unlock', 'lock.lock'])
    expect(actionIds(lockGated)).toEqual([])
  })

  it('waits for a closed door, says so, and says how the door is', () => {
    expect(view(lockOpenDoor)).toMatchObject({ note: 'v2.devicePage.lock.closeDoorFirst' })
    expect([...view(lockOpenDoor).held]).toEqual(['lock.lock'])
    expect(view(lock).note).toBeNull()
    expect(view(lockOpenDoor).values).toContainEqual({ key: 'door', label: { text: 'Sample door' }, value: 'devices.open', at: null })
    expect(view(lockUnknown).values).toContainEqual({ key: 'door', label: { text: 'Sample door' }, value: null, at: null })
  })
})

describe('a control', () => {
  it('sets a number in its unit, a choice and a text, and says since when', () => {
    expect(control(number, 'control.value')).toMatchObject({ kind: 'slider', unit: 'bar' })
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
    expect([...view(fanOff).held]).toEqual(['fan.speed', 'fan.preset', 'fan.direction', 'fan.axis'])
    expect(view(fanGated)).toMatchObject({ axes: [], actions: [], adjustments: [], power: null })
  })

  it('a refusal the hub answers is a failure with its reason', () => {
    expect(refusalOf({ status: 'refused', reason: 'x', detail: 'The angle is out of range' })).toBe('The angle is out of range')
    expect(refusalOf({ status: 'partial', fields: [{ field: 'speed', outcome: 'applied' }, { field: 'direction', outcome: 'failed', message: 'no answer' }] })).toBe('direction: no answer')
    for (const fine of [undefined, null, {}, { status: 'applied' }, { status: 'applied', fields: [] }]) expect(refusalOf(fine)).toBeNull()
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
    expect(commandRule(null, { cap: 'siren', method: 'trigger' })).toBe('ask')
    expect(commandRule(null, { cap: 'siren', method: 'stop' })).toBe('run')
    expect(commandRule('siren', { cap: 'timed-run', method: 'runFor' })).toBe('ask')
  })
})
