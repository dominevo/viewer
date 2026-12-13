import { describe, expect, it } from 'vitest'

import { Layers } from '../../lib/icons.js'
import { appIconFor } from '../app-icons.js'

describe('an icon is data: the hub sends a name, the shell maps it', () => {
  it('maps the names the hub sends', () => {
    expect(appIconFor('bell')).not.toBe(Layers)
    expect(appIconFor('Line-Chart')).toBe(appIconFor('chart-line'))
    // the media plugin's empty states (Home, Search)
    expect(appIconFor('clapperboard')).not.toBe(Layers)
    expect(appIconFor('search')).not.toBe(Layers)
  })
  it('resolves any key of the full icon catalog, not only the bundled few', () => {
    for (const name of ['users', 'server', 'shield']) {
      expect(appIconFor(name)).not.toBe(Layers)
      expect(appIconFor(name)).toBe(appIconFor(name))
    }
    expect(appIconFor('users')).not.toBe(appIconFor('server'))
  })
  it('a name it does not know is the neutral glyph, never a crash', () => {
    expect(appIconFor('definitely-not-an-icon')).toBe(Layers)
    expect(appIconFor('')).toBe(Layers)
  })
})
