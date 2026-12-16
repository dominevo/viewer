import { describe, it, expect, beforeEach } from 'vitest'
import { readdirSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import {
  stashPendingDeepLink,
  handOutPendingDeepLink,
  clearPendingDeepLink,
  isStashableDeepLink,
  deepLinkLanding,
  _resetPendingDeepLink,
} from '../pending-deep-link.js'

describe('pending deep link', () => {
  beforeEach(() => _resetPendingDeepLink())

  it('a deep link survives the auth redirect and is handed out until its route is up, then spent', () => {
    // The (app) guard used to do a bare Redirect href="/" — the URL a
    // notification tap was opening died there, and the operator landed on the
    // camera list concluding the link was broken (§3.4.1 of the click-actions
    // design — the single most important viewer-side gap).
    stashPendingDeepLink('/camera/101?at=1787067304462')
    expect(handOutPendingDeepLink()).toBe('/camera/101?at=1787067304462')
    clearPendingDeepLink()
    expect(handOutPendingDeepLink()).toBeNull()
  })

  it('only real destinations are stashable — defaults and auth are not', () => {
    expect(isStashableDeepLink('/camera/101?at=1')).toBe(true)
    expect(isStashableDeepLink('/events?trackId=x')).toBe(true)
    expect(isStashableDeepLink('/grid/2')).toBe(true)
    expect(isStashableDeepLink('/notifications')).toBe(true)
    expect(isStashableDeepLink('/')).toBe(false)
    expect(isStashableDeepLink('/cameras')).toBe(false)
    expect(isStashableDeepLink('/auth-callback?code=x')).toBe(false)
  })

  it('stashing a non-destination is a no-op', () => {
    stashPendingDeepLink('/cameras')
    expect(handOutPendingDeepLink()).toBeNull()
  })
})

describe('a cold /apps link (planning#1252)', () => {
  beforeEach(() => _resetPendingDeepLink())

  it('is a destination: stashed across the auth gate and consumed once', () => {
    expect(isStashableDeepLink('/apps/notifications?section=history')).toBe(true)
    expect(isStashableDeepLink('/apps/x?a=b')).toBe(true)
    stashPendingDeepLink('/apps/x?a=b')
    expect(deepLinkLanding('/apps/x?a=b')).toBe('/apps/x?a=b')
    expect(handOutPendingDeepLink()).toBe('/apps/x?a=b')
    clearPendingDeepLink()
    expect(handOutPendingDeepLink()).toBeNull()
  })

  it('does not treat a longer first segment as the family', () => {
    expect(isStashableDeepLink('/apps-evil')).toBe(false)
    expect(isStashableDeepLink('/apps-evil/x?a=b')).toBe(false)
  })
})

describe('a cold link to a tab or a settings page is not dropped (#708)', () => {
  beforeEach(() => _resetPendingDeepLink())

  it('keeps /grids and /settings/*, which the allow-list used to refuse', () => {
    for (const href of ['/grids', '/wall', '/wall?grid=motion', '/settings', '/settings/cameras', '/settings/sign-in?x=1' /* alias of /account */, '/account']) {
      expect(isStashableDeepLink(href), href).toBe(true)
    }
    stashPendingDeepLink('/settings/cameras')
    expect(handOutPendingDeepLink()).toBe('/settings/cameras')
  })

  it('does not treat a longer first segment as the same family', () => {
    expect(isStashableDeepLink('/gridsfoo')).toBe(false)
    expect(isStashableDeepLink('/settingsx/y')).toBe(false)
  })

  it('every route family the (app) groups serve is a destination, so a new route cannot be dropped silently', () => {
    const appGroup = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'app', '(app)')
    // Groups `(x)` add no URL segment: descend into them, whatever the nesting (the shell's pages and each child app).
    const walk = (dir: string): string[] =>
      readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
        if (e.name.startsWith('_')) return []
        if (e.isDirectory() && e.name.startsWith('(')) return walk(path.join(dir, e.name))
        return [e.isDirectory() ? e.name : e.name.replace(/\.tsx$/, '')]
      })
    // `/cameras` is the default landing: resuming it is a no-op, not a link.
    const all = walk(appGroup).filter((n) => n !== 'cameras')
    expect(all.length).toBeGreaterThan(10)
    for (const family of all) {
      expect(isStashableDeepLink(`/${family}`), family).toBe(true)
      expect(isStashableDeepLink(`/${family}/x?y=1`), family).toBe(true)
    }
  })
})
