import { beforeEach, describe, expect, it } from 'vitest'

import { ARRIVAL_WAIT_MS, TOO_SOON_MS, createFramePlace } from '../frame-place.js'
import type { FrameMemory } from '../place-memory.js'

let page: string | null
let tries: number
let clock: number
const memory: FrameMemory = {
  recall: () => page,
  remember: (path) => void (page = path),
  forget: () => void (page = null),
  opening: () => void (tries += 1),
  opened: () => void (tries = 0),
}
const open = (mount = '/') => createFramePlace(memory, mount, () => clock)

beforeEach(() => {
  page = null
  tries = 0
  clock = 1_000
})

describe('the page of a framed app across its loads', () => {
  it('follows the person; Home is nothing to come back to', () => {
    const place = open()
    expect(place.begin(null)).toBeNull()
    place.started()
    place.report('/')
    place.report('/devices/7?tab=a&token=x')
    expect(page).toBe('/devices/7?tab=a')
    place.report('/')
    expect(page).toBeNull()
  })

  it('the landing before the restore is done does not overwrite what is remembered', () => {
    page = '/devices/7'
    const place = open()
    expect(place.begin(null)).toBe('/devices/7')
    place.started()
    place.report('/')
    place.report('/system/logs')
    expect(page).toBe('/devices/7')
    expect(place.pending()).toBe('/devices/7')
    place.report('/devices/7')
    expect(place.pending()).toBeNull()
    expect(tries).toBe(0)
    place.report('/')
    expect(page).toBeNull()
  })

  it('a link wins over the memory and becomes it; the landing on its way does not', () => {
    page = '/devices/7'
    const place = open()
    expect(place.begin('/history?tab=x')).toBeNull()
    place.started()
    place.report('/')
    expect(page).toBe('/devices/7')
    place.report('/history?tab=x')
    expect(page).toBe('/history?tab=x')
  })

  it('a page that never arrives is dropped once the app settled somewhere else', () => {
    page = '/gone'
    const place = open()
    place.begin(null)
    place.started()
    place.report('/')
    clock += ARRIVAL_WAIT_MS
    place.report('/devices')
    expect(page).toBe('/devices')
  })

  it('a page the hub now refuses is dropped at once', () => {
    page = '/system/nodes'
    const place = open()
    place.begin(null)
    place.started()
    place.report('/access-denied')
    expect(page).toBeNull()
  })

  it('a sign-in page changes nothing', () => {
    page = '/devices/7'
    const place = open()
    place.begin(null)
    place.report('/login')
    expect(page).toBe('/devices/7')
  })

  it('what is remembered outside the mount is ignored and dropped', () => {
    page = '/system/nodes'
    expect(open('/app/x').begin(null)).toBeNull()
    expect(page).toBeNull()
  })

  it('a blank or failed opening counts, one left too soon to tell does not', () => {
    page = '/x'
    const quick = open()
    quick.begin(null)
    quick.started()
    quick.leave()
    expect(tries).toBe(0)
    const blank = open()
    blank.begin(null)
    blank.started()
    clock += TOO_SOON_MS
    blank.leave()
    expect(tries).toBe(1)
    const failed = open()
    failed.begin(null)
    failed.started()
    failed.failed()
    failed.leave()
    expect(tries).toBe(2)
  })

  it('a frame that reports no path: the link it was opened on is not a place the person is known to be on', () => {
    page = '/devices/7'
    const place = open()
    place.begin('/history')
    place.started()
    place.landed()
    expect(page).toBe('/devices/7')
    expect(place.pending()).toBeNull()
  })

  it('reloading twice on a slow page keeps it; reloading one that failed counts', () => {
    page = '/slow'
    const place = open()
    for (let load = 0; load < 3; load += 1) {
      expect(place.begin(null)).toBe('/slow')
      place.started()
      clock += TOO_SOON_MS - 1
    }
    expect(tries).toBe(1)
    place.failed()
    place.begin(null)
    expect(tries).toBe(1)
  })

  it('a page that plays by itself is not a place to come back to', () => {
    const place = open()
    place.begin(null)
    place.report('/devices/7')
    place.report('/live')
    place.report('/embed/player?deviceId=7')
    place.report('/showroom')
    expect(page).toBe('/devices/7')
  })
})
