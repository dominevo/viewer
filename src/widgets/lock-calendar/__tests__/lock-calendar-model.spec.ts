import { describe, expect, it } from 'vitest'

import {
  EVERYTHING,
  isSelected,
  parseSelection,
  serializeSelection,
  setAll,
  summarize,
  toggleCalendar,
} from '../lock-calendar-model.js'

describe('lock calendar selection', () => {
  it('reads an absent or unreadable value as everything', () => {
    expect(parseSelection(null)).toEqual(EVERYTHING)
    expect(parseSelection('nope')).toEqual(EVERYTHING)
    expect(parseSelection('3')).toEqual(EVERYTHING)
  })

  it('round-trips the native JSON and drops ids that are not text', () => {
    const picked = { all: false, hubIds: ['family'], phoneIds: ['p1'] }
    expect(parseSelection(serializeSelection(picked))).toEqual(picked)
    expect(parseSelection('{"all":false,"hubIds":["a",1,null],"phoneIds":"x"}')).toEqual({ all: false, hubIds: ['a'], phoneIds: [] })
  })

  it('toggles one calendar of one source without touching the other or "all"', () => {
    const start = { all: true, hubIds: ['family'], phoneIds: [] }
    const added = toggleCalendar(start, 'phone', 'p1')
    expect(added).toEqual({ all: true, hubIds: ['family'], phoneIds: ['p1'] })
    expect(isSelected(added, 'phone', 'p1')).toBe(true)
    expect(isSelected(added, 'hub', 'p1')).toBe(false)
    expect(toggleCalendar(added, 'hub', 'family').hubIds).toEqual([])
    expect(start.phoneIds).toEqual([])
  })

  it('keeps the picks while "all" is switched on and off', () => {
    const picked = { all: false, hubIds: ['family'], phoneIds: ['p1'] }
    expect(setAll(setAll(picked, true), false)).toEqual(picked)
  })

  describe('summary', () => {
    const hub = ['family', 'work', 'home']
    const phone = ['p1']

    it('says all', () => {
      expect(summarize(EVERYTHING, hub, phone)).toEqual({ kind: 'all' })
    })

    it('counts N of M over what the lists hold now', () => {
      expect(summarize({ all: false, hubIds: ['family', 'home'], phoneIds: ['p1'] }, hub, phone)).toEqual({
        kind: 'some',
        selected: 3,
        total: 4,
      })
    })

    it('does not count a calendar that no longer exists', () => {
      expect(summarize({ all: false, hubIds: ['family', 'deleted'], phoneIds: [] }, hub, phone)).toEqual({
        kind: 'some',
        selected: 1,
        total: 4,
      })
    })

    it('claims no total while a list is unknown', () => {
      expect(summarize({ all: false, hubIds: ['family', 'work'], phoneIds: [] }, null, phone)).toEqual({ kind: 'count', selected: 2 })
    })

    it('says 0 of M for an empty pick', () => {
      expect(summarize({ all: false, hubIds: [], phoneIds: [] }, hub, [])).toEqual({ kind: 'some', selected: 0, total: 3 })
    })
  })
})
