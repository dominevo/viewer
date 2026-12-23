import { describe, expect, it } from 'vitest'

import { parseAcceptsTargets } from '../accepts-targets.js'
import { catalogOf, VIEWER_WEB_MOUNT, type AppCatalog } from '../app-catalog.js'
import { landingDecision, landingPath, parseLandingTarget } from '../landing-target.js'

/** The hub's shape: `acceptsTargets` sits beside `entry`, not inside it. */
const wire = (id: string, entry: object, acceptsTargets?: readonly string[]): object => ({ addonId: `addon-${id}`, app: { id, label: { key: `apps.${id}`, fallback: id }, entry, ...(acceptsTargets !== undefined ? { acceptsTargets } : {}) } })
const plugin = { kind: 'rn-plugin', native: 'n.js', web: 'w.js', hostApi: 10, version: '1' }
const catalog = (...apps: object[]): AppCatalog => catalogOf({ status: 'success', data: apps })
const up = { connection: 'connected', waitedOut: false } as const

describe('landing target syntax', () => {
  it('splits <kind>:<value> and refuses a bad kind or an empty value', () => {
    expect(parseLandingTarget('event:evt:1')).toEqual({ kind: 'event', value: 'evt:1' })
    expect(parseLandingTarget('Day:2026-12-21')).toBeNull()
    expect(parseLandingTarget('1day:x')).toBeNull()
    expect(parseLandingTarget('day:')).toBeNull()
    expect(parseLandingTarget('day')).toBeNull()
  })
  it('builds the link and encodes the target', () => {
    expect(landingPath('calendar', 'day:2026-12-21')).toBe('/landing/calendar?t=day%3A2026-12-21')
    expect(landingPath('calendar')).toBe('/landing/calendar')
  })
  it('acceptsTargets keeps only well-formed kinds, and null when no list is declared', () => {
    expect(parseAcceptsTargets({ acceptsTargets: ['day', 'Bad', 3, 'event'] })).toEqual(['day', 'event'])
    expect(parseAcceptsTargets({ kind: 'native' })).toBeNull()
    expect(parseAcceptsTargets({ acceptsTargets: 'day' })).toBeNull()
  })
})

describe('landingDecision', () => {
  const cal = wire('calendar', { kind: 'native', route: '/calendar' }, ['day', 'event'])
  it('hands a native app that declares the kind its target as the route param', () => {
    expect(landingDecision(catalog(cal), 'calendar', 'day:2026-12-21', up)).toEqual({ kind: 'native', route: '/calendar?target=day%3A2026-12-21' })
  })
  it('a native /calendar entry with no acceptsTargets lands with NO target (no built-in per-app table)', () => {
    const bare = wire('calendar', { kind: 'native', route: '/calendar' })
    expect(landingDecision(catalog(bare), 'calendar', 'day:2026-12-21', up)).toEqual({ kind: 'native', route: '/calendar', refusal: 'no-targets-declared' })
  })
  it('a declared list is the whole truth', () => {
    const only = wire('calendar', { kind: 'native', route: '/calendar' }, ['event'])
    expect(landingDecision(catalog(only), 'calendar', 'day:2026-12-21', up)).toEqual({ kind: 'native', route: '/calendar', refusal: 'kind-not-accepted' })
    expect(landingDecision(catalog(only), 'calendar', 'event:101', up)).toEqual({ kind: 'native', route: '/calendar?target=event%3A101' })
  })
  it('opens the app WITHOUT a target when the kind is refused, malformed, or the app declares none', () => {
    expect(landingDecision(catalog(cal), 'calendar', 'week:3', up)).toEqual({ kind: 'native', route: '/calendar', refusal: 'kind-not-accepted' })
    expect(landingDecision(catalog(cal), 'calendar', 'nonsense', up)).toEqual({ kind: 'native', route: '/calendar', refusal: 'bad-target' })
    expect(landingDecision(catalog(wire('p', plugin)), 'p', 'day:2026-12-21', up)).toEqual({ kind: 'plugin', entryPath: '/', refusal: 'no-targets-declared' })
  })
  it('a plugin that accepts the kind gets it as the launch param', () => {
    const p = wire('p', { ...plugin }, ['note'])
    expect(landingDecision(catalog(p), 'p', 'note:7', up)).toEqual({ kind: 'plugin', entryPath: '/?target=note%3A7' })
    expect(landingDecision(catalog(p), 'p', null, up)).toEqual({ kind: 'plugin', entryPath: '/' })
  })
  it('waits for a pending catalog, then falls home; an absent app or an unreadable catalog is home with a reason', () => {
    expect(landingDecision({ status: 'pending' }, 'calendar', null, up)).toEqual({ kind: 'wait' })
    expect(landingDecision({ status: 'pending' }, 'calendar', null, { connection: 'connected', waitedOut: true })).toEqual({ kind: 'home', refusal: 'catalog-unreadable' })
    expect(landingDecision({ status: 'unknown' }, 'calendar', null, up)).toEqual({ kind: 'home', refusal: 'catalog-unreadable' })
    expect(landingDecision(catalog(cal), 'ghost', 'day:2026-12-21', up)).toEqual({ kind: 'home', refusal: 'app-not-found' })
    expect(landingDecision(catalog(wire('w', { kind: 'web', path: '/x' })), 'w', null, up)).toEqual({ kind: 'home', refusal: 'not-landable' })
  })
  it('ignores a list written inside the entry: the hub declares it on the app', () => {
    const inside = wire('calendar', { kind: 'native', route: '/calendar', acceptsTargets: ['day'] })
    expect(landingDecision(catalog(inside), 'calendar', 'day:2026-12-21', up)).toEqual({ kind: 'native', route: '/calendar', refusal: 'no-targets-declared' })
  })
})

describe('landingDecision on the Viewer itself', () => {
  const viewer = catalog(wire('viewer', { kind: 'web', path: VIEWER_WEB_MOUNT }))
  it('opens the camera, at the moment when one is given', () => {
    expect(landingDecision(viewer, 'viewer', 'camera:101@1766400000000', up)).toEqual({ kind: 'native', route: '/camera/101?at=1766400000000' })
    expect(landingDecision(viewer, 'viewer', 'camera:101', up)).toEqual({ kind: 'native', route: '/camera/101' })
  })
  it('opens the home without a target, and with the reason for one it cannot parse', () => {
    expect(landingDecision(viewer, 'viewer', null, up)).toEqual({ kind: 'native', route: '/cameras' })
    expect(landingDecision(viewer, 'viewer', 'day:2026-12-21', up)).toEqual({ kind: 'native', route: '/cameras', refusal: 'kind-not-accepted' })
    for (const bad of ['camera:kitchen', 'camera:0', 'camera:101@', 'camera:101@soon', 'camera:101/edit', 'camera:99999999999999999999'])
      expect(landingDecision(viewer, 'viewer', bad, up)).toEqual({ kind: 'native', route: '/cameras', refusal: 'bad-target' })
  })
})
