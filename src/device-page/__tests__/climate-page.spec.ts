/** A thermostat on the app's own page: its dial, its modes and what is held, from the hub's own samples (planning#1422, #1639). */
import { describe, expect, it } from 'vitest'
import type { HeroModel } from '@dominevo/types'

import { arcPath, bandWith, dialDrawing, handleUnder, pointAt, valueUnder } from '../../components/ui/climate-dial-model.js'
import { kindSample, type KindSample } from '../fixtures/kind-models.js'
import { nativePageCovers } from '../native-page.js'
import { withPageParts } from '../page-compose.js'
import { BAND_ID } from '../climate-part.js'
import { pageView, type PageView } from '../page-model.js'

const word = (key: string): string => key
const view = (name: KindSample): PageView => pageView(withPageParts(kindSample(name), word), 'en', word)
const ids = (page: PageView): readonly string[] => page.adjustments.flatMap((b) => b.controls.map((c) => c.id))
const SCALE = { min: 7, max: 30, step: 0.5 }

describe('the page of a thermostat', () => {
  it('keeps the web card with a hub that does not send the dial, or sends it broken', () => {
    expect(nativePageCovers(kindSample('climate'))).toBe(true)
    for (const page of [undefined, { climate: {} }, { climate: { dial: 'round' } }]) {
      const older: HeroModel = Object.assign({}, kindSample('climate'), { page })
      expect(nativePageCovers(older)).toBe(false)
    }
  })

  it('has every adjustment of the web card, the target on the dial alone', () => {
    const page = view('climate')
    expect(ids(page)).toEqual(['climate.mode', 'climate.preset', 'climate.fan', 'climate.swing-vertical', 'climate.swing-horizontal'])
    expect(page.climate?.target).toMatchObject({ value: 22, min: 7, max: 30, step: 0.5 })
    expect(page.power?.on).toBe(true)
    const mode = page.adjustments.flatMap((b) => b.controls).find((c) => c.id === 'climate.mode')
    expect(mode?.kind === 'picker' && mode.options).not.toContain('off')
  })

  it('takes the colour of its mode, and is not lit while it waits', () => {
    expect(view('climate')).toMatchObject({ tone: 'heat', lit: true, headline: 'Heating', subline: '' })
    expect(view('climateWaits')).toMatchObject({ tone: 'heat', lit: false, subline: 'Idle' })
    expect(view('climateWaits').climate?.part.works).toBe(false)
    expect(view('climateBand')).toMatchObject({ tone: 'primary' })
    expect(view('climateOff')).toMatchObject({ tone: 'muted', lit: false })
  })

  it('says the humidity it aims for beside what it does', () => {
    expect(view('climateHumidity').subline).toBe('Heating · v2.devicePage.climate.targetHumidity 55%')
  })

  it('turning off is the solid button only while the device is lit', () => {
    expect(view('climate').power).toMatchObject({ on: true, solid: true })
    expect(view('climateWaits').power).toMatchObject({ on: true, solid: false })
    const faulty: HeroModel = Object.assign({}, kindSample('climate'), { faults: [{ label: { en: 'Fan stuck', it: 'Ventola ferma' } }] })
    expect(pageView(withPageParts(faulty, word), 'en', word)).toMatchObject({ problem: 'Fan stuck', faulty: true, power: { solid: false } })
  })

  it('off holds everything but the mode, which starts it', () => {
    const { held } = view('climateOff')
    expect(held.has('climate.mode')).toBe(false)
    expect([...held]).toEqual(expect.arrayContaining(['climate.target', BAND_ID, 'climate.preset', 'climate.fan']))
  })

  it('asks for the mode only when the device remembers none', () => {
    expect(view('climateOff').power?.starts).toEqual([])
    expect(view('climateOffNoMemory').power?.starts.map((a) => a.call.args['mode'])).toEqual(['auto', 'heat', 'cool', 'dry', 'fan_only'])
  })

  it('a mode that was not read is not off: both commands, nothing held, no dial value', () => {
    const page = view('climateUnknown')
    expect(page.power).toMatchObject({ on: null, turnOff: { call: { args: { mode: 'off' } } } })
    expect(page.held.size).toBe(0)
    expect(page.climate).toMatchObject({ target: null, part: { current: null } })
    expect(page.headline).not.toBe('Off')
  })

  it('offline shows no reading as the room’s now', () => {
    expect(view('climateOffline').climate?.part).toMatchObject({ current: null, humidity: null })
  })

  it('a person who may only look has the values and no control', () => {
    const page = view('climateGated')
    expect(page.values.map((v) => ['text' in v.label ? v.label.text : v.label.key, v.value])).toEqual([
      ['Preset', 'Eco'],
      ['Fan', 'Auto'],
      ['Swing vertical', 'v2.devicePage.on'],
      ['Swing horizontal', 'v2.devicePage.off'],
    ])
    expect(page).toMatchObject({ power: null, adjustments: [], climate: { target: null, bandSettable: false, part: { target: { value: 22 } } } })
  })

  it('a valve that only reports says its opening', () => {
    const page = view('climateValve')
    expect(page.power).toBeNull()
    expect(page.values.find((v) => v.key === 'valve')?.value).toBe('40%')
    // Once in the status line: the hub's caption has it, its fact repeats it.
    expect(page.subline.match(/40%/g)).toHaveLength(1)
  })
})

describe('the round dial', () => {
  it('reads the value under the finger, on the grid, and the nearer end in the gap', () => {
    for (const part of [0, 0.5, 1]) {
      const { x, y } = pointAt(part)
      expect(valueUnder(x, y, SCALE)).toBeCloseTo(Math.round((7 + part * 23) * 2) / 2, 5)
    }
    expect(valueUnder(70, 140, SCALE)).toBe(7)
    expect(valueUnder(80, 140, SCALE)).toBe(30)
  })

  it('is taken only on a handle, the nearer of two', () => {
    const near = pointAt(0.8)
    expect(handleUnder(near.x + 3, near.y, [0.3, 0.8], 15)).toBe(1)
    expect(handleUnder(75, 75, [0.3, 0.8], 15)).toBeNull()
  })

  it('the ends of a band never cross', () => {
    const band = { ...SCALE, low: 20, high: 24 }
    expect(bandWith(band, 'low', 29)).toEqual({ low: 23.5, high: 24 })
    expect(bandWith(band, 'high', 8)).toEqual({ low: 20, high: 20.5 })
  })

  it('is filled while the device works, hollow while it waits, a line in dry, grey while off', () => {
    const drawn = (name: KindSample) => {
      const { climate, tone, offline } = view(name)
      if (climate === null) throw new Error('no dial')
      const { part, target } = climate
      const { stretch, hollow, line } = dialDrawing({ part, scale: part.band ?? target, aim: target?.value ?? null, ends: part.band, coloured: tone !== 'muted' && !offline })
      return { stretch: stretch !== null, hollow, line }
    }
    expect(drawn('climate')).toEqual({ stretch: true, hollow: false, line: false })
    expect(drawn('climateWaits')).toEqual({ stretch: true, hollow: true, line: false })
    expect(drawn('climateBand')).toEqual({ stretch: true, hollow: false, line: false })
    expect(drawn('climateDry')).toEqual({ stretch: false, hollow: false, line: true })
    expect(drawn('climateOff')).toEqual({ stretch: false, hollow: false, line: false })
  })

  it('no movement draws no stretch', () => {
    expect(arcPath(0.4, 0.4)).toBeNull()
  })
})
