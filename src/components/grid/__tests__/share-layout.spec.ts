import { describe, expect, it } from 'vitest'
import { layoutToChoice } from '../share-layout.js'
import { resolveGridLayout } from '../../../store/grid-local-store.js'

describe('share layout seed', () => {
  it('shares Custom as Auto', () => expect(layoutToChoice('custom')).toBe('auto'))
  it('keeps N columns', () => expect(layoutToChoice(3)).toBe('3'))
  it('seeds from the current orientation: portrait Custom shares as Auto, landscape 3 as 3', () => {
    const entry = { layout: 3 as const, layoutPortrait: 'custom' as const }
    expect(layoutToChoice(resolveGridLayout(entry, 'portrait'))).toBe('auto')
    expect(layoutToChoice(resolveGridLayout(entry, 'landscape'))).toBe('3')
  })
})
