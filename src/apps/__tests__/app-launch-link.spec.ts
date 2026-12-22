import { describe, expect, it } from 'vitest'

import { catalogOf, type AppCatalog } from '../app-catalog.js'
import { appLaunchPath, appLinkDecision, launchParamsOf, nextFrameLaunch, nextLaunchParams, NO_FRAME_LAUNCH, NO_LAUNCH_PARAMS, pluginEntryPath } from '../app-launch-link.js'

describe('app launch link', () => {
  it('builds the viewer URL and reads it back as the same params', () => {
    const params = { section: 'settings', settingsPage: 'phone' }
    expect(appLaunchPath('notifications', params)).toBe('/apps/notifications?section=settings&settingsPage=phone')
    expect(launchParamsOf(pluginEntryPath(params))).toEqual(params)
  })

  it('a link without params opens the app at its root; empty values are dropped; the first of a repeated key wins', () => {
    expect(appLaunchPath('notifications')).toBe('/apps/notifications')
    expect(pluginEntryPath({})).toBe('/')
    expect(pluginEntryPath({ section: '' })).toBe('/')
    expect(launchParamsOf('/?a=1&a=2&b=')).toEqual({ a: '1' })
    expect(launchParamsOf('/series/5')).toBe(NO_LAUNCH_PARAMS)
  })

  it('a relaunch with new params updates them; the same params keep the same object; a hidden frame keeps what it had', () => {
    const first = nextLaunchParams(NO_LAUNCH_PARAMS, '/?section=history', true)
    expect(first).toEqual({ section: 'history' })
    expect(nextLaunchParams(first, '/?section=history', true)).toBe(first)
    expect(nextLaunchParams(first, '/?rule=r1', true)).toEqual({ rule: 'r1' })
    expect(nextLaunchParams(first, '/', false)).toBe(first)
  })
})

const wire = (id: string, entry: object): object => ({ addonId: `addon-${id}`, app: { id, label: { key: `apps.${id}`, fallback: id }, entry } })
const answered = (...ids: string[]): AppCatalog =>
  catalogOf({ status: 'success', data: ids.map((id) => wire(id, id === 'native' ? { kind: 'native', route: '/native' } : { kind: 'rn-plugin', native: 'n.js', web: 'w.js', hostApi: 10, version: '1' })) })

const PENDING: AppCatalog = { status: 'pending' }
const UNKNOWN: AppCatalog = { status: 'unknown' }

describe('appLinkDecision', () => {
  const up = { connection: 'connected', waitedOut: false } as const
  const connecting = { connection: 'connecting', waitedOut: false } as const
  it('opens an offered plugin at the query, waits for a pending catalog, and falls home otherwise', () => {
    expect(appLinkDecision(answered('notifications'), 'notifications', { section: 'rules' }, up)).toEqual({ kind: 'open', entryPath: '/?section=rules' })
    expect(appLinkDecision(PENDING, 'notifications', {}, up)).toEqual({ kind: 'wait' })
    expect(appLinkDecision(PENDING, 'notifications', {}, { connection: 'connected', waitedOut: true })).toEqual({ kind: 'home' })
    // a cold start: the connection is still being made, the catalog cannot have answered yet
    expect(appLinkDecision(PENDING, 'notifications', { a: 'b' }, connecting)).toEqual({ kind: 'wait' })
    expect(appLinkDecision(PENDING, 'notifications', {}, { connection: 'connecting', waitedOut: true })).toEqual({ kind: 'home' })
    expect(appLinkDecision(PENDING, 'notifications', {}, { connection: 'disconnected', waitedOut: false })).toEqual({ kind: 'home' })
    expect(appLinkDecision(UNKNOWN, 'notifications', {}, up)).toEqual({ kind: 'home' })
    expect(appLinkDecision(answered('media'), 'notifications', {}, up)).toEqual({ kind: 'home' })
    expect(appLinkDecision(answered('native'), 'native', {}, up)).toEqual({ kind: 'home' })
  })
})

describe('nextFrameLaunch', () => {
  const first = nextFrameLaunch(NO_FRAME_LAUNCH, '/?target=day%3A2026-05-01', true, 1)

  it('hands a new object to a new navigation with equal params, and the same one to a re-render', () => {
    expect(first.params).toEqual({ target: 'day:2026-05-01' })
    expect(nextFrameLaunch(first, '/?target=day%3A2026-05-01', true, 1)).toBe(first)
    const again = nextFrameLaunch(first, '/?target=day%3A2026-05-01', true, 2)
    expect(again.params).toEqual(first.params)
    expect(again.params).not.toBe(first.params)
  })

  it('a hidden frame keeps its launch, and a launch without params is the shared empty object', () => {
    expect(nextFrameLaunch(first, '/?target=day%3A2026-06-01', false, 2)).toBe(first)
    expect(nextFrameLaunch(first, '/', true, 2).params).toBe(NO_LAUNCH_PARAMS)
    expect(nextFrameLaunch(nextFrameLaunch(first, '/', true, 2), '/', true, 3).params).toBe(NO_LAUNCH_PARAMS)
  })

  it('new params within the same navigation still replace the old ones', () => {
    expect(nextFrameLaunch(first, '/?rule=r1', true, 1).params).toEqual({ rule: 'r1' })
  })
})
