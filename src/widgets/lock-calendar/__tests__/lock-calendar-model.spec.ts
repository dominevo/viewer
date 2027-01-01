import { describe, expect, it } from 'vitest'

import { isSelected, NOTHING, parseSelection, serializeSelection, summarize, toggleCalendar } from '../lock-calendar-model.js'

describe('lock calendar selection', () => {
  it('reads an absent or unreadable value as no calendar, never everything', () => {
    expect(parseSelection(null)).toEqual(NOTHING)
    expect(parseSelection('nope')).toEqual(NOTHING)
    expect(parseSelection('3')).toEqual(NOTHING)
    // A value an earlier build wrote with "all" on carries no picks: it is read as the picks it holds, never as all.
    expect(parseSelection('{"all":true,"hubIds":[],"phoneIds":[]}')).toEqual(NOTHING)
  })

  it('round-trips the native JSON, writes no "all", and drops ids that are not text', () => {
    const picked = { hubIds: ['family'], phoneIds: ['p1'], lines: 'compact' as const }
    expect(parseSelection(serializeSelection(picked))).toEqual(picked)
    expect(JSON.parse(serializeSelection(NOTHING))).toEqual({ hubIds: [], phoneIds: [], lines: 'compact' as const })
    expect(parseSelection('{"hubIds":["a",1,null],"phoneIds":"x"}')).toEqual({ hubIds: ['a'], phoneIds: [], lines: 'compact' as const })
  })

  it('toggles one calendar of one source without touching the other', () => {
    const start = { hubIds: ['family'], phoneIds: [], lines: 'compact' as const }
    const added = toggleCalendar(start, 'phone', 'p1')
    expect(added).toEqual({ hubIds: ['family'], phoneIds: ['p1'], lines: 'compact' as const })
    expect(isSelected(added, 'phone', 'p1')).toBe(true)
    expect(isSelected(added, 'hub', 'p1')).toBe(false)
    expect(toggleCalendar(added, 'hub', 'family').hubIds).toEqual([])
    expect(start.phoneIds).toEqual([])
  })

  describe('summary', () => {
    const hub = ['family', 'work', 'home']
    const phone = ['p1']

    it('says none when nothing is picked', () => {
      expect(summarize(NOTHING, hub, phone)).toEqual({ kind: 'none' })
    })

    it('counts N of M over what the lists hold now', () => {
      expect(summarize({ hubIds: ['family', 'home'], phoneIds: ['p1'], lines: 'compact' as const }, hub, phone)).toEqual({ kind: 'some', selected: 3, total: 4 })
    })

    it('does not count a calendar that no longer exists', () => {
      expect(summarize({ hubIds: ['family', 'deleted'], phoneIds: [], lines: 'compact' as const }, hub, phone)).toEqual({ kind: 'some', selected: 1, total: 4 })
      expect(summarize({ hubIds: ['deleted'], phoneIds: [], lines: 'compact' as const }, hub, phone)).toEqual({ kind: 'none' })
    })

    it('claims no total while a list is unknown', () => {
      expect(summarize({ hubIds: ['family', 'work'], phoneIds: [], lines: 'compact' as const }, null, phone)).toEqual({ kind: 'count', selected: 2 })
    })
  })
})
