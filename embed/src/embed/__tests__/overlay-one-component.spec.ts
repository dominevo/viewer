import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const read = (p: string) => readFileSync(join(__dirname, '..', '..', p), 'utf8')

describe('one overlay component for the single view and a wall tile', () => {
  it('both mount TileOverlayStacks and neither stacks indicators itself', () => {
    for (const page of ['pages/EmbedPlayerPage.tsx', 'components/GridTilePlayer.tsx']) {
      const src = read(page)
      expect(src, page).toContain('<TileOverlayStacks')
      expect(src, page).toContain('<TileBoxLayers')
      expect(src, page).not.toContain('buildTileStacks')
      expect(src, page).not.toMatch(/<Tile(AudioMeter|Occupancy|MotionBadge|Stats|Viewers)\b/)
    }
  })

  it('the single view takes the playback source from the embed itself, never from the host', () => {
    const page = read('pages/EmbedPlayerPage.tsx')
    expect(page).toContain('useOverlayPlayback(')
    expect(page).not.toContain('setPlaybackValues')
  })
})
