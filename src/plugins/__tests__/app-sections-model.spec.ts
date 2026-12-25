import { describe, expect, it } from 'vitest'

import {
  MAX_APP_SECTIONS,
  SETTINGS_SECTION_ID,
  checkSections,
  chromeFor,
  remembersSection,
  resolveActive,
  sectionEntries,
  settingsBackTarget,
  settingsEntryVisible,
  settingsPlacement,
  settingsPushedOverBar,
  toggleHidden,
  type SectionDecl,
} from '../app-sections-model.js'

const s = (id: string, over: Partial<SectionDecl> = {}): SectionDecl => ({ id, label: id, icon: 'film', ...over })

describe('checkSections', () => {
  it('keeps 1..4 valid sections as they are', () => {
    const r = checkSections([s('a'), s('b'), s('c'), s('d')], { dev: true })
    expect(r.sections.map((x) => x.id)).toEqual(['a', 'b', 'c', 'd'])
    expect(r.problems).toEqual([])
  })
  it('keeps six valid sections as they are (five from host API 26, six from 32)', () => {
    const r = checkSections([s('a'), s('b'), s('c'), s('d'), s('e'), s('f')], { dev: true })
    expect(MAX_APP_SECTIONS).toBe(6)
    expect(r.sections.map((x) => x.id)).toEqual(['a', 'b', 'c', 'd', 'e', 'f'])
    expect(r.problems).toEqual([])
  })
  it('throws in development for more than 6, a missing icon or a duplicate id', () => {
    expect(() => checkSections([s('a'), s('b'), s('c'), s('d'), s('e'), s('f'), s('g')], { dev: true })).toThrow(/at most 6/)
    expect(() => checkSections([s('a'), s('b', { icon: '' })], { dev: true })).toThrow(/icon/)
    expect(() => checkSections([s('a'), s('a')], { dev: true })).toThrow(/duplicate/)
    expect(() => checkSections([s('a'), s(SETTINGS_SECTION_ID)], { dev: true })).toThrow(/reserved/)
  })
  it('in production reports, truncates to 6, drops duplicates and sections without an icon', () => {
    const r = checkSections([s('a'), s('a'), s('b', { icon: '' }), s('c'), s('d'), s('e'), s('f'), s('g'), s('h')], { dev: false })
    expect(r.sections.map((x) => x.id)).toEqual(['a', 'c', 'd', 'e', 'f', 'g'])
    expect(r.sections).toHaveLength(MAX_APP_SECTIONS)
    expect(r.problems.some((p) => /at most 6/.test(p))).toBe(true)
  })
})

describe('settingsPlacement', () => {
  it('is nothing when the user has nothing in Settings, whatever the section count', () => {
    for (const sectionCount of [1, 2, 4, 5, 6]) expect(settingsPlacement({ sectionCount, settingsVisible: false })).toBe('none')
  })
  it('is a bar entry for 2..5 sections, and a toolbar action for one section and for a full bar of six', () => {
    expect(settingsPlacement({ sectionCount: 1, settingsVisible: true })).toBe('action')
    for (const sectionCount of [2, 3, 4, 5]) expect(settingsPlacement({ sectionCount, settingsVisible: true })).toBe('entry')
    expect(settingsPlacement({ sectionCount: 6, settingsVisible: true })).toBe('action')
  })
  it('never lets the bar hold more than six entries', () => {
    for (const sectionCount of [1, 2, 3, 4, 5, 6]) {
      for (const settingsVisible of [true, false]) {
        const base = Array.from({ length: sectionCount }, (_, i) => s(`s${String(i)}`))
        expect(sectionEntries(base, settingsPlacement({ sectionCount, settingsVisible }) === 'entry').length).toBeLessThanOrEqual(6)
      }
    }
  })
})

describe('chromeFor with six sections', () => {
  it('draws the bar with Settings as an action, and hides the bar while Settings is open as a pushed screen', () => {
    expect(chromeFor({ sectionCount: 6, settingsVisible: true, hiddenCount: 0 })).toEqual({ nav: 'bottom', settingsAsAction: true })
    expect(chromeFor({ sectionCount: 6, settingsVisible: true, hiddenCount: 0, settingsOpen: true })).toEqual({ nav: 'none', settingsAsAction: true })
    expect(chromeFor({ sectionCount: 6, settingsVisible: false, hiddenCount: 0 })).toEqual({ nav: 'bottom', settingsAsAction: false })
  })
  it('keeps the bar for 2..5 sections while the Settings entry is the active one', () => {
    expect(chromeFor({ sectionCount: 5, settingsVisible: true, hiddenCount: 0, settingsOpen: true })).toEqual({ nav: 'bottom', settingsAsAction: false })
  })
})

describe('the pushed Settings screen', () => {
  it('is not remembered for an app with a bar: a remount returns to the section, never to a Settings without its way back', () => {
    expect(remembersSection({ id: SETTINGS_SECTION_ID, sectionCount: 6, settingsVisible: true })).toBe(false)
    expect(remembersSection({ id: 'c', sectionCount: 6, settingsVisible: true })).toBe(true)
    expect(remembersSection({ id: SETTINGS_SECTION_ID, sectionCount: 5, settingsVisible: true })).toBe(true)
    expect(remembersSection({ id: SETTINGS_SECTION_ID, sectionCount: 1, settingsVisible: true })).toBe(true)
  })
  it('goes back to the section the person was on, else the initial one, else the first', () => {
    const base = [s('a'), s('b'), s('c')]
    expect(settingsBackTarget({ returnTo: 'c', initial: 'b', sections: base })).toBe('c')
    expect(settingsBackTarget({ returnTo: undefined, initial: 'b', sections: base })).toBe('b')
    expect(settingsBackTarget({ returnTo: 'gone', initial: undefined, sections: base })).toBe('a')
    expect(settingsBackTarget({ returnTo: SETTINGS_SECTION_ID, initial: undefined, sections: base })).toBe('a')
  })
  it('has nowhere to go back to when the app has no section', () => {
    expect(settingsBackTarget({ returnTo: 'a', initial: 'a', sections: [] })).toBeUndefined()
  })
  it('is pushed over a bar only when the sections fill it', () => {
    expect([0, 1, 2, 5, 6].map(settingsPushedOverBar)).toEqual([false, false, false, false, true])
  })
})

describe('settingsEntryVisible', () => {
  it('shows only when the app has something for this user', () => {
    expect(settingsEntryVisible({ hasRender: false, hasSchema: false, isAdmin: true })).toBe(false)
    expect(settingsEntryVisible({ hasRender: false, hasSchema: true, isAdmin: false })).toBe(false)
    expect(settingsEntryVisible({ hasRender: false, hasSchema: true, isAdmin: true })).toBe(true)
    expect(settingsEntryVisible({ hasRender: true, hasSchema: false, isAdmin: false })).toBe(true)
  })
})

describe('layoutFor / chromeFor', () => {
  it('draws no selector for one section; Settings then becomes a toolbar action', () => {
    expect(chromeFor({ sectionCount: 1, settingsVisible: false, hiddenCount: 0 })).toEqual({ nav: 'none', settingsAsAction: false })
    expect(chromeFor({ sectionCount: 1, settingsVisible: true, hiddenCount: 0 })).toEqual({ nav: 'none', settingsAsAction: true })
  })
  it('always draws the bottom bar for 2..4 sections, whatever the width, and nothing on a pushed screen', () => {
    expect(chromeFor({ sectionCount: 3, settingsVisible: true, hiddenCount: 0 }).nav).toBe('bottom')
    expect(chromeFor({ sectionCount: 3, settingsVisible: true, hiddenCount: 1 }).nav).toBe('none')
    expect(chromeFor({ sectionCount: 3, settingsVisible: false, hiddenCount: 0 }).settingsAsAction).toBe(false)
  })
})

describe('sectionEntries', () => {
  it('appends Settings last, only when visible', () => {
    const base = [s('a'), s('b')]
    expect(sectionEntries(base, false).map((e) => e.id)).toEqual(['a', 'b'])
    expect(sectionEntries(base, true).map((e) => e.id)).toEqual(['a', 'b', SETTINGS_SECTION_ID])
  })
})

describe('resolveActive', () => {
  const entries = sectionEntries([s('a'), s('b')], true)
  it('prefers the restored section, then initial, then the first', () => {
    expect(resolveActive({ restored: 'b', initial: 'a', entries })).toBe('b')
    expect(resolveActive({ restored: undefined, initial: 'b', entries })).toBe('b')
    expect(resolveActive({ restored: undefined, initial: undefined, entries })).toBe('a')
  })
  it('falls back when the wanted id is no longer an entry (Settings vanished)', () => {
    const noSettings = sectionEntries([s('a'), s('b')], false)
    expect(resolveActive({ restored: SETTINGS_SECTION_ID, initial: undefined, entries: noSettings })).toBe('a')
  })
})

describe('toggleHidden', () => {
  it('counts distinct owners, so two pushed screens need two releases', () => {
    let owners: readonly string[] = []
    owners = toggleHidden(owners, 'x', true)
    owners = toggleHidden(owners, 'y', true)
    owners = toggleHidden(owners, 'x', true)
    expect(owners).toEqual(['x', 'y'])
    owners = toggleHidden(owners, 'x', false)
    expect(owners).toEqual(['y'])
    expect(toggleHidden(owners, 'y', false)).toEqual([])
  })
})
