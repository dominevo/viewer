import { describe, expect, it } from 'vitest'

import { barKindForPath, bottomBarCarriesActivity, homeBarHeight, homeBarVariant } from '../bar-kind.js'

describe('where the bottom bar carries the Activity button', () => {
  it('a camera\'s alerts have the same bar as the Alerts list; no other page changes', () => {
    expect(['/alerts', '/alerts/7', '/alerts/7?x=1', '/cameras', '/settings'].map(bottomBarCarriesActivity)).toEqual([false, false, false, false, false])
    expect(['/settings/cameras', '/rule/new', '/device/7', '/camera/7', '/notifications/x'].map(bottomBarCarriesActivity)).toEqual([true, true, true, true, true])
  })
})

describe('the bar a route wears (#691)', () => {
  it.each(['/cameras', '/events', '/grids', '/alerts', '/notifications', '/settings', '/'])('%s is a list page: the home bar', (path) => {
    expect(barKindForPath(path)).toBe('home')
  })

  it.each([
    '/settings/cameras',
    '/settings/sign-in', // redirect alias of /account (D1102)
    '/account',
    '/settings/notifications',
    '/settings/alarm',
    '/notifications/rule/12/history',
    '/alerts/102',
    '/rule/new',
    '/rule/12',
    '/rule/12/conditions',
    '/timelapse-rule/new',
    '/summary-rule/3',
    '/device/102',
    '/retrain/55',
    '/remote/9',
    '/artifacts',
    '/exports',
    '/grid/4/edit',
  ])('%s is a detail page: the inner bar', (path) => {
    expect(barKindForPath(path)).toBe('inner')
  })

  it.each(['/camera/102', '/camera/102?t=1', '/grid/4', '/grid/adhoc', '/grid/adhoc?devices=1,2'])(
    '%s is a picture: no bar, full height',
    (path) => {
      expect(barKindForPath(path)).toBe('none')
    },
  )

  it('a route nobody listed gets no bar, never one by accident', () => {
    expect(barKindForPath('/something-new')).toBe('none')
  })

  it('a trailing slash and a query do not change the answer', () => {
    expect(barKindForPath('/cameras/')).toBe('home')
    expect(barKindForPath('/settings/cameras/?x=1')).toBe('inner')
  })
})

describe('the home bar variant', () => {
  it('no shell rail (a phone): 52 px (a 44 pt hit plus 4 above and below)', () => {
    expect(homeBarVariant({ railShown: false })).toBe('phone')
    expect(homeBarHeight('phone')).toBe(52)
  })

  it('a shell rail (a tablet or a wide window): 56 px (h-14, like the admin)', () => {
    expect(homeBarVariant({ railShown: true })).toBe('wide')
    expect(homeBarHeight('wide')).toBe(56)
  })

  it('General settings is an inner route: a back header, no home bar', () => {
    expect(barKindForPath('/general-settings')).toBe('inner')
  })
})
