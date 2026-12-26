import type { HeroModel } from '@dominevo/types'
import { describe, expect, it } from 'vitest'

import { modelOf, tx } from '../../device-page/fixtures/device-models.js'
import { createHeroPagesOf } from '../hero-live.js'

const siren = modelOf(20, 'siren', 'Sample siren', ['siren', 'muted'], 'off', tx('Off'))
type LockDoor = NonNullable<NonNullable<HeroModel['page']>['lock']>['door']
const lockWith = (door: LockDoor): HeroModel => ({ ...modelOf(10, 'lock', 'Sample lock', ['lock', 'success'], 'on', tx('Locked')), ...{ page: { lock: { door, doorOpen: false, latch: null } } } })
const event = (deviceId: number, capName: string, slice?: unknown): unknown => ({ data: { deviceId, capName, slice } })

describe('the pages an event reads again', () => {
  it('a slice read again with the same content reads nothing: the page never follows its own echo', () => {
    const pagesOf = createHeroPagesOf(() => [siren])
    expect(pagesOf(event(20, 'siren', { active: false, lastFetchedAt: 1 }))).toEqual([20])
    for (const at of [2, 3, 4]) expect(pagesOf(event(20, 'siren', { active: false, lastFetchedAt: at }))).toEqual([])
    expect(pagesOf(event(20, 'siren', { active: true, lastFetchedAt: 5 }))).toEqual([20])
    expect(pagesOf(event(20, 'switch', { active: true, lastFetchedAt: 5 }))).toEqual([20])
  })

  it('a page opened again reads the event that brings the old content back', () => {
    let held: readonly HeroModel[] = [siren]
    const pagesOf = createHeroPagesOf(() => held)
    expect(pagesOf(event(20, 'siren', { active: false }))).toEqual([20])
    held = []
    expect(pagesOf(event(20, 'siren', { active: true }))).toEqual([])
    held = [siren]
    expect(pagesOf(event(20, 'siren', { active: false }))).toEqual([20])
  })

  it('an event that says less than its content is a change', () => {
    const pagesOf = createHeroPagesOf(() => [siren])
    expect(pagesOf(event(20, 'siren'))).toEqual([20])
    expect(pagesOf(event(20, 'siren'))).toEqual([20])
  })

  it('a lock follows the contact its model names', () => {
    const pagesOf = createHeroPagesOf(() => [siren, lockWith({ deviceId: 30, name: 'Sample contact', open: false })])
    expect(pagesOf(event(30, 'contact-sensor', { entryOpen: true }))).toEqual([10])
    expect(pagesOf(event(10, 'lock-control', { state: 'unlocked' }))).toEqual([10])
    expect(pagesOf(event(31, 'contact-sensor', { entryOpen: true }))).toEqual([])
  })

  it('whoever is not told of the contact follows the lock alone', () => {
    const pagesOf = createHeroPagesOf(() => [lockWith(null)])
    expect(pagesOf(event(30, 'contact-sensor', { entryOpen: true }))).toEqual([])
  })
})
