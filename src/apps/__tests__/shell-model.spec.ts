import { PHONE_BAR_HEIGHT, WIDE_BAR_HEIGHT } from '../../navigation/bar-kind.js'
import { describe, expect, it } from 'vitest'

import { HOST_API } from '../../plugins/host-registry.js'
import { parseAppInfos, type AppCatalog } from '../app-catalog.js'
import {
  buildShellApps,
  isShellRailShown,
  sheetHasApps,
  shellRows,
  shellTileFace,
  webStripHeight,
  showsAppSelector,
  stripHasAvatar,
} from '../shell-model.js'

const L = (key: string, fallback: string) => ({ key, fallback })
const translate = (label: { key: string; fallback: string }): string => (label.key === 'it.docs' ? 'Documenti' : label.fallback)

function app(id: string, extra: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    addonId: `addon-${id}`,
    app: {
      id,
      label: L(`apps.${id}`, id.toUpperCase()),
      icon: { kind: 'glyph', name: 'monitor' },
      entry: { kind: 'web', path: `/${id}`, auth: 'handoff' },
      reach: { kind: 'hub' },
      adminOnly: false,
      nav: [],
      settings: null,
      ...extra,
    },
  }
}

function answered(...entries: Record<string, unknown>[]): AppCatalog {
  return { status: 'answered', apps: parseAppInfos(entries) ?? [] }
}

const hosted = app('shell', { order: 10, entry: { kind: 'web', path: '/viewer/dominevo/', auth: 'session-cookie' } })
const admin = app('admin', { entry: { kind: 'web', path: '/', auth: 'session-cookie' } })
const other = app('other')

describe('the shell app list', () => {
  it('lists every app the hub offered, the active one selected', () => {
    const shell = buildShellApps({ catalog: answered(hosted, other), activeAppId: 'other', translate })
    expect(shell.apps.map((a) => [a.id, a.selected])).toEqual([
      ['shell', false],
      ['other', true],
    ])
    expect(shell.selectorState).toBe('ready')
  })

  it('the operator\'s order and hidden set shape the rail and the strip, never the full list', () => {
    const prefs = { order: ['other', 'admin'], hidden: ['admin', 'shell'] }
    const shell = buildShellApps({ catalog: answered(hosted, admin, other), activeAppId: 'admin', translate, prefs })
    expect(shell.apps.map((a) => a.id)).toEqual(['other', 'shell'])
    expect(shell.allApps.map((a) => [a.id, a.hidden])).toEqual([
      ['other', false],
      ['admin', true],
      ['shell', false],
    ])
    // A hidden app that is open still lights the bar's tile.
    expect(shellTileFace(shell)).toEqual({ kind: 'app', app: expect.objectContaining({ id: 'admin' }) })
  })

  it('only a plugin built for a NEWER host API than this app is marked as needing an update', () => {
    const plugin = (id: string, hostApi: number): Record<string, unknown> =>
      app(id, { entry: { kind: 'rn-plugin', native: 'n.js', web: 'w.js', hostApi, version: '0.1.1+abc123def456' } })
    const shell = buildShellApps({
      catalog: answered(hosted, other, plugin('same', HOST_API), plugin('older', HOST_API - 1), plugin('newer', HOST_API + 1)),
      activeAppId: null,
      translate,
    })
    expect(Object.fromEntries(shell.apps.map((a) => [a.id, a.needsAppUpdate]))).toEqual({ shell: false, other: false, same: false, older: false, newer: true })
  })

  it('the hosted app is selected while the shell itself is on screen', () => {
    const shell = buildShellApps({ catalog: answered(hosted, other), activeAppId: null, translate })
    expect(shell.activeId).toBe('shell')
  })

  it('a list that has not answered draws no apps and no claim of absence', () => {
    const shell = buildShellApps({ catalog: { status: 'pending' }, activeAppId: null, translate })
    expect(shell.apps).toEqual([])
    expect(shell.selectorState).toBe('pending')
    expect(showsAppSelector(shell)).toBe(true)
  })

  it('one app has nothing to choose: no selector', () => {
    const shell = buildShellApps({ catalog: answered(hosted), activeAppId: null, translate })
    expect(showsAppSelector(shell)).toBe(false)
  })

  it('two apps show the selector', () => {
    const shell = buildShellApps({ catalog: answered(hosted, admin), activeAppId: null, translate })
    expect(showsAppSelector(shell)).toBe(true)
  })

  it('the web strip is the shell bar: 48 px (56 beside the rail) plus the top inset', () => {
    expect(webStripHeight({ topInset: 0, railShown: false })).toBe(PHONE_BAR_HEIGHT)
    expect(webStripHeight({ topInset: 47, railShown: false })).toBe(PHONE_BAR_HEIGHT + 47)
    expect(webStripHeight({ topInset: 0, railShown: true })).toBe(WIDE_BAR_HEIGHT)
  })

  it('the strip carries the avatar only where there is no rail', () => {
    expect(stripHasAvatar({ railShown: false })).toBe(true)
    expect(stripHasAvatar({ railShown: true })).toBe(false)
  })
})

describe('the shell rows', () => {
  it('the phone sheet leads with ONE user-and-server row, then General settings (planning#1223)', () => {
    expect(shellRows('full')).toEqual(['me', 'general-settings'])
  })

  it('the rail account menu is the merged row alone: the rail already has the General settings button', () => {
    expect(shellRows('account')).toEqual(['me'])
  })

  it('has no separate My access row: it is a section of Account', () => {
    expect(shellRows('full')).not.toContain('my-access' as never)
  })

  it('has no Reload row: Refresh is the web strip\'s', () => {
    expect(shellRows('full')).not.toContain('reload-app' as never)
  })

  it('only the full sheet (the phone) holds the apps', () => {
    expect(sheetHasApps('full')).toBe(true)
    expect(sheetHasApps('account')).toBe(false)
  })
})

describe('the bar tile face (planning#1201)', () => {
  it('wears the Dominevo mark on the Viewer\'s own screens', () => {
    const shell = buildShellApps({ catalog: answered(hosted, other), activeAppId: null, translate })
    expect(shellTileFace(shell)).toEqual({ kind: 'mark' })
  })

  it('wears the open app\'s icon on any other app, and follows it', () => {
    const on = (id: string) => shellTileFace(buildShellApps({ catalog: answered(hosted, other, admin), activeAppId: id, translate }))
    const face = on('other')
    expect(face.kind === 'app' && face.app.id).toBe('other')
    const next = on('admin')
    expect(next.kind === 'app' && next.app.id).toBe('admin')
  })

  it('claims no app while the list has not answered: the mark', () => {
    expect(shellTileFace(buildShellApps({ catalog: { status: 'pending' }, activeAppId: 'other', translate }))).toEqual({ kind: 'mark' })
  })
})
