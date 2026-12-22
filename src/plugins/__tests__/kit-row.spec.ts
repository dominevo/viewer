import { describe, expect, it } from 'vitest'

import { appIconFor } from '../../apps/app-icons.js'
import { Layers } from '../../lib/icons.js'

describe('kit Row icon name', () => {
  it('an unknown catalog icon name draws the neutral Layers glyph, not nothing', () => {
    expect(appIconFor('no-such-icon-name')).toBe(Layers)
  })
})
