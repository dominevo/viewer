import { readdirSync, statSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

import { NATIVE_APP_ROUTE_FAMILIES } from '../../apps/app-catalog.js'
import { backTarget } from '../shell-frame-model.js'
import { viewerApp, viewerFrameBars, viewerOwnerOf } from '../viewer-app.js'

const VIEWER_ROUTES = path.resolve(__dirname, '../../../app/(app)/(active-app)/(viewer)')

/** Every route a family's folder (or single file) declares, as a path. */
function routesOf(family: string): readonly string[] {
  const name = family.slice(1)
  const dir = path.join(VIEWER_ROUTES, name)
  let isDir = false
  try {
    isDir = statSync(dir).isDirectory()
  } catch {
    isDir = false
  }
  if (!isDir) return [family]
  return readdirSync(dir)
    .filter((file) => /\.tsx?$/.test(file) && !file.startsWith('_'))
    .map((file) => file.replace(/\.tsx?$/, ''))
    .map((leaf) => (leaf === 'index' ? family : `${family}/${leaf}`))
}

describe('every native app route is covered by the shell frame', () => {
  it('knows the apps it must cover', () => {
    expect(NATIVE_APP_ROUTE_FAMILIES).toEqual(expect.arrayContaining(['/media', '/calendar', '/intercom']))
  })

  it.each(NATIVE_APP_ROUTE_FAMILIES)('%s: its root wears the root bar and no Viewer bottom bar', (family) => {
    expect(viewerOwnerOf(family)).not.toBeNull()
    expect(viewerFrameBars(family)).toEqual({ top: 'root', bottom: false })
  })

  it.each(NATIVE_APP_ROUTE_FAMILIES)('%s: no route of the app is left without a bar', (family) => {
    for (const route of routesOf(family)) {
      expect(viewerOwnerOf(route), route).not.toBeNull()
      expect(viewerFrameBars(route).top, route).not.toBe('hidden')
      expect(viewerFrameBars(route).bottom, route).toBe(false)
    }
  })

  it('/calendar is its own app root', () => {
    expect(viewerOwnerOf('/calendar')).toBe('calendar')
    expect(viewerOwnerOf('/calendar?target=day:2026-12-21')).toBe('calendar')
    expect(viewerFrameBars('/calendar')).toEqual({ top: 'root', bottom: false })
  })

  it('/calendar/calendars is an inner page; a cold link backs out to /calendar', () => {
    expect(viewerOwnerOf('/calendar/calendars')).toBe('calendar')
    expect(viewerFrameBars('/calendar/calendars')).toEqual({ top: 'inner', bottom: false })
    expect(backTarget(viewerApp, '/calendar/calendars', false)).toEqual({ kind: 'replace', href: '/calendar' })
    expect(backTarget(viewerApp, '/calendar/calendars', true)).toEqual({ kind: 'pop' })
    expect(backTarget(viewerApp, '/calendar', false)).toEqual({ kind: 'none' })
  })

  it('/intercom is its own app root', () => {
    expect(viewerOwnerOf('/intercom')).toBe('intercom')
    expect(viewerFrameBars('/intercom')).toEqual({ top: 'root', bottom: false })
  })

  it('the Viewer bottom bar is hidden for /calendar and /intercom, and for every route under them', () => {
    expect(viewerApp.bottomBarHiddenFor).toEqual(expect.arrayContaining(['/calendar', '/intercom']))
    for (const route of ['/calendar', '/calendar/calendars', '/intercom']) {
      expect(viewerFrameBars(route).bottom, route).toBe(false)
    }
  })

  it('the bars do not depend on the layout: the wide layout asks the same model as the phone', () => {
    // `viewerFrameBars` takes the route and the frame state only; the wide rail is drawn beside the bars, it does not choose them.
    expect(viewerFrameBars.length).toBe(1)
    for (const family of ['/calendar', '/intercom']) {
      expect(viewerFrameBars(family, {})).toEqual(viewerFrameBars(family, { active: 'viewer', immersive: false }))
      expect(viewerFrameBars(family, {})).toEqual({ top: 'root', bottom: false })
    }
  })
})
