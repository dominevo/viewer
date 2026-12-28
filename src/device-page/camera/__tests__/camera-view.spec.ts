/** What the page of a camera says in each state (planning#1422), over what the hub's own builder writes. */
import { describe, expect, it } from 'vitest'
import type { HeroModel } from '@dominevo/types'

import i18n from '../../../app/i18n.js'
import { cameraSamples } from '../../fixtures/kind-models.js'
import { pageView } from '../../page-model.js'
import { cameraView, type CameraFacts, type CameraView } from '../camera-view.js'

const samples = cameraSamples()
function sample(name: string): HeroModel {
  const model = samples.get(name)
  if (model === undefined) throw new Error(`no sample ${name}`)
  return model
}
const t = i18n.getFixedT('en')
const facts: CameraFacts = { disabled: false, asleep: false, functionsOff: 0, admin: true, now: Date.now() }
function look(model: HeroModel | string, part: Partial<CameraFacts> = {}): CameraView {
  const whole = typeof model === 'string' ? sample(model) : model
  return cameraView(whole, pageView(whole, 'en'), { ...facts, ...part }, 'en', (key, opts) => t(key, opts ?? {}))
}

describe('the state that is said', () => {
  it('no motion, with the last one under it', () => {
    expect(look('camera')).toMatchObject({ state: 'clear', title: 'Clear', subtitle: 'Last motion 12 min ago', lit: false, tone: 'muted', hint: null, mayRefresh: true })
  })
  it('the age of the last motion goes on while the page is open', () => {
    expect(look('camera', { now: Date.now() + 5 * 60_000 }).subtitle).toBe('Last motion 17 min ago')
  })
  it('motion, lit', () => {
    expect(look('cameraMotion')).toMatchObject({ state: 'motion', title: 'Motion', subtitle: 'Last motion just now', lit: true, tone: 'primary' })
  })
  it('ringing beats motion and sleep', () => {
    expect(look('cameraRinging', { asleep: true })).toMatchObject({ state: 'ringing', title: 'Ringing', lit: true })
  })
  it('motion beats sleep, sleep beats no motion', () => {
    expect(look('cameraMotion', { asleep: true }).state).toBe('motion')
    expect(look('cameraDoorbell', { asleep: true })).toMatchObject({ state: 'asleep', title: 'Sleeping', subtitle: 'Last motion 18 min ago', tone: 'muted', lit: false })
  })
  it('not reachable beats ringing, and asks for no new picture', () => {
    expect(look({ ...sample('cameraRinging'), state: 'offline' }).state).toBe('offline')
    expect(look('cameraOffline')).toMatchObject({ state: 'offline', title: 'Offline', mayRefresh: false, hint: 'Live is back when the camera can be reached again.' })
  })
  it('not reachable since when, where the hub says it', () => {
    expect(look(Object.assign({}, sample('cameraOffline'), { offlineSince: facts.now - 2 * 3_600_000 })).subtitle).toBe('for 2 h')
    expect(look('cameraOffline').subtitle).toBe('')
  })
  it('switched off beats everything, and says who did it', () => {
    expect(look('cameraOffline', { disabled: true })).toMatchObject({ state: 'off', title: 'Switched off', subtitle: 'Disabled by an administrator', mayRefresh: false, values: [], tone: 'muted' })
  })
  it('without a detector, or before it has said anything, only that it answers', () => {
    const model = sample('camera')
    expect(look({ ...model, measurements: [] })).toMatchObject({ title: 'Online', subtitle: '' })
    const unread = (model.measurements ?? []).map((m) => ({ ...m, level: null, since: null }))
    expect(look({ ...model, measurements: unread })).toMatchObject({ title: 'Online', subtitle: '' })
  })
})

describe('what stands under the buttons', () => {
  it('a camera that sleeps says that a press wakes it', () => {
    expect(look('cameraDoorbell', { asleep: true }).hint).toBe('Opening it or refreshing the picture wakes it.')
    expect(look('cameraMotion', { asleep: true }).hint).toBe('Opening it or refreshing the picture wakes it.')
  })
  it('where it is switched on again is said only to who can do it', () => {
    expect(look('camera', { disabled: true }).hint).toBe('Switch it back on from Camera functions, on its screen.')
    expect(look('camera', { disabled: true, admin: false }).hint).toBeNull()
  })
  it('counts the functions that are off, and says nothing when that was not read', () => {
    expect(look('camera', { functionsOff: 1 }).functionsOff).toBe('1 function switched off')
    expect(look('camera', { functionsOff: 2 }).functionsOff).toBe('2 functions switched off')
    expect(look('camera').functionsOff).toBeNull()
    expect(look('camera', { functionsOff: null }).functionsOff).toBeNull()
    expect(look('camera', { functionsOff: 2, disabled: true }).functionsOff).toBeNull()
  })
})

describe('the values', () => {
  const lines = (view: CameraView): readonly (readonly [string, string | null])[] => view.values.map(({ key, value }) => [key, value])
  it('of a doorbell: the last ring, the battery with its voltage, the connection; motion is above', () => {
    expect(lines(look('cameraDoorbell'))).toEqual([['ring', 'Last ring 2 h ago'], ['battery', '64% · 3.9 V'], ['link', 'wifi · 71%']])
    expect(lines(look('cameraNeverRung'))[0]).toEqual(['ring', 'No ring yet'])
  })
  it('of a camera that is not a doorbell: no ring', () => {
    expect(lines(look('camera'))).toEqual([['link', 'ethernet']])
  })
  it('a camera that is not reached has no connection to state', () => {
    expect(lines(look('cameraOffline'))).toEqual([['link', null]])
  })
})
