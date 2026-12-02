import { describe, expect, it } from 'vitest'

import { parseAppInfos, type AppCatalog } from '../app-catalog.js'
import {
  SHELL_STRIP_HEIGHT,
  adminAppOf,
  buildShellApps,
  isShellRailShown,
  sheetHasApps,
  shellRows,
  shellStripHeight,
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
      takesSharedSearch: true,
      settings: null,
      ...extra,
    },
  }
}

function answered(...entries: Record<string, unknown>[]): AppCatalog {
  return { status: 'answered', apps: parseAppInfos(entries) ?? [] }
}

const hosted = app('shell', { order: 10, entry: { kind: 'native', route: '/cameras' } })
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

  it('finds the Admin by where it is served, not by an id', () => {
    expect(adminAppOf(answered(hosted, admin, other))?.app.id).toBe('admin')
    expect(adminAppOf(answered(hosted, other))).toBeNull()
    expect(adminAppOf({ status: 'pending' })).toBeNull()
  })
})

describe('the rail and the strip', () => {
  it('the rail is drawn when the window fits it and no screen owns the whole window', () => {
    expect(isShellRailShown({ fits: true, immersive: false })).toBe(true)
    expect(isShellRailShown({ fits: true, immersive: true })).toBe(false)
    expect(isShellRailShown({ fits: false, immersive: false })).toBe(false)
  })

  it('the strip is 40 px everywhere except a desktop web window, which has none', () => {
    expect(shellStripHeight({ isWeb: false, railShown: false })).toBe(SHELL_STRIP_HEIGHT)
    expect(shellStripHeight({ isWeb: false, railShown: true })).toBe(SHELL_STRIP_HEIGHT)
    expect(shellStripHeight({ isWeb: true, railShown: false })).toBe(SHELL_STRIP_HEIGHT)
    expect(shellStripHeight({ isWeb: true, railShown: true })).toBe(0)
    expect(SHELL_STRIP_HEIGHT).toBe(40)
  })

  it('the strip carries the avatar only where there is no rail', () => {
    expect(stripHasAvatar({ railShown: false })).toBe(true)
    expect(stripHasAvatar({ railShown: true })).toBe(false)
  })
})

describe('the shell rows', () => {
  it('a plain user sees settings, account, server, launch and sign out', () => {
    expect(shellRows({ isAdmin: false, hasAdminApp: true, framed: false })).toEqual([
      'general-settings',
      'account',
      'switch-server',
      'open-at-launch',
      'sign-out',
    ])
  })

  it('My access is for an admin, and only when the hub offers the Admin app', () => {
    expect(shellRows({ isAdmin: true, hasAdminApp: true, framed: false })).toContain('my-access')
    expect(shellRows({ isAdmin: true, hasAdminApp: false, framed: false })).not.toContain('my-access')
    expect(shellRows({ isAdmin: false, hasAdminApp: true, framed: false })).not.toContain('my-access')
  })

  it('Reload app appears only over a framed app', () => {
    expect(shellRows({ isAdmin: false, hasAdminApp: false, framed: true })).toContain('reload-app')
    expect(shellRows({ isAdmin: false, hasAdminApp: false, framed: false })).not.toContain('reload-app')
  })

  it('sign out is last', () => {
    const rows = shellRows({ isAdmin: true, hasAdminApp: true, framed: true })
    expect(rows[rows.length - 1]).toBe('sign-out')
  })

  it('only the full sheet (the phone) holds the apps', () => {
    expect(sheetHasApps('full')).toBe(true)
    expect(sheetHasApps('account')).toBe(false)
  })
})
