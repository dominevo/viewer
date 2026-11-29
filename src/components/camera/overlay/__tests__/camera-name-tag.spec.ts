import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const src = readFileSync(join(process.cwd(), 'src/components/camera/overlay/CameraNameTag.tsx'), 'utf8')
const screen = readFileSync(join(process.cwd(), 'src/screens/CameraDetailScreen.tsx'), 'utf8')
const tile = readFileSync(join(process.cwd(), 'src/components/grid/GridTile.tsx'), 'utf8')

describe('the camera name tag', () => {
  it('is drawn on an OPAQUE glass surface, never the see-through dense one', () => {
    expect(src).toMatch(/<GlassSurface[^>]*\bopaque\b/)
    expect(src).not.toMatch(/<GlassSurface[^>]*\bdense\b/)
  })
  it('is the one tag of the single camera and of every grid tile', () => {
    expect(screen).toContain('<CameraNameTag')
    expect(tile).toContain('<CameraNameTag')
  })
})
