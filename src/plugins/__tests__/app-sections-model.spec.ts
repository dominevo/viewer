import { describe, expect, it } from 'vitest'

import {
  MAX_APP_SECTIONS,
  SETTINGS_SECTION_ID,
  SIDE_LIST_MIN_WIDTH,
  checkSections,
  chromeFor,
  layoutFor,
  resolveActive,
  sectionEntries,
  settingsEntryVisible,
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
  it('throws in development for more than 4, a missing icon or a duplicate id', () => {
    expect(() => checkSections([s('a'), s('b'), s('c'), s('d'), s('e')], { dev: true })).toThrow(/at most 4/)
    expect(() => checkSections([s('a'), s('b', { icon: '' })], { dev: true })).toThrow(/icon/)
    expect(() => checkSections([s('a'), s('a')], { dev: true })).toThrow(/duplicate/)
    expect(() => checkSections([s('a'), s(SETTINGS_SECTION_ID)], { dev: true })).toThrow(/reserved/)
  })
  it('in production reports, truncates to 4, drops duplicates and sections without an icon', () => {
    const r = checkSections([s('a'), s('a'), s('b', { icon: '' }), s('c'), s('d'), s('e'), s('f')], { dev: false })
    expect(r.sections.map((x) => x.id)).toEqual(['a', 'c', 'd', 'e'])
    expect(r.sections).toHaveLength(MAX_APP_SECTIONS)
    expect(r.problems.length).toBeGreaterThan(0)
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
  it('is a bottom bar under 720 and a side list from 720', () => {
    expect(SIDE_LIST_MIN_WIDTH).toBe(720)
    expect(layoutFor(719)).toBe('bottom')
    expect(layoutFor(720)).toBe('side')
  })
  it('draws no selector for one section; Settings then becomes a toolbar action', () => {
    expect(chromeFor({ sectionCount: 1, settingsVisible: false, hiddenCount: 0, width: 390 })).toEqual({ nav: 'none', settingsAsAction: false })
    expect(chromeFor({ sectionCount: 1, settingsVisible: true, hiddenCount: 0, width: 390 })).toEqual({ nav: 'none', settingsAsAction: true })
  })
  it('draws the bottom bar or the side list for 2..4 sections, and nothing on a pushed screen', () => {
    expect(chromeFor({ sectionCount: 3, settingsVisible: true, hiddenCount: 0, width: 390 }).nav).toBe('bottom')
    expect(chromeFor({ sectionCount: 3, settingsVisible: true, hiddenCount: 0, width: 1024 }).nav).toBe('side')
    expect(chromeFor({ sectionCount: 3, settingsVisible: true, hiddenCount: 1, width: 390 }).nav).toBe('none')
    expect(chromeFor({ sectionCount: 3, settingsVisible: false, hiddenCount: 0, width: 390 }).settingsAsAction).toBe(false)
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
