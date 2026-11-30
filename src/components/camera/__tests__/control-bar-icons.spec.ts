import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { controlBarIcons } from '../FloatingControlBar.js'

/**
 * The operator could not tell GO BACK from HIDE THE BAR: both were a chevron
 * pointing left on a left-edge bar. Back is an arrow, hide and show are the
 * panel glyphs of the bar's own edge — three different icons on every edge.
 */
const EDGES = ['left', 'right', 'top', 'bottom', null] as const

describe('controlBarIcons', () => {
  for (const edge of EDGES) {
    it(`back, hide and show are three different icons on the ${String(edge)} edge`, () => {
      const { back, hide, show } = controlBarIcons(edge)
      expect(new Set([back, hide, show]).size).toBe(3)
    })
  }

  it('hide and show differ between the edges, so each follows its own side', () => {
    const hides = new Set(['left', 'right', 'top', 'bottom'].map((e) => controlBarIcons(e as 'left').hide))
    expect(hides.size).toBe(4)
  })
})

describe('the bar draws its arrows through controlBarIcons', () => {
  const source = readFileSync(join(__dirname, '..', 'FloatingControlBar.tsx'), 'utf8')
  it('no chevron is left on the bar', () => {
    expect(source).not.toMatch(/Chevron(Left|Right|Down)/)
  })
  it('back, hide and show all come from the one table', () => {
    expect(source).toContain('controlBarIcons(edge).back')
    expect(source).toContain('const { hide: HideIcon } = controlBarIcons(edge)')
    expect(source).toContain('const { show: ExpandIcon } = controlBarIcons(edge)')
  })
})
