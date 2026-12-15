import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

/**
 * A wall's audio is the wall's (planning#1260): a toggle on a wall must not
 * write the camera's own remembered audio choice, and a camera's quality must
 * not seed a wall. Source assertions — vitest runs `node` with no renderer.
 */
const read = (rel: string): string => readFileSync(join(process.cwd(), 'src', rel), 'utf8')

describe('a wall writes no per-camera setting', () => {
  for (const file of ['screens/GridViewScreen.tsx', 'screens/camera-detail/WorkspaceStage.tsx']) {
    it(`${file} never calls setCameraAudioOn or setCameraQuality`, () => {
      const src = read(file)
      expect(src).not.toContain('setCameraAudioOn')
      expect(src).not.toContain('setCameraQuality')
      expect(src).not.toContain('useCameraLocalStore')
    })
  }
})

describe('a camera seeds no wall', () => {
  it('the workspace wall primary carries no quality', () => {
    const src = read('screens/CameraDetailScreen.tsx')
    expect(src).toMatch(/useMemo<WorkspaceWallPrimary>\(\s*\(\) => \(\{ highlight:/)
  })
})
