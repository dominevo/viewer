import { describe, expect, it } from 'vitest'

import {
  EMBEDDED_BY_VIEWER_SCRIPT,
  desktopLoadAfter,
  frameTargetOf,
  handoffRequestFor,
  handoffUrl,
  isSameOriginNext,
  parseHandoffPath,
  planAdminFrame,
  shouldOfferLocalSwitch,
} from '../admin-frame.js'

describe('how the Admin is framed', () => {
  it('native: a WebView signed in by a handoff', () => {
    expect(planAdminFrame({ os: 'ios', baseUrl: 'https://hub.example', pageOrigin: null })).toEqual({ kind: 'webview-handoff' })
    expect(planAdminFrame({ os: 'android', baseUrl: 'https://hub.example/', pageOrigin: null })).toEqual({ kind: 'webview-handoff' })
  })

  it('web on the hub origin: a same-origin iframe', () => {
    expect(planAdminFrame({ os: 'web', baseUrl: 'https://hub.example/', pageOrigin: 'https://hub.example' })).toEqual({
      kind: 'iframe',
      src: 'https://hub.example/',
    })
  })

  it('web elsewhere: a new tab, never an iframe the hub would refuse', () => {
    expect(planAdminFrame({ os: 'web', baseUrl: 'https://hub.example', pageOrigin: 'https://other.example' })).toEqual({
      kind: 'new-tab',
      href: 'https://hub.example/',
    })
  })
})

describe('an app served at its own path', () => {
  it('the iframe loads the app\u2019s path, not the hub root', () => {
    expect(planAdminFrame({ os: 'web', baseUrl: 'https://hub.example/', pageOrigin: 'https://hub.example', path: '/tools/' })).toEqual({
      kind: 'iframe',
      src: 'https://hub.example/tools/',
    })
  })

  it('native: a session-cookie app is signed in by the handoff, then loaded at its own path', () => {
    expect(planAdminFrame({ os: 'ios', baseUrl: 'https://hub.example', pageOrigin: null, path: '/tools', auth: 'session-cookie' })).toEqual({
      kind: 'webview-handoff',
    })
  })

  it('native: the Admin (handoff, root) is unchanged', () => {
    expect(planAdminFrame({ os: 'android', baseUrl: 'https://hub.example', pageOrigin: null, path: '/', auth: 'handoff' })).toEqual({ kind: 'webview-handoff' })
  })

  it('web on the hub origin stays an iframe; on a foreign origin it stays a new tab', () => {
    const input = { os: 'web', baseUrl: 'https://hub.example', path: '/tools', auth: 'session-cookie' } as const
    expect(planAdminFrame({ ...input, pageOrigin: 'https://hub.example' })).toEqual({ kind: 'iframe', src: 'https://hub.example/tools' })
    expect(planAdminFrame({ ...input, pageOrigin: 'https://other.example' })).toEqual({ kind: 'new-tab', href: 'https://hub.example/tools' })
  })
})

describe('the browser handoff', () => {
  it('trusts only a hub handoff path, which carries a code and never a token', () => {
    expect(parseHandoffPath({ path: '/api/auth/browser-handoff?code=abc&destination=admin' })).toBe(
      '/api/auth/browser-handoff?code=abc&destination=admin',
    )
    expect(parseHandoffPath({ path: 'https://evil.example/x' })).toBeNull()
    expect(parseHandoffPath({ path: '/api/other?code=1' })).toBeNull()
    expect(parseHandoffPath(null)).toBeNull()
    expect(parseHandoffPath({})).toBeNull()
  })

  it('is loaded from the base the race won', () => {
    expect(handoffUrl('https://hub.example/', '/api/auth/browser-handoff?code=abc')).toBe(
      'https://hub.example/api/auth/browser-handoff?code=abc',
    )
  })

  it('marks the page as framed by the viewer before it loads', () => {
    expect(EMBEDDED_BY_VIEWER_SCRIPT).toContain('__DOMINEVO_VIEWER_EMBED__')
  })
})

describe('offering the faster route', () => {
  it('only when the route became local on another base; never when nothing changed', () => {
    expect(shouldOfferLocalSwitch(false, true, 'https://remote', 'http://192.168.1.2')).toBe(true)
    expect(shouldOfferLocalSwitch(true, true, 'http://192.168.1.2', 'http://192.168.1.2')).toBe(false)
    expect(shouldOfferLocalSwitch(false, false, 'https://remote', 'https://remote')).toBe(false)
    expect(shouldOfferLocalSwitch(true, false, 'http://192.168.1.2', 'https://remote')).toBe(false)
  })
})

describe('an addon-page app entry', () => {
  it('is framed at the admin SPA page-alone route (no chrome), signed in by a handoff', () => {
    const target = frameTargetOf({ kind: 'addon-page', pageId: 'homematic-ccu' })
    expect(target).toEqual({ path: '/app/homematic-ccu', auth: 'handoff', openAfterHandoff: '/app/homematic-ccu', loadAfterHandoff: null })
    if (target === null) throw new Error('no target')
    expect(planAdminFrame({ os: 'ios', baseUrl: 'http://hub', pageOrigin: null, path: target.path, auth: target.auth })).toEqual({
      kind: 'webview-handoff',
    })
    expect(planAdminFrame({ os: 'web', baseUrl: 'http://hub', pageOrigin: 'http://hub', path: target.path, auth: target.auth })).toEqual({
      kind: 'iframe',
      src: 'http://hub/app/homematic-ccu',
    })
  })

  it('a web entry keeps its own path; a native entry is not framed', () => {
    expect(frameTargetOf({ kind: 'web', path: '/x', auth: 'session-cookie' })).toEqual({
      path: '/x',
      auth: 'session-cookie',
      openAfterHandoff: null,
      loadAfterHandoff: '/x',
    })
    expect(frameTargetOf({ kind: 'web', path: '/', auth: 'handoff' })?.loadAfterHandoff).toBeNull()
    expect(frameTargetOf({ kind: 'native', route: '/media' })).toBeNull()
  })
})

describe('the desktop shell frames a hub app in its own view', () => {
  const web = { os: 'web' as const, baseUrl: 'https://hub.example', pageOrigin: 'dominevo-viewer://app' }

  it('a shell that offers app views gets the desktop-view plan', () => {
    expect(planAdminFrame({ ...web, appFrame: 'present' })).toEqual({ kind: 'desktop-view' })
  })

  it('a shell without them (older bridge) still opens a new tab', () => {
    expect(planAdminFrame({ ...web, appFrame: 'absent' })).toEqual({ kind: 'new-tab', href: 'https://hub.example/' })
    expect(planAdminFrame(web)).toEqual({ kind: 'new-tab', href: 'https://hub.example/' })
  })

  it('a plain browser on the hub origin keeps its iframe', () => {
    expect(planAdminFrame({ os: 'web', baseUrl: 'https://hub.example', pageOrigin: 'https://hub.example', appFrame: 'absent' })).toEqual({
      kind: 'iframe',
      src: 'https://hub.example/',
    })
  })

  it('native is unchanged whatever the capability says', () => {
    expect(planAdminFrame({ os: 'ios', baseUrl: 'https://hub.example', pageOrigin: null, appFrame: 'present' })).toEqual({ kind: 'webview-handoff' })
  })
})

describe('where the desktop view lands after the handoff', () => {
  const base = { path: '/', auth: 'handoff' as const, openAfterHandoff: null, loadAfterHandoff: null }

  it('the admin root stays on the landing', () => {
    expect(desktopLoadAfter(base, null)).toBeNull()
  })
  it('a handoff web entry below the root goes to its own path', () => {
    expect(desktopLoadAfter({ ...base, path: '/tools' }, null)).toBe('/tools')
  })
  it('an addon page and a session-cookie page keep their landing', () => {
    expect(desktopLoadAfter({ ...base, path: '/app/p', openAfterHandoff: '/app/p' }, null)).toBe('/app/p')
    expect(desktopLoadAfter({ ...base, path: '/x', auth: 'session-cookie', loadAfterHandoff: '/x' }, null)).toBe('/x')
  })
  it('a deep link from a search wins; a foreign form is ignored', () => {
    expect(desktopLoadAfter({ ...base, path: '/tools' }, '/tools/deep')).toBe('/tools/deep')
    expect(desktopLoadAfter({ ...base, path: '/tools' }, '//evil.example/x')).toBe('/tools')
    expect(desktopLoadAfter(base, 'https://evil.example')).toBeNull()
  })
})

describe('the handoff request (planning#954)', () => {
  const builder = frameTargetOf({ kind: 'web', path: '/addon/provider-esphome/builder/', auth: 'session-cookie' })

  it('a session-cookie page is minted WITH next = its path', () => {
    expect(handoffRequestFor('webview-handoff', builder)).toEqual({ destination: 'admin', next: '/addon/provider-esphome/builder/' })
  })

  it('the Admin and an addon page carry no next', () => {
    const admin = frameTargetOf({ kind: 'web', path: '/', auth: 'handoff' })
    expect(handoffRequestFor('webview-handoff', admin)).toEqual({ destination: 'admin' })
    expect(handoffRequestFor('webview-handoff', frameTargetOf({ kind: 'addon-page', pageId: 'x' }))).toEqual({ destination: 'admin' })
    expect(handoffRequestFor('desktop-view', builder)).toEqual({ destination: 'admin' })
  })

  it.each(['https://evil.example/x', '//evil.example/x', 'javascript:alert(1)', '/a/../b', '/a\\b', '/login', '/x\n', ''])(
    'never sends a cross-origin or malformed next: %s',
    (bad) => {
      expect(isSameOriginNext(bad)).toBe(false)
      const target = { path: bad, auth: 'session-cookie' as const, openAfterHandoff: null, loadAfterHandoff: bad }
      expect(handoffRequestFor('webview-handoff', target)).toEqual({ destination: 'admin' })
    },
  )
})
