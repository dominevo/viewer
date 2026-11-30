import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { withTileName } from '../tile-name'

describe('the tile name is the shared cameraName row', () => {
  it('showName on: the row is placed at the camera anchor, not faded, with the camera text', () => {
    const o = withTileName({ cameraName: 'bottom-left', fade: ['cameraName', 'doorbell'] }, { showName: true, name: 'Porta' })
    expect(o.cameraName).toBe('bottom-left')
    expect(o.fade).toEqual(['doorbell'])
    expect(o.cameraNameText).toBe('Porta')
  })

  it('showName off: the row follows the controls (fade), so it is still named on tap', () => {
    const o = withTileName(undefined, { showName: false, name: 'Porta' })
    expect(o.cameraName).toBe('top-left')
    expect(o.fade).toEqual(['cameraName'])
  })

  it('keeps the local rename the app sent, never the tile prop or an id', () => {
    const o = withTileName({ cameraNameText: 'Ingresso' }, { showName: true, name: 'cam 7' })
    expect(o.cameraNameText).toBe('Ingresso')
  })
})

const read = (p: string) => readFileSync(join(__dirname, '..', '..', p), 'utf8')

describe('a wall tile mounts the single view parts', () => {
  const tile = read('components/GridTilePlayer.tsx')
  it('has no name bar of its own', () => {
    expect(tile).not.toContain('Name bar')
    expect(tile).not.toMatch(/\{name\}/)
  })
  it('hands the stacks the tile real controls, pause and scale', () => {
    expect(tile).toMatch(/<TileOverlayStacks[\s\S]*controlsVisible=\{controlsOn\}[\s\S]*livePaused=\{paused\}[\s\S]*scale=\{stackScale\}/)
    expect(tile).not.toContain('{!paused ? (')
  })
  it('both pages draw the one highlight border', () => {
    for (const page of ['components/GridTilePlayer.tsx', 'pages/EmbedPlayerPage.tsx']) {
      expect(read(page), page).toContain('<TileHighlightBorder')
      expect(read(page), page).not.toContain('boxShadow')
    }
    expect(read('components/TileHighlightBorder.tsx')).toContain("transform: 'translateZ(0)'")
  })
})
