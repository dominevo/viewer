/**
 * The shell rail is one thing, drawn by `ShellLayout`; the Viewer has no side
 * navigation of its own (planning#866).
 *
 * `camera/[id]` is a STACK route pushed over the tabs, so it sits inside the
 * same `ShellLayout` as the tabs and sees the same rail. The Viewer's own
 * destinations are the floating bottom bar at every width.
 *
 * Source guards, because this repo has no way to drive a rotation or a browser
 * resize through a renderer: what they pin is the WIRING.
 */
import { describe, expect, it } from 'vitest'
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { activeNavSegment, isItemActive, navItems } from '../nav-items.js'

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..')

function read(relative: string): string {
  return readFileSync(path.join(REPO_ROOT, relative), 'utf8')
}

describe('the shell rail has ONE definition', () => {
  it('the app layout mounts the shell layout around every route', () => {
    expect(read('app/(app)/_layout.tsx')).toContain('<ShellLayout')
  })

  it('the Viewer draws no side rail of its own, in the tabs or in the camera detail', () => {
    expect(existsSync(path.join(REPO_ROOT, 'src/navigation/SideNavRail.tsx'))).toBe(false)
    for (const file of ['src/navigation/TabsNavigator.tsx', 'src/screens/CameraDetailScreen.tsx']) {
      expect(read(file), file).not.toContain('SideNavRail')
    }
  })

  it('the camera detail reserves the rail through the shell footprint and hides it in fill', () => {
    const src = read('src/screens/CameraDetailScreen.tsx')
    expect(src).toContain('useShellRailShown()')
    expect(src).toContain('railShown && !fill')
    expect(src).toContain('useShellImmersive(fill)')
  })

  it('the wide home bar does not add the left inset a second time next to the rail', () => {
    expect(read('src/navigation/HomeBar.tsx')).toContain('railShown ? 0 : insets.left')
  })

  it('the rail is hidden while a screen is immersive', () => {
    expect(read('src/apps/use-shell.ts')).toContain('immersive')
    expect(read('src/screens/GridViewScreen.tsx')).toContain('useShellImmersive(true)')
  })
})

describe('activeNavSegment', () => {
  it('lights the tab a top-level route belongs to', () => {
    for (const item of navItems) {
      expect(activeNavSegment(item.segment)).toBe(item.segment)
    }
  })

  it('lights Cameras while a single camera is open', () => {
    // Without this the rail on the detail highlights nothing, which reads as
    // "you are nowhere" on the screen the operator spends the most time in.
    expect(activeNavSegment('/camera/102')).toBe('/cameras')
    expect(activeNavSegment('/grid/4')).toBe('/grids')
    expect(activeNavSegment('/grid/4/edit')).toBe('/grids')
  })

  it('lights nothing for a route that belongs to no destination', () => {
    expect(activeNavSegment('/login')).toBeNull()
  })

  it('does not confuse a sibling segment for a nested one', () => {
    expect(isItemActive('/cameras-archive', '/cameras')).toBe(false)
    expect(isItemActive('/cameras/manage', '/cameras')).toBe(true)
  })
})

describe('leaving a stacked detail does not stack another overlay', () => {
  it('the bottom bar on a detail route dismisses to the tab, it does not navigate', () => {
    // Camera detail is `containedTransparentModal`. `router.navigate('/grids')`
    // from that stack PUSHES a second tab navigator on top of the camera.
    const src = read('src/navigation/BottomNavBar.tsx')
    expect(src).toContain('router.dismissTo(item.href)')
    expect(src).not.toContain('router.navigate(item.href)')
  })
})
