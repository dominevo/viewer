/**
 * The pages of Settings (planning#1118): which page a route parameter names, where a row leads, and the order of the
 * Servers group (the active one first).
 */
import { describe, expect, it } from 'vitest'

import { appPagesFor, pageOwnsScroll, PAGE_PARAM, SETTINGS_PATH, pageHref, pageParam, parsePage, resolvePage, serversForList, statusDotLit, statusKind } from '../settings-pages.js'

describe('the Watch page', () => {
  it('is listed on iOS only, and a route naming it parses everywhere', () => {
    expect(appPagesFor('ios')).toContain('watch')
    expect(appPagesFor('android')).not.toContain('watch')
    expect(appPagesFor('web')).toEqual(['general', 'diagnostics', 'about'])
    expect(parsePage('app:watch')).toEqual({ kind: 'app', id: 'watch' })
  })
})

describe('the Widgets & complications page', () => {
  it('sits right after Watch, is listed on iOS only, and owns its own scroll', () => {
    expect(appPagesFor('ios')).toEqual(['general', 'watch', 'widgets', 'diagnostics', 'about'])
    expect(appPagesFor('android')).not.toContain('widgets')
    expect(parsePage('app:widgets')).toEqual({ kind: 'app', id: 'widgets' })
    expect(pageOwnsScroll({ kind: 'app', id: 'widgets' })).toBe(true)
    expect(pageOwnsScroll({ kind: 'app', id: 'watch' })).toBe(false)
    expect(pageOwnsScroll(null)).toBe(false)
  })
})

describe('settings pages', () => {
  it('a server row leads to /general-settings?page=server:<id>', () => {
    expect(pageHref({ kind: 'server', serverId: 'hub-b' })).toEqual({ pathname: SETTINGS_PATH, params: { [PAGE_PARAM]: 'server:hub-b' } })
    expect(pageHref({ kind: 'app', id: 'about' }).params[PAGE_PARAM]).toBe('app:about')
  })

  it('parses what it writes, and nothing else', () => {
    for (const page of [{ kind: 'app', id: 'general' }, { kind: 'server', serverId: 'a:b' }] as const) {
      expect(parsePage(pageParam(page))).toEqual(page)
    }
    for (const raw of [undefined, 42, '', 'app:nope', 'server:', 'other:x']) expect(parsePage(raw)).toBeNull()
  })

  it('a server that is no longer saved resolves to no page', () => {
    expect(resolvePage('server:gone', ['a'])).toBeNull()
    expect(resolvePage('server:a', ['a'])).toEqual({ kind: 'server', serverId: 'a' })
    expect(resolvePage('app:about', [])).toEqual({ kind: 'app', id: 'about' })
    // The Viewer's own settings live in the Viewer app, never on a shell page (planning#1118 leftover).
    expect(resolvePage('app:viewing', [])).toBeNull()
  })

  it('lists the active server first, then the most recently used', () => {
    const list = [{ id: 'a', lastUsedAt: 1 }, { id: 'b', lastUsedAt: 9 }, { id: 'c', lastUsedAt: 5 }]
    expect(serversForList(list, 'c').map((s) => s.id)).toEqual(['c', 'b', 'a'])
  })

  it('only a server that answered has a lit dot', () => {
    expect(statusDotLit(statusKind('reachable'))).toBe(true)
    for (const reach of ['checking', 'unreachable', 'signed-out'] as const) expect(statusDotLit(statusKind(reach))).toBe(false)
  })
})
