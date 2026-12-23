import { describe, expect, it } from 'vitest'

import { catalogOf, type AppCatalog } from '../app-catalog.js'
import { nativeAppLinkDecision, nativeLinkEntryPath } from '../native-app-link.js'

const wire = (id: string, entry: object): object => ({ addonId: `addon-${id}`, app: { id, label: { key: `apps.${id}`, fallback: id }, entry } })
const answered = (...apps: object[]): AppCatalog => catalogOf({ status: 'success', data: apps })
const bundle = (id: string): object => wire(id, { kind: 'rn-plugin', native: 'n.js', web: 'w.js', hostApi: 25, version: '1' })
const builtIn = (id: string, route: string): object => wire(id, { kind: 'native', route })
const up = { connected: true, waitedOut: false }

describe('nativeAppLinkDecision', () => {
  it('a bundle entry opens the bundle with the same target', () => {
    expect(nativeAppLinkDecision(answered(bundle('calendar')), 'calendar', 'day:2026-12-21', up)).toEqual({ kind: 'plugin', entryPath: '/?target=day%3A2026-12-21' })
    expect(nativeAppLinkDecision(answered(bundle('calendar')), 'calendar', 'event:101', up)).toEqual({ kind: 'plugin', entryPath: '/?target=event%3A101' })
  })
  it('a bundle without a target opens at its root', () => {
    expect(nativeAppLinkDecision(answered(bundle('intercom')), 'intercom', null, up)).toEqual({ kind: 'plugin', entryPath: '/' })
    expect(nativeLinkEntryPath('')).toBe('/')
  })
  it('a native entry keeps the built-in screen', () => {
    expect(nativeAppLinkDecision(answered(builtIn('calendar', '/calendar')), 'calendar', 'day:2026-12-21', up)).toEqual({ kind: 'native' })
  })
  it('an undeclared app, or another app that is a bundle, keeps the built-in screen', () => {
    expect(nativeAppLinkDecision(answered(bundle('notes')), 'calendar', null, up)).toEqual({ kind: 'native' })
  })
  it('a pending catalog waits while the hub is coming, then falls back to the built-in screen', () => {
    expect(nativeAppLinkDecision({ status: 'pending' }, 'calendar', 'day:2026-12-21', up)).toEqual({ kind: 'wait' })
    expect(nativeAppLinkDecision({ status: 'pending' }, 'calendar', null, { connected: true, waitedOut: true })).toEqual({ kind: 'native' })
    expect(nativeAppLinkDecision({ status: 'pending' }, 'calendar', null, { connected: false, waitedOut: false })).toEqual({ kind: 'native' })
  })
  it('an unknown catalog keeps the built-in screen', () => {
    expect(nativeAppLinkDecision({ status: 'unknown' }, 'calendar', null, up)).toEqual({ kind: 'native' })
  })
})
