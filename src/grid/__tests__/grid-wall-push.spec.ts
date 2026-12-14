/**
 * planning#1239 — the wall's width against the timeline panel.
 *
 * Collapsed, the wall has the whole window and nothing of the panel is drawn;
 * open, the panel takes its width and the wall is pushed aside (not covered).
 */
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { gridWallPush, gridWallSlotStyle, gridWallWidth } from '../grid-timeline-surface.js'
import { drawerWidth } from '../../components/camera/theater/landscape-drawer-geometry.js'

const read = (...p: string[]): string => readFileSync(join(__dirname, '..', '..', ...p), 'utf8')

describe('gridWallWidth', () => {
  it.each([
    ['fill', 844],
    ['fill', 932],
    ['wide', 1024],
    ['wide', 1366],
  ] as const)('%s at %ipt: collapsed = the full window', (shape, windowWidth) => {
    expect(gridWallWidth({ shape, chromeHidden: true, windowWidth, railWidth: 380 })).toBe(windowWidth)
  })

  it('fill, open: the window minus the drawer', () => {
    expect(gridWallWidth({ shape: 'fill', chromeHidden: false, windowWidth: 844, railWidth: 380 })).toBe(
      844 - drawerWidth(844),
    )
  })

  it('wide, open: the window minus the rail', () => {
    expect(gridWallWidth({ shape: 'wide', chromeHidden: false, windowWidth: 1024, railWidth: 380 })).toBe(644)
  })

  it('stack gives no width up, open or not', () => {
    expect(gridWallPush({ shape: 'stack', chromeHidden: false, windowWidth: 390, railWidth: 380 })).toBe(0)
  })
})

describe('the fill wall slot', () => {
  it('is pushed aside by the open panel and untouched when collapsed', () => {
    expect(gridWallSlotStyle('fill', 0, false, 281).marginRight).toBe(281)
    expect(gridWallSlotStyle('fill', 0, true, 0).marginRight).toBeUndefined()
  })
})

describe('wiring', () => {
  it('the closed drawer is clipped, so it cannot show in a padded parent', () => {
    expect(read('components/camera/theater/LandscapeTimelineOverlay.tsx')).toMatch(
      /root: \{[^}]*overflow: 'hidden'/s,
    )
  })

  it('the Wall drives the drawer with the chrome flag', () => {
    const src = read('components/grid/GridWallTimeline.tsx')
    expect(src).toContain('drawerExpanded={!chromeHidden}')
    expect(src).toContain('gridWallPush')
  })
})
