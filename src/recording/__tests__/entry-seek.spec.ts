import { describe, expect, it } from 'vitest'

import { entrySeekStep } from '../entry-seek.js'

const AT = 1_763_000_000_000

describe('what became of the moment a camera page was opened at', () => {
  it('waits while the player has said nothing that settles it', () => {
    for (const embed of ['live', 'loading', 'error'] as const) expect(entrySeekStep({ entryMs: AT, embed, activeEpochMs: AT })).toBe('waiting')
  })
  it('landed once the picture of that moment is there', () => {
    for (const embed of ['playing', 'paused'] as const) expect(entrySeekStep({ entryMs: AT, embed, activeEpochMs: AT })).toBe('landed')
  })
  it('a gap there is an empty moment, before or after the page took the seek over', () => {
    expect(entrySeekStep({ entryMs: AT, embed: 'gap', activeEpochMs: null })).toBe('empty')
    expect(entrySeekStep({ entryMs: AT, embed: 'gap', activeEpochMs: AT })).toBe('empty')
  })
  it('a gap where the person has moved to since is not the entry', () => {
    expect(entrySeekStep({ entryMs: AT, embed: 'gap', activeEpochMs: AT - 60_000 })).toBe('landed')
  })
})
