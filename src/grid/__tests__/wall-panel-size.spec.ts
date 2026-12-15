/**
 * planning#1258 — the Wall's timeline panel is resizable, remembered per
 * orientation, and while it is open the grid re-packs without forced sizes.
 */
import { describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { gridWallPush } from '../grid-timeline-surface.js'
import {
  PANEL_MIN_HEIGHT,
  PANEL_MIN_WIDTH,
  WALL_MIN_HEIGHT,
  WALL_MIN_WIDTH,
  DRAWER_MIN_WIDTH,
  clampDrawerWidth,
  clampPanelHeight,
  clampPanelWidth,
  isWallPanelCompact,
  parseWallPanelSizes,
  WALL_PANEL_COMPACT_BELOW,
  wallGridInputs,
  wallStackHeightFor,
} from '../wall-panel-size.js'

const src = (...p: string[]): string => readFileSync(join(__dirname, '..', '..', ...p), 'utf8')

describe('panel clamps', () => {
  it('the width never leaves the wall less than its minimum, nor the panel less than its own', () => {
    expect(clampPanelWidth(9999, 1200)).toBe(1200 - WALL_MIN_WIDTH)
    expect(clampPanelWidth(10, 1200)).toBe(PANEL_MIN_WIDTH)
    expect(clampPanelWidth(400, 1200)).toBe(400)
  })
  it('a window too small for both minimums keeps the panel minimum (never negative)', () => {
    expect(clampPanelWidth(400, 500)).toBe(PANEL_MIN_WIDTH)
  })
  it('the height is clamped the same way', () => {
    expect(clampPanelHeight(9999, 800)).toBe(800 - WALL_MIN_HEIGHT)
    expect(clampPanelHeight(5, 800)).toBe(PANEL_MIN_HEIGHT)
  })
})

describe('wallStackHeightFor', () => {
  it('without a stored size it is the old fixed fraction', () => {
    expect(wallStackHeightFor(undefined, 1000)).toBe(620)
  })
  it('a stored panel height leaves the rest to the wall, clamped', () => {
    expect(wallStackHeightFor(500, 1000)).toBe(500)
    expect(wallStackHeightFor(5000, 1000)).toBe(WALL_MIN_HEIGHT)
  })
})

describe('wallGridInputs — the grid while the panel is open', () => {
  const sizes = { '3': 2 }
  it('closed: the stored layout and sizes', () => {
    expect(wallGridInputs('custom', sizes, false)).toEqual({ layout: 'custom', sizes })
  })
  it('open: custom becomes auto and no size is forced', () => {
    expect(wallGridInputs('custom', sizes, true)).toEqual({ layout: 'auto', sizes: {} })
  })
  it('open: a column count stays', () => {
    expect(wallGridInputs(3, sizes, true).layout).toBe(3)
  })
})

describe('stored sizes', () => {
  it('keeps finite positive numbers per layout mode and ignores the old per-orientation keys', () => {
    expect(parseWallPanelSizes(JSON.stringify({ wide: 420, fill: 'x', stack: 300, landscape: 500, extra: 1 }))).toEqual({ wide: 420, stack: 300 })
    expect(parseWallPanelSizes('nope')).toEqual({})
    expect(parseWallPanelSizes(null)).toEqual({})
  })
})

describe('drag to persist (store round trip)', () => {
  it('a released drag is written once and read back per layout mode, never across modes', async () => {
    const mem = new Map<string, string>()
    vi.resetModules()
    vi.doMock('@react-native-async-storage/async-storage', () => ({
      default: {
        getItem: async (k: string) => mem.get(k) ?? null,
        setItem: async (k: string, v: string) => void mem.set(k, v),
      },
    }))
    const { useWallPanelStore, WALL_PANEL_STORAGE_KEY } = await import('../../store/wall-panel-store.js')
    useWallPanelStore.getState().setSize('wide', 410)
    useWallPanelStore.getState().setSize('stack', 260)
    await Promise.resolve()
    expect(JSON.parse(mem.get(WALL_PANEL_STORAGE_KEY) ?? '{}')).toEqual({ wide: 410, stack: 260 })

    vi.resetModules()
    const again = await import('../../store/wall-panel-store.js')
    await again.useWallPanelStore.getState().hydrate()
    const sizes = again.useWallPanelStore.getState().sizes
    expect(sizes.wide).toBe(410)
    expect(sizes.stack).toBe(260)
    expect(sizes.fill).toBeUndefined()
    vi.doUnmock('@react-native-async-storage/async-storage')
  })
})

describe('wiring', () => {
  const screen = src('screens', 'GridViewScreen.tsx')
  it('the screen uses the stored size, the resolved grid inputs and the handle', () => {
    expect(screen).toContain('wallGridInputs(')
    expect(src('components', 'grid', 'GridWallTimeline.tsx')).toContain('<WallPanelResizeHandle')
    expect(screen).toContain('wallStackHeightFor(')
    expect(screen).not.toMatch(/wallStackHeight=\{gridWallStackHeight\(/)
    expect(screen).not.toMatch(/layout=\{options\.layout\}\s*\n\s*sizes=\{tileSizes\}/)
  })
  it('the stored key is declared as a device-level key', () => {
    expect(src('store', 'storage-levels.ts')).toMatch(/@dominevo\/v2\/wall-panel.*level: 'device'/)
  })
  it('the handle keeps one gesture through a drag (size and callback read through refs)', () => {
    const h = src('components', 'grid', 'WallPanelResizeHandle.tsx')
    expect(h).toContain('sizeRef.current')
    expect(h).toMatch(/\[vertical\],/)
  })
  it('the handle has an accessible label and both locales carry the strings', () => {
    expect(src('components', 'grid', 'WallPanelResizeHandle.tsx')).toContain('accessibilityLabel')
    for (const l of ['en', 'it']) {
      const json = JSON.parse(readFileSync(join(__dirname, '..', '..', '..', 'locales', `${l}.json`), 'utf8')) as Record<string, unknown>
      expect(JSON.stringify(json)).toContain('resizePanel')
    }
  })
})

describe('the phone-landscape drawer (fill)', () => {
  it('is clamped between its own minimum and what leaves the wall its minimum', () => {
    expect(clampDrawerWidth(10, 844)).toBe(DRAWER_MIN_WIDTH)
    expect(clampDrawerWidth(9999, 844)).toBe(844 - WALL_MIN_WIDTH)
    expect(clampDrawerWidth(300, 844)).toBe(300)
  })
  it('the wall is pushed aside by the dragged width (the drawer takes space, it does not overlay)', () => {
    expect(gridWallPush({ shape: 'fill', chromeHidden: false, windowWidth: 844, railWidth: 0, drawerWidth: 400 })).toBe(400)
    expect(gridWallPush({ shape: 'fill', chromeHidden: true, windowWidth: 844, railWidth: 0, drawerWidth: 400 })).toBe(0)
  })
  it('wiring: the grip, the overlay width and the screen use it', () => {
    expect(src('components', 'grid', 'GridWallTimeline.tsx')).toMatch(/layoutMode === 'fill'/)
    expect(src('components', 'camera', 'theater', 'LandscapeTimelineOverlay.tsx')).toContain('width?: number')
    expect(src('screens', 'GridViewScreen.tsx')).toContain('clampDrawerWidth(')
  })
})

describe('compact timeline threshold (planning#1260)', () => {
  it('is compact strictly below 360 on the drag axis, in every shape the panel takes', () => {
    for (const shape of ['stack', 'wide', 'fill'] as const) {
      expect(isWallPanelCompact(shape, WALL_PANEL_COMPACT_BELOW - 1), shape).toBe(true)
      expect(isWallPanelCompact(shape, WALL_PANEL_COMPACT_BELOW), shape).toBe(false)
      expect(isWallPanelCompact(shape, 900), shape).toBe(false)
    }
    expect(WALL_PANEL_COMPACT_BELOW).toBe(360)
  })

  it('the panel minimum is inside the compact range, so the smallest panel is never a cramped full timeline', () => {
    expect(PANEL_MIN_HEIGHT).toBeLessThan(WALL_PANEL_COMPACT_BELOW)
    expect(PANEL_MIN_WIDTH).toBeLessThan(WALL_PANEL_COMPACT_BELOW)
  })

  it('an unmeasured size, or a shape without a panel, is the full timeline', () => {
    expect(isWallPanelCompact('stack', undefined)).toBe(false)
    expect(isWallPanelCompact('stack', Number.NaN)).toBe(false)
    expect(isWallPanelCompact('stack', 0)).toBe(false)
    expect(isWallPanelCompact('portrait' as never, 200)).toBe(false)
  })

  it('the Wall passes the grip size, and nothing else does', () => {
    expect(src('components/grid/GridWallTimeline.tsx')).toContain('compact={isWallPanelCompact(layoutMode, resize?.size)}')
    expect(src('screens/CameraDetailScreen.tsx')).not.toMatch(/compact=\{/)
  })
})
