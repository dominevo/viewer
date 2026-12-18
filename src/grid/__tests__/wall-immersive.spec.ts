import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { shouldRestorePortraitLock } from '../../hooks/sidebar-rules'
import { wallIsImmersive, wallRotationImmersive } from '../wall-immersive'

const base = { isWeb: false, fullscreen: false }

describe('wallIsImmersive', () => {
  it('is on for a phone in landscape', () => {
    expect(wallIsImmersive({ ...base, width: 844, height: 390, screenMinSide: 390 })).toBe(true)
  })
  it('is off for a phone in portrait: header and tab bar stay', () => {
    expect(wallIsImmersive({ ...base, width: 390, height: 844, screenMinSide: 390 })).toBe(false)
  })
  it('is off for a tablet in landscape and a desktop window', () => {
    expect(wallIsImmersive({ ...base, width: 1194, height: 834, screenMinSide: 834 })).toBe(false)
    expect(wallIsImmersive({ ...base, width: 1440, height: 900, screenMinSide: 900, isWeb: true })).toBe(false)
  })
  it('is on whenever the operator chose full screen', () => {
    expect(wallIsImmersive({ ...base, fullscreen: true, width: 1194, height: 834, screenMinSide: 834 })).toBe(true)
  })
})

describe('wallRotationImmersive (planning#1356)', () => {
  const tabletLandscape = { ...base, width: 1194, height: 834, screenMinSide: 834 }
  it('is never on for a tablet, in either orientation', () => {
    expect(wallRotationImmersive(tabletLandscape)).toBe(false)
    expect(wallRotationImmersive({ ...tabletLandscape, width: 834, height: 1194 })).toBe(false)
  })
  it('stays on for a phone in landscape, so its toggle stays hidden', () => {
    expect(wallRotationImmersive({ ...base, width: 844, height: 390, screenMinSide: 390 })).toBe(true)
  })
  it('a tablet enters and leaves full screen only through the choice', () => {
    expect(wallIsImmersive({ ...tabletLandscape, fullscreen: true })).toBe(true)
    expect(wallIsImmersive({ ...tabletLandscape, fullscreen: false })).toBe(false)
  })
  it('a tablet leaves the orientation unlocked on exit; only a phone gets the portrait lock back', () => {
    expect(shouldRestorePortraitLock({ screenMinSide: 834, isWeb: false })).toBe(false)
    expect(shouldRestorePortraitLock({ screenMinSide: 390, isWeb: false })).toBe(true)
  })
})

describe('Wall tablet wiring (planning#1356)', () => {
  const wall = readFileSync(join(__dirname, '..', '..', 'screens', 'WallScreen.tsx'), 'utf8')
  const grid = readFileSync(join(__dirname, '..', '..', 'screens', 'GridViewScreen.tsx'), 'utf8')
  it('the toggle is hidden by the rotation decision alone, which a tablet never takes', () => {
    expect(wall).toContain('const landscapeFull = wallRotationImmersive(viewport)')
    expect(wall).toContain('fullscreenHidden={landscapeFull}')
  })
  it('the only lockAsync is behind the phone-only portrait restore', () => {
    expect(grid.match(/ScreenOrientation\.lockAsync\(/g)).toHaveLength(1)
    expect(grid).toMatch(/shouldRestorePortraitLock\([^)]*\)\) \{\s*void ScreenOrientation\.lockAsync/)
  })
  it('both screens feed the tablet idiom into the decision', () => {
    expect(wall).toContain('tabletIdiom: deviceIsTabletIdiom() }')
    expect(grid).toContain('const tabletIdiom = tab !== undefined && deviceIsTabletIdiom()')
    expect(grid).toContain("isWeb: Platform.OS === 'web', tabletIdiom })")
  })
})

describe('the tablet idiom on the Wall (planning#1356: iPad mini, 744 pt, under the 768 floor)', () => {
  const mini = { ...base, screenMinSide: 744 }
  const miniPortrait = { ...mini, width: 744, height: 1133 }
  const miniLandscape = { ...mini, width: 1133, height: 744 }
  it('without the idiom the iPad mini is read as a phone: the rotation rule applies', () => {
    expect(wallRotationImmersive(miniLandscape)).toBe(true)
  })
  it('with the idiom it is a tablet: no rotation full screen in either orientation', () => {
    expect(wallRotationImmersive({ ...miniLandscape, tabletIdiom: true })).toBe(false)
    expect(wallRotationImmersive({ ...miniPortrait, tabletIdiom: true })).toBe(false)
    expect(wallIsImmersive({ ...miniLandscape, tabletIdiom: true })).toBe(false)
    expect(wallIsImmersive({ ...miniLandscape, tabletIdiom: true, fullscreen: true })).toBe(true)
  })
  it('a real phone keeps the rotation rule, idiom absent or false', () => {
    const phone = { ...base, width: 844, height: 390, screenMinSide: 390 }
    expect(wallRotationImmersive({ ...phone, tabletIdiom: false })).toBe(true)
  })
  it('the idiom never restores the portrait lock on exit; the same size without it does', () => {
    expect(shouldRestorePortraitLock({ screenMinSide: 744, isWeb: false })).toBe(true)
    expect(shouldRestorePortraitLock({ screenMinSide: 744, isWeb: false, tabletIdiom: true })).toBe(false)
  })
})
