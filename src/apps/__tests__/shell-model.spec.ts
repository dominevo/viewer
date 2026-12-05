import { PHONE_BAR_HEIGHT, WIDE_BAR_HEIGHT } from '../../navigation/bar-kind.js'
import { describe, expect, it } from 'vitest'

import { parseAppInfos, type AppCatalog } from '../app-catalog.js'
import {
  buildShellApps,
  isShellRailShown,
  sheetHasApps,
  shellRows,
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
  it('every user sees settings, account, server, launch and sign out', () => {
    expect(shellRows()).toEqual([
      'general-settings',
      'account',
      'switch-server',
      'open-at-launch',
      'sign-out',
    ])
  })

  it('has no separate My access row: it is a section of Account', () => {
    expect(shellRows()).not.toContain('my-access' as never)
  })

  it('has no Reload row: Refresh is the web strip\'s', () => {
    expect(shellRows()).not.toContain('reload-app' as never)
  })

  it('sign out is last', () => {
    const rows = shellRows()
    expect(rows[rows.length - 1]).toBe('sign-out')
  })

  it('only the full sheet (the phone) holds the apps', () => {
    expect(sheetHasApps('full')).toBe(true)
    expect(sheetHasApps('account')).toBe(false)
  })
})
