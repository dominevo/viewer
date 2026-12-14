/**
 * Every surface that subtracts the rail from the window hands the stored expanded choice to
 * `shellRailFootprint`; one that stops would lay out against a 72 pt rail beside a 260 pt one.
 */
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

import { SHELL_RAIL_EXPANDED_WIDTH, shellRailFootprint } from '../shell-rail-metrics.js'
import { selectRailExpanded } from '../../store/shell-rail-store.js'

const SRC = path.resolve(__dirname, '../..')
const read = (rel: string): string => readFileSync(path.join(SRC, rel), 'utf8')

describe('who subtracts the rail', () => {
  it('CameraDetailScreen passes the selected expanded state into the footprint input', () => {
    const src = read('screens/CameraDetailScreen.tsx')
    expect(src).toContain('useShellRailStore(selectRailExpanded)')
    expect(src).toMatch(/insetLeft: insets\.left, expanded: railExpanded/)
  })

  it('OnDemandPlayerHost passes it to shellRailFootprint', () => {
    const src = read('components/camera/OnDemandPlayerHost.tsx')
    expect(src).toContain('useShellRailStore(selectRailExpanded)')
    expect(src).toMatch(/shellRailFootprint\(\{ visible: railShown, insetLeft: safe\.left, expanded: railExpanded \}\)/)
  })

  it('an expanded rail takes the 260 pt, not 72, out of the window', () => {
    const expanded = selectRailExpanded({ expanded: true, hydrated: true })
    expect(shellRailFootprint({ visible: true, insetLeft: 0, expanded })).toBe(SHELL_RAIL_EXPANDED_WIDTH)
  })

  it('a stored choice not read yet counts as collapsed, and the rail draws a spacer meanwhile', () => {
    expect(selectRailExpanded({ expanded: true, hydrated: false })).toBe(false)
    expect(read('apps/ShellRail.tsx')).toContain('if (!hydrated) return')
  })
})

describe('the foot rows', () => {
  it('Activity and the avatar put their caption inside the pressable, so the whole row taps', () => {
    for (const rel of ['activity/ActivityButton.tsx', 'apps/ShellAvatarButton.tsx']) {
      const src = read(rel)
      expect(src.indexOf('caption.text')).toBeGreaterThan(src.indexOf('<Pressable'))
      expect(src.indexOf('caption.text')).toBeLessThan(src.indexOf('</Pressable>'))
    }
  })
})
