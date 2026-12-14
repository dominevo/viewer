import { describe, expect, it } from 'vitest'
import { initialPageLayout, livePageLayout } from '../custom-layout-gate.js'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

describe('Custom layout toward an embed page', () => {
  it('never injects custom into the initial config', () => {
    expect(initialPageLayout('custom')).toBe('auto')
    expect(initialPageLayout(3)).toBe(3)
    expect(initialPageLayout('auto')).toBe('auto')
  })

  it('an old page (no setSizes in its ready report) stays on Auto', () => {
    expect(livePageLayout('custom', false)).toBe('auto')
  })

  it('a page that named setSizes receives custom', () => {
    expect(livePageLayout('custom', true)).toBe('custom')
    expect(livePageLayout(2, false)).toBe(2)
  })

  it('both hosts route through the gate', () => {
    for (const f of ['GridLiveEmbed.tsx', 'GridLiveEmbed.web.tsx']) {
      const src = readFileSync(join(__dirname, '..', f), 'utf8')
      expect(src).toContain('initialPageLayout(layout)')
      expect(src).toContain('livePageLayout(layout, hotSizes)')
    }
  })
})
