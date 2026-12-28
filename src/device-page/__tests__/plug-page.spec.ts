/** A plug on the app's own page: only from a hub that says whether it restarts itself (planning#1422). */
import { describe, expect, it } from 'vitest'
import type { HeroModel } from '@dominevo/types'
import { commandRule } from '../command-safety.js'
import { kindSample } from '../fixtures/kind-models.js'
import { nativePageCovers } from '../native-page.js'
import { pageView } from '../page-model.js'

const [plug, plugOff, plugUnknown, plugOffline, plugGated] = [kindSample('plug'), kindSample('plugOff'), kindSample('plugUnknown'), kindSample('plugOffline'), kindSample('plugGated')]
const older = (model: HeroModel): HeroModel => Object.assign({}, model, { page: undefined })
const offered = (model: HeroModel): readonly string[] => pageView(model, 'en').actions.flatMap((row) => row.actions.map((a) => a.id))

describe('a plug', () => {
  it('is drawn here when the hub says whether it restarts itself, yes or no', () => {
    for (const model of [plug, plugOff, plugUnknown, plugOffline, plugGated]) expect(nativePageCovers(model), model.name).toBe(true)
  })

  it('keeps the web card from an older hub, and when the part cannot be read', () => {
    expect(nativePageCovers(older(plug))).toBe(false)
    const broken: HeroModel = Object.assign({}, plug, { page: { powerCycle: { id: 'x' } } })
    expect(nativePageCovers(broken)).toBe(false)
  })

  it('is not taken for a siren, a light or a fan that is only a switch', () => {
    for (const role of ['siren', 'switch-light', 'switch-fan']) {
      expect(nativePageCovers(Object.assign({}, plug, { role })), role).toBe(false)
    }
  })

  it('offers its restart, which asks, and not to a person without the right', () => {
    expect(offered(plug)).toEqual(['switch.power-cycle'])
    expect(offered(kindSample('fan'))).not.toContain('switch.power-cycle')
    expect(offered(plugGated)).toEqual([])
    expect(pageView(plugGated, 'en')).toMatchObject({ power: null, timer: false })
    expect(commandRule({ type: 'switch', role: null }, { cap: 'switch', method: 'powerCycle' })).toBe('ask')
  })

  it('says since when it is on or off, never for a state it does not know', () => {
    expect(pageView(plug, 'en').headlineSince).toEqual({ at: expect.any(Number), kind: 'changed' })
    expect(pageView(plugUnknown, 'en').headlineSince).toBeNull()
    expect(pageView(plugOffline, 'en').headlineSince).toBeNull()
    expect(pageView(plugUnknown, 'en').power?.on).toBeNull()
  })

  it('says how long a run still lasts to a person who may not touch it, and only then without its buttons', () => {
    const now = Date.now()
    const page = pageView(kindSample('plugArmedGated'), 'en')
    expect(page.timer).toBe(false)
    expect(page.timerUntil).toBeGreaterThan(now)
    // Who may use the timer has it in the timer's own place.
    expect(pageView(kindSample('plugArmed'), 'en')).toMatchObject({ timer: true, timerUntil: null })
    expect(pageView(plugGated, 'en').timerUntil).toBeNull()
  })

  it('shows whether it follows motion to a person who may not change it, and why it takes no press', () => {
    const toggles = (model: HeroModel): readonly string[] => pageView(model, 'en').adjustments.flatMap((b) => b.controls.map((c) => c.id))
    const [free, gated] = [kindSample('plugMotion'), kindSample('plugMotionGated')]
    expect([toggles(free), [...pageView(free, 'en').held], pageView(free, 'en').note]).toEqual([['motion-trigger.toggle'], [], null])
    expect([toggles(gated), [...pageView(gated, 'en').held], pageView(gated, 'en').note]).toEqual([['motion-trigger.toggle'], ['motion-trigger.toggle'], { key: 'v2.devicePage.readOnly' }])
  })

  it('never gives a fault the time of the switch, and still says whether it is on', () => {
    const values = (model: HeroModel): readonly (readonly [string, string | null])[] => pageView(model, 'en').values.map((v) => [v.key, v.value])
    for (const name of ['plugTampered', 'plugTamperedGated'] as const) {
      const page = pageView(kindSample(name), 'en')
      expect([page.headline, page.headlineSince], name).toEqual(['Tampered', null])
      expect(values(kindSample(name)), name).toContainEqual(['switch', 'v2.devicePage.on'])
    }
    expect(pageView(kindSample('plugUntouched'), 'en')).toMatchObject({ headline: 'On', headlineSince: { kind: 'changed' } })
    expect(values(kindSample('plugUntouched')).map(([key]) => key)).not.toContain('switch')
  })
})
