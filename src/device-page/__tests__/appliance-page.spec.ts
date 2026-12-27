/** A dishwasher, a washer and a dryer on the app's own page, from the hub's own samples (planning#1422). */
import { describe, expect, it } from 'vitest'
import type { HeroModel } from '@dominevo/types'

import { kindSample, type KindSample } from '../fixtures/kind-models.js'
import { nativePageCovers } from '../native-page.js'
import { withPageParts } from '../page-compose.js'
import { pageView, type PageView } from '../page-model.js'

const word = (key: string): string => key
const view = (name: KindSample): PageView => pageView(withPageParts(kindSample(name), word), 'en', word)
const commands = (page: PageView): readonly string[] => page.actions.flatMap((row) => row.actions.map((a) => a.id))
const controls = (page: PageView): readonly string[] => page.adjustments.flatMap((b) => b.controls.map((c) => c.id))
const value = (page: PageView, key: string): string | null | undefined => page.values.find((v) => v.key === key)?.value

describe('the page of a dishwasher', () => {
  it('keeps the web card with a hub that does not send the part, or sends it broken', () => {
    expect(nativePageCovers(kindSample('dishRuns'))).toBe(true)
    for (const page of [undefined, { appliance: {} }, { appliance: { phase: 'spinning' } }]) {
      const older: HeroModel = Object.assign({}, kindSample('dish'), { page })
      expect(nativePageCovers(older)).toBe(false)
    }
  })

  it('stopped, it starts the programme it names and takes another one', () => {
    const page = view('dish')
    expect(page).toMatchObject({ headline: 'Stopped', note: null, progress: null, power: { on: true } })
    expect(page.actions.flatMap((r) => r.actions.map((a) => a.label.en))).toEqual(['Start Eco 50°'])
    expect(controls(page)).toEqual(['appliance.program'])
    expect(page.held.size).toBe(0)
  })

  it('running, it says how far it is and when it ends, and may be paused or stopped', () => {
    const page = view('dishRuns')
    expect(page).toMatchObject({ headline: 'Washing', subline: '98 min left', progress: 42 })
    expect(commands(page)).toEqual(['cycle.pause', 'cycle.stop'])
    expect(controls(page)).toEqual([])
    expect(value(page, 'program')).toBe('Eco 50°')
    expect(value(page, 'progress')).toBe('42%')
    expect(page.values.some((v) => v.at !== null)).toBe(true)
  })

  it('paused, it has no end and goes on or stops', () => {
    const page = view('dishPaused')
    expect(page.headline).toBe('Paused')
    expect(commands(page)).toEqual(['cycle.resume', 'cycle.stop'])
    expect(page.values.some((v) => v.at !== null)).toBe(false)
  })

  it('a start it would refuse waits, with the reason', () => {
    expect(view('dishDoorOpen').note).toEqual({ text: 'Door open' })
    expect(view('dishNoRemote').note).toEqual({ text: 'Remote start is not enabled on the machine' })
    expect([...view('dishDoorOpen').held]).toEqual(['cycle.start'])
  })

  it('has one solid button, the one that starts or goes on; none with a fault', () => {
    const solid = (name: KindSample): readonly string[] => {
      const page = view(name)
      return [...(page.power?.solid === true ? ['power'] : []), ...page.actions.flatMap((r) => r.actions).filter((a) => a.emphasis === 'primary').map((a) => a.id)]
    }
    expect(solid('dish')).toEqual(['cycle.start'])
    expect(solid('dishPaused')).toEqual(['cycle.resume'])
    expect(solid('dishRuns')).toEqual([])
    expect(solid('dishFault')).toEqual([])
    expect(view('dishFault')).toMatchObject({ tone: 'danger', faulty: true, power: { on: true } })
    expect(solid('washer')).toEqual(['power'])
    expect(solid('dryer')).toEqual(['power'])
    // Finished: nothing runs.
    expect(solid('washerDone')).toEqual([])
  })

  it('says a delayed start and a fault', () => {
    expect(view('dishDelayed').subline).toBe('Starts in 1 h 30')
    expect(view('dishFault').headline).toBe('Water drain blocked')
  })

  it('not read is never stopped: every command, both powers, nothing held', () => {
    const page = view('dishUnknown')
    expect(page.headline).toBe('—')
    expect(commands(page)).toEqual(['cycle.start', 'cycle.resume', 'cycle.pause', 'cycle.stop'])
    expect(page).toMatchObject({ power: { on: null }, lit: false, progress: null })
  })

  it('a person who may not command reads the same and gets no control', () => {
    const page = view('dishGated')
    expect(page).toMatchObject({ headline: 'Washing', power: null, actions: [], adjustments: [], progress: 42 })
    expect(value(page, 'program')).toBe('Eco 50°')
  })
})

describe('the page of a washer and a dryer', () => {
  it('says the cycle, since when, and has the power and the timer of its plug', () => {
    expect(view('washer')).toMatchObject({ headline: 'Washing', headlineSince: { kind: 'changed' }, power: { on: true }, timer: true, actions: [] })
    expect(view('dryer').headline).toBe('Drying')
    expect(view('washerDone').headline).toBe('Finished')
    expect(view('washerOff')).toMatchObject({ headline: 'Off', power: { on: false } })
  })

  it('not read is never stopped', () => {
    expect(view('washerUnknown')).toMatchObject({ headline: '—', headlineSince: null, power: { on: null } })
  })

  it('cutting the power of a running cycle asks, of a finished one does not', () => {
    expect(view('washer').power?.turnOff.confirm).toBe('off-while-running')
    expect(view('washerDone').power?.turnOff.confirm).toBeNull()
  })
})
