import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { immersiveExitOrientation, wallIsImmersive } from '../wall-immersive'

const portrait = { width: 390, height: 844, screenMinSide: 390, isWeb: false, fullscreen: false }
const landscape = { ...portrait, width: 844, height: 390 }

/** The app-wide lock as the screen leaves it, driven the way GridViewScreen's effect drives it. */
function run(steps: readonly ('portrait' | 'landscape' | 'leave')[]): { locked: boolean; immersive: boolean }[] {
  let locked = false
  let wasImmersive = false
  const out: { locked: boolean; immersive: boolean }[] = []
  for (const step of steps) {
    const leaving = step === 'leave'
    const next = !leaving && wallIsImmersive(step === 'landscape' ? landscape : portrait)
    if (next) locked = false // unlockAsync on entering full screen
    if (wasImmersive && !next && immersiveExitOrientation({ cause: 'rotation', leaving, stillImmersive: next }) === 'restore') {
      locked = true // lockAsync(PORTRAIT_UP)
    }
    wasImmersive = next
    out.push({ locked, immersive: next })
  }
  return out
}

describe('immersive orientation lock', () => {
  it('portrait -> landscape -> portrait leaves rotation free, and a second landscape is immersive again', () => {
    const r = run(['portrait', 'landscape', 'portrait', 'landscape'])
    expect(r[2]).toEqual({ locked: false, immersive: false })
    expect(r[3]).toEqual({ locked: false, immersive: true })
  })
  it('leaving the screen restores the portrait lock', () => {
    expect(run(['landscape', 'leave'])[1].locked).toBe(true)
  })
  it("turning off a full screen the operator chose restores it; a rotation-driven end does not", () => {
    expect(immersiveExitOrientation({ cause: 'user', leaving: false, stillImmersive: false })).toBe('restore')
    expect(immersiveExitOrientation({ cause: 'rotation', leaving: false, stillImmersive: false })).toBe('none')
    expect(immersiveExitOrientation({ cause: 'user', leaving: false, stillImmersive: true })).toBe('none')
  })
})

describe('immersive wiring', () => {
  const grid = readFileSync('src/screens/GridViewScreen.tsx', 'utf8')
  const wall = readFileSync('src/screens/WallScreen.tsx', 'utf8')
  it('the screen consults the exit decision before locking', () => {
    expect(grid).toContain('immersiveExitOrientation(')
  })
  it('the Wall names the cause and hides the full-screen button in landscape', () => {
    expect(wall).toContain("immersiveCause={fullscreenChosen ? 'user' : 'rotation'}")
    expect(wall).toContain('fullscreenHidden={landscapeFull}')
  })
})

describe('immersive wall surface (planning#1258)', () => {
  const screen = readFileSync(join(__dirname, '..', '..', 'screens', 'GridViewScreen.tsx'), 'utf8')

  it('the picture ignores the side safe-area insets: no padding on the surface, nothing taken off the seed box', () => {
    expect(screen).not.toMatch(/paddingLeft:\s*sideInsets/)
    expect(screen).not.toMatch(/paddingRight:\s*sideInsets/)
    expect(screen).not.toMatch(/winW\s*-\s*sideInsets/)
    expect(screen).not.toContain('immersiveSideInsets')
  })

  it('the controls keep their insets', () => {
    expect(screen).toContain('safeBarInsets(insets)')
  })
})
