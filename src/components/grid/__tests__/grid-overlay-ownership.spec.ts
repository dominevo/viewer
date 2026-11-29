/**
 * Source guards for the two grid properties this repo has no renderer to test:
 * WHO offers an overlay, and WHERE the black pixels go.
 *
 *  1. ONE MENU PER OVERLAY. The grid's control bar and a cell's view-options
 *     menu both offered the highlight border, its triggers, the box scale and
 *     the cluster label — the bar against the GRID's document, the cell against
 *     the CAMERA's prefs. The cell now hides them, and neither side decides
 *     which rows those are: `grid/view-options-scope` does. A host that answers
 *     the question locally (`context === 'grid-cell' ? …`) is the divergence
 *     starting again, one file at a time.
 *  2. THE BLOCK IS CENTRED, NOT WRAPPED. Both walls (native and embed) lay out
 *     the contiguous block the layout publishes. A `flexWrap` container hands
 *     its leftover cross-axis space to its LINES, which is precisely how two
 *     portrait cameras ended up with the biggest black band between them.
 */
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const SRC = join(process.cwd(), 'src')
const CAMERA_OVERLAY = join(SRC, 'components', 'camera', 'overlay')
const SURFACE = join(SRC, 'components', 'camera', 'CameraViewOptionsSurface.tsx')
const SECTIONS = join(SRC, 'components', 'camera', 'theater', 'TimelineOverlayPanel.tsx')
const THEATER_PANEL = join(SRC, 'components', 'camera', 'theater', 'TimelineViewOptionsPanel.tsx')
const CELL_OVERLAY = join(SRC, 'components', 'grid', 'GridCellPanelOverlay.tsx')
const BAR_MENU = join(SRC, 'components', 'grid', 'GridMenuPanel.tsx')
const SCREEN = join(SRC, 'screens', 'GridViewScreen.tsx')
const HOST_EMBED = join(SRC, 'grid-embed', 'GridLiveEmbed.tsx')
const EMBED_PAGE = join(process.cwd(), 'embed', 'src', 'pages', 'EmbedGridPage.tsx')
const EMBED_TILE = join(process.cwd(), 'embed', 'src', 'components', 'GridTilePlayer.tsx')
const EMBED_CONFIG_SCHEMA = join(process.cwd(), 'embed', 'src', 'embed', 'embed-grid-config.ts')
const EMBED_WALL = join(process.cwd(), 'embed', 'src', 'components', 'GridWallSurface.tsx')
const EMBED_LAYOUT = join(process.cwd(), 'embed', 'src', 'embed', 'grid-layout.ts')

/** Strip block and line comments — a guard must police CODE, not the prose that
 *  explains what it forbids. */
function code(file: string): string {
  return readFileSync(file, 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '')
}

describe('one menu per overlay', () => {
  it('every host of the shared sections declares WHERE it is mounted', () => {
    expect(code(THEATER_PANEL)).toContain('context="single"')
    expect(code(BAR_MENU)).toContain('context="grid"')
  })

  it('the surface and its sections ask the shared list, not the context', () => {
    const surface = code(SURFACE)
    expect(surface).toContain("from '../../grid/view-options-scope.js'")
    expect(surface).toContain("isRowVisible('clusterLabel', context)")

    const sections = code(SECTIONS)
    expect(sections).toContain("from '../../../grid/view-options-scope.js'")
    expect(sections).toContain('isRowVisible(row, context)')
    expect(sections).not.toContain("=== 'grid-cell'")
  })

  it('the grid has ONE overlay menu: the single view\'s sections on the grid document', () => {
    const bar = code(BAR_MENU)
    expect(bar).toContain('<OverlaySettingsSections')
    expect(bar).toContain('config={overlay}')
  })

  it('the per-camera menu draws the same group headers', () => {
    const sections = code(SECTIONS)
    expect(sections).toContain('GROUP_HEADER_KEY.detection')
    expect(sections).toContain('GROUP_HEADER_KEY.liveIndicators')
    expect(sections).toContain('GROUP_HEADER_KEY.sensors')
    expect(code(SURFACE)).toContain('GROUP_HEADER_KEY.timeline')
    expect(code(SURFACE)).toContain('GROUP_HEADER_KEY.management')
  })

  it('a cell has no view-options menu of its own any more', () => {
    expect(code(CELL_OVERLAY)).not.toContain('CameraViewOptionsSurface')
    expect(code(CELL_OVERLAY)).not.toContain('HighlightTriggerRows')
  })
})

describe('what the cell menu offers, the TILE draws', () => {
  /**
   * The rule that replaced the hidden `unpainted` class. A row the per-camera
   * menu offers in a grid must be painted by BOTH walls — the native one and
   * the hosted embed — or the operator is turning on something invisible.
   */
  it('the embed tile paints the whole per-device set, from the per-device config', () => {
    const tile = code(EMBED_TILE)
    expect(tile).toContain('<TileMotionRegionsOverlay')
    // The indicators are the ONE overlay component, shared with the single view.
    expect(tile).toContain('<TileOverlayStacks')
    const stacks = code(join(process.cwd(), 'embed', 'src', 'components', 'TileOverlayStacks.tsx'))
    expect(stacks).toContain('<TileMotionBadge')
    expect(stacks).toContain('<TileAudioMeter')
    expect(stacks).toContain('<TileOccupancy')
    expect(stacks).toContain('<TileStats')
    expect(tile).toContain('showMotion && !paused')
    // Placement is the single view's stacking, not a private corner per indicator.
    expect(stacks).toContain('buildTileStacks(overlay, reserved, controlsVisible)')
    expect(code(join(process.cwd(), 'embed', 'src', 'embed', 'tile-stack.ts'))).toContain('buildStacks(items, userOrder)')
  })

  it('the protocol carries the per-device map, and the host pushes it', () => {
    expect(code(EMBED_CONFIG_SCHEMA)).toContain('overlays: z.record(z.string(), tileOverlaySchema)')
    expect(code(EMBED_PAGE)).toContain('overlay={overlays[String(deviceId)]}')
    expect(code(EMBED_PAGE)).toContain("case 'setOverlays':")
    const host = code(HOST_EMBED)
    expect(host).toContain("kind: 'setOverlays'")
    // Keyed by the SERIALISED map: the host rebuilds it every render, and an
    // identical map must not cross the bridge again.
    expect(host).toContain('const overlaysKey = JSON.stringify(overlays ?? {})')
    expect(code(SCREEN)).toContain('buildTileOverlayMap(')
  })
})

describe('the wall centres a contiguous block', () => {
  it('the embed wall does the same, on its own bundle', () => {
    // The rows moved into `GridWallSurface` when the tiles became siblings of
    // one parent (a camera joining the wall must not re-parent the others), but
    // the block is still exactly its cells and still not a wrap container.
    const wall = code(EMBED_WALL)
    // The geometry moved once more, into `resolveWall`: a cell the operator
    // resized changes where every OTHER cell sits, so the surface takes the
    // wall already resolved instead of deriving it from a uniform cell size it
    // no longer has. The block is still exactly its cells, and still not a wrap
    // container.
    expect(wall).toContain('width: wall.wallW, height: wall.wallH')
    expect(wall).not.toContain('flexWrap')
    expect(wall).not.toContain('flex-wrap')
    // …and with no custom span `resolveWall` still DELEGATES to the flat
    // placement, which still derives its rows from the same helper the native
    // wall uses — so an unarranged wall and the native one cannot disagree.
    const layout = code(EMBED_LAYOUT)
    expect(layout).toContain('splitIntoRows(devices, grid.cols)')
    expect(layout).toContain('placements: computeTilePlacements(devices, grid)')
    expect(code(EMBED_PAGE)).toContain('<GridWallSurface')
  })
})
