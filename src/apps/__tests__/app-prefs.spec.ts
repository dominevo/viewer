import { describe, expect, it } from 'vitest'
import {
  APP_PREFS_DEFAULTS,
  applyPrefsDraft,
  draftOf,
  moveInDraft,
  moveVisibleApp,
  orderAllApps,
  orderVisibleApps,
  parseAppPrefs,
  setDraftHidden,
  type PrefApp,
} from '../app-prefs.js'

const app = (id: string, hosted = false): PrefApp => ({ id, hosted })
const HUB = [app('viewer', true), app('media'), app('admin'), app('ai')]
const ids = (apps: readonly PrefApp[]): readonly string[] => apps.map((a) => a.id)

describe('orderVisibleApps', () => {
  it('an empty prefs value keeps the hub order', () => {
    expect(ids(orderVisibleApps(HUB, APP_PREFS_DEFAULTS))).toEqual(['viewer', 'media', 'admin', 'ai'])
  })
  it('follows the stored order', () => {
    expect(ids(orderVisibleApps(HUB, { order: ['ai', 'viewer', 'admin', 'media'], hidden: [] }))).toEqual(['ai', 'viewer', 'admin', 'media'])
  })
  it('appends an app the order does not know, in the hub order', () => {
    expect(ids(orderVisibleApps(HUB, { order: ['admin'], hidden: [] }))).toEqual(['admin', 'viewer', 'media', 'ai'])
  })
  it('skips an id the hub no longer offers', () => {
    expect(ids(orderVisibleApps(HUB, { order: ['gone', 'ai', 'gone-too'], hidden: [] }))).toEqual(['ai', 'viewer', 'media', 'admin'])
  })
  it('drops hidden apps', () => {
    expect(ids(orderVisibleApps(HUB, { order: [], hidden: ['media', 'ai'] }))).toEqual(['viewer', 'admin'])
  })
  it('never hides the viewer', () => {
    expect(ids(orderVisibleApps(HUB, { order: [], hidden: ['viewer', 'media'] }))).toEqual(['viewer', 'admin', 'ai'])
  })
  it('lists an app once even when the order repeats it', () => {
    expect(ids(orderAllApps(HUB, { order: ['ai', 'ai'], hidden: [] }))).toEqual(['ai', 'viewer', 'media', 'admin'])
  })
})

describe('parseAppPrefs', () => {
  it('anything that is not the shape is the defaults', () => {
    for (const raw of [null, undefined, 3, 'x', [], { order: 'x' }, {}]) expect(parseAppPrefs(raw)).toBe(APP_PREFS_DEFAULTS)
  })
  it('keeps strings only, once each', () => {
    expect(parseAppPrefs({ order: ['a', 3, 'a', '', 'b'], hidden: ['c', null] })).toEqual({ order: ['a', 'b'], hidden: ['c'] })
  })
})

describe('the edit draft', () => {
  it('starts from the full ordered list with the hidden ones marked', () => {
    expect(draftOf(HUB, { order: ['ai'], hidden: ['media', 'viewer'] })).toEqual({ order: ['ai', 'viewer', 'media', 'admin'], hidden: ['media'] })
  })
  it('moves one step and stops at the edges', () => {
    const draft = draftOf(HUB, APP_PREFS_DEFAULTS)
    expect(moveInDraft(draft, 'media', -1).order).toEqual(['media', 'viewer', 'admin', 'ai'])
    expect(moveInDraft(draft, 'viewer', -1)).toBe(draft)
    expect(moveInDraft(draft, 'ai', 1)).toBe(draft)
    expect(moveInDraft(draft, 'nope', 1)).toBe(draft)
  })
  it('toggles hidden', () => {
    const hidden = setDraftHidden(draftOf(HUB, APP_PREFS_DEFAULTS), 'ai', true)
    expect(hidden.hidden).toEqual(['ai'])
    expect(setDraftHidden(hidden, 'ai', false).hidden).toEqual([])
  })
  it('saving keeps what the hub does not offer, in order and hidden, and never hides the viewer', () => {
    const previous = { order: ['gone', 'media'], hidden: ['gone'] }
    const draft = setDraftHidden(setDraftHidden(draftOf(HUB, previous), 'ai', true), 'viewer', true)
    expect(applyPrefsDraft(HUB, previous, draft)).toEqual({ order: ['media', 'viewer', 'admin', 'ai', 'gone'], hidden: ['ai', 'gone'] })
  })
  it('a draft equal to the hub order saves as the defaults', () => {
    expect(applyPrefsDraft(HUB, APP_PREFS_DEFAULTS, { order: [], hidden: [] })).toBe(APP_PREFS_DEFAULTS)
  })
})

describe('moveVisibleApp', () => {
  const none = APP_PREFS_DEFAULTS
  it('moves a visible app to a new visible place', () => {
    expect(ids(orderVisibleApps(HUB, moveVisibleApp(HUB, none, 'ai', 0)))).toEqual(['ai', 'viewer', 'media', 'admin'])
  })
  it('hidden apps keep their slot and survive the drag', () => {
    const prefs = { order: [], hidden: ['media'] }
    const next = moveVisibleApp(HUB, prefs, 'viewer', 2)
    expect(ids(orderVisibleApps(HUB, next))).toEqual(['admin', 'ai', 'viewer'])
    expect(next.hidden).toEqual(['media'])
    expect(ids(orderAllApps(HUB, next))).toEqual(['admin', 'media', 'ai', 'viewer'])
  })
  it('keeps an id the hub no longer offers', () => {
    const next = moveVisibleApp(HUB, { order: ['gone'], hidden: ['gone-hidden'] }, 'ai', 0)
    expect(next.order).toContain('gone')
    expect(next.hidden).toEqual(['gone-hidden'])
  })
  it('a drop where it already is, or an unknown id, changes nothing', () => {
    expect(moveVisibleApp(HUB, none, 'media', 1)).toBe(none)
    expect(moveVisibleApp(HUB, none, 'nope', 0)).toBe(none)
  })
})
