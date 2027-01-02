import { describe, expect, it } from 'vitest'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { STACKED_ROUTE_OPTIONS, createPageOptions, isOverStackedRoute, stackedRouteNames } from '../stacked-route-options'

const VIEWER = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../../app/(app)/(active-app)/(viewer)')

const routeFiles = (dir: string): readonly string[] =>
  readdirSync(dir).flatMap((entry) => {
    const full = path.join(dir, entry)
    if (statSync(full).isDirectory()) return routeFiles(full)
    return entry.endsWith('.tsx') ? [full] : []
  })

const ROUTER = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../../node_modules/expo-router/build/react-navigation/native-stack')

describe('the options of the routes stacked over the tabs', () => {
  it('names a route file for every entry', () => {
    expect(stackedRouteNames().length).toBeGreaterThan(0)
    for (const name of stackedRouteNames()) expect(existsSync(path.join(VIEWER, `${name}.tsx`)), name).toBe(true)
  })

  it('every entry stays in the stack and lets the screen below show', () => {
    for (const name of stackedRouteNames()) {
      expect(STACKED_ROUTE_OPTIONS[name].presentation, name).toBe('containedTransparentModal')
      expect(STACKED_ROUTE_OPTIONS[name].gestureEnabled, name).toBe(false)
    }
  })

  // The stack's rule this table exists for, read in the stack itself: a route that has NO presentation on a render, over
  // a modal of any kind, is counted a modal and drawn as the system's `modal` (a sheet of the root controller, outside
  // the stack). If the library drops the rule these two lines change, and the table can be judged again.
  it('the stack still gives a route without a presentation the system modal when a modal is below it', () => {
    expect(readFileSync(path.join(ROUTER, 'utils/getModalRoutesKeys.js'), 'utf8')).toContain('acc.length && !presentation ||')
    expect(readFileSync(path.join(ROUTER, 'views/NativeStackView.native.js'), 'utf8')).toContain("presentation = isPresentationModal ? 'modal' : 'card'")
  })

  it('no page of the viewer sets its presentation from inside, where it arrives after the first render', () => {
    const inside = routeFiles(VIEWER).filter(
      (file) => !file.endsWith(`${path.sep}(viewer)${path.sep}_layout.tsx`) && /\bpresentation\s*:/.test(readFileSync(file, 'utf8')),
    )
    expect(inside.map((file) => path.relative(VIEWER, file))).toEqual([])
  })

  it('the layout declares every entry on the stack itself', () => {
    const layout = readFileSync(path.join(VIEWER, '_layout.tsx'), 'utf8')
    expect(layout).toContain('stackedRouteNames()')
    expect(layout).toContain('STACKED_ROUTE_OPTIONS[name]')
  })
})

describe('any other page opened over a stacked route', () => {
  const tabs = { key: 't', name: '(tabs)' }
  const camera = { key: 'c', name: 'camera/[id]' }
  const alert = { key: 'a', name: 'alerts/[id]' }

  it('is over one only when the camera, the device card or the ad-hoc wall is below it', () => {
    expect(isOverStackedRoute({ routes: [tabs, alert] }, 'a')).toBe(false)
    expect(isOverStackedRoute({ routes: [tabs, alert, camera] }, 'a')).toBe(false)
    for (const name of stackedRouteNames()) {
      expect(isOverStackedRoute({ routes: [tabs, { key: 'x', name }, alert] }, 'a'), name).toBe(true)
    }
  })

  it('a page the stack does not name yet is being put on top: its first render', () => {
    expect(isOverStackedRoute({ routes: [tabs, camera] }, 'a')).toBe(true)
    expect(isOverStackedRoute({ routes: [tabs] }, 'a')).toBe(false)
  })

  it('stays in the stack, opaque, and is pushed as always elsewhere', () => {
    const options = createPageOptions()
    expect(options({ routes: [tabs, alert] }, 'a', '#111')).toBeNull()
    expect(options({ routes: [tabs, camera, { ...alert, key: 'b' }] }, 'b', '#111')).toMatchObject({
      presentation: 'containedTransparentModal',
      gestureEnabled: false,
      contentStyle: { backgroundColor: '#111' },
    })
  })

  it('keeps what it got while it is up: a presentation that changes mounts the page again', () => {
    const options = createPageOptions()
    expect(options({ routes: [tabs, camera, alert] }, 'a', '#111')).not.toBeNull()
    expect(options({ routes: [tabs, alert] }, 'a', '#111')).not.toBeNull()
  })

  it('the layout asks it for every page on iOS', () => {
    const layout = readFileSync(path.join(VIEWER, '_layout.tsx'), 'utf8')
    expect(layout).toContain('pageOptions(navigation.getState(), route.key')
  })
})
