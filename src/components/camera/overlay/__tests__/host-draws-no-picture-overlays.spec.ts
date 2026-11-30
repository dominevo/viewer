import { describe, it, expect } from 'vitest'
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'

/**
 * The boxes over the picture are the embed's (`TileBoxLayers`, shared by the
 * single view and a wall tile). The host draws none: a second copy over the
 * picture is how a box showed twice, and how the two drifted apart.
 */
const ROOT = process.cwd()
const read = (...p: string[]): string => readFileSync(join(ROOT, ...p), 'utf8')

const DELETED = [
  'MotionBoxesOverlay',
  'MotionRegionsOverlay',
  'StationaryBoxesOverlay',
  'DiscardedBoxesOverlay',
]

function sources(dir: string): string[] {
  const out: string[] = []
  for (const name of readdirSync(dir)) {
    const path = join(dir, name)
    if (name === '__tests__' || name === 'node_modules') continue
    if (statSync(path).isDirectory()) out.push(...sources(path))
    else if (/\.tsx?$/.test(name)) out.push(path)
  }
  return out
}

describe('the host renders no picture overlays', () => {
  it.each(DELETED)('%s no longer exists in the app', (name) => {
    expect(existsSync(join(ROOT, 'src', 'components', 'camera', `${name}.tsx`))).toBe(false)
  })

  it('nothing in the app mounts or imports one', () => {
    for (const file of sources(join(ROOT, 'src'))) {
      const src = readFileSync(file, 'utf8')
      for (const name of DELETED) expect(src, `${file} mentions ${name}`).not.toMatch(new RegExp(`\\b${name}\\b`))
    }
  })

  it('the host has no live feed hook for the boxes either', () => {
    const screen = read('src', 'screens', 'CameraDetailScreen.tsx')
    for (const hook of ['useDiscardedDetections', 'useMotionRegions', 'useLiveDetections']) {
      expect(screen).not.toContain(hook)
    }
  })

  it('the embed draws them, from both pages', () => {
    for (const page of ['pages/EmbedPlayerPage.tsx', 'components/GridTilePlayer.tsx']) {
      expect(read('embed', 'src', page), page).toContain('<TileBoxLayers')
    }
  })
})
