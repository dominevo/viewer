import { describe, expect, it } from 'vitest'
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { activeNavSegment, navItems, routeItems } from '../nav-items.js'
import { isStashableDeepLink } from '../pending-deep-link.js'

const ROOT = path.resolve(__dirname, '../../..')

describe('the Wall tab replaces the Grids tab (#1199)', () => {
  it('is the second bar entry, at /wall', () => {
    expect(navItems[1]).toMatchObject({ name: 'wall', href: '/wall', segment: '/wall' })
    expect(navItems.some((i) => i.name === 'grids')).toBe(false)
  })

  it('an open grid belongs to the Wall tab', () => {
    expect(activeNavSegment('/grid/4')).toBe('/wall')
  })

  it('/grids stays a hidden route that redirects, so an old link and bookmark still land', () => {
    expect(routeItems.some((i) => i.name === 'grids')).toBe(true)
    expect(navItems.some((i) => i.href === '/grids')).toBe(false)
    expect(readFileSync(path.join(ROOT, 'app/(app)/(tabs)/grids.tsx'), 'utf8')).toContain('<Redirect href="/wall" />')
  })

  it('a cold link to a named grid is kept: /wall?grid=<key>', () => {
    expect(isStashableDeepLink('/wall?grid=motion')).toBe(true)
    expect(existsSync(path.join(ROOT, 'app/(app)/(tabs)/wall.tsx'))).toBe(true)
  })

  it('the tab reads ?grid= before the remembered grid', () => {
    const src = readFileSync(path.join(ROOT, 'src/screens/WallScreen.tsx'), 'utf8')
    expect(src).toMatch(/gridParam[^\n]*\?\?[^\n]*lastKey|lastKey[^\n]*gridParam/)
  })
})
