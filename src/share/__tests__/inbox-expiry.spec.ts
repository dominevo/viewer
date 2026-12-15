import { describe, expect, it } from 'vitest'

import { expiredInboxes, INBOX_MAX_AGE_MS } from '../inbox-expiry.js'

const NOW = 1_800_000_000_000

describe('expiredInboxes', () => {
  it('expires an inbox from the 24 h mark, not before', () => {
    const folders = [
      { id: 'fresh', modifiedMs: NOW - INBOX_MAX_AGE_MS + 1 },
      { id: 'edge', modifiedMs: NOW - INBOX_MAX_AGE_MS },
      { id: 'old', modifiedMs: NOW - 3 * INBOX_MAX_AGE_MS },
    ]
    expect(expiredInboxes(folders, NOW)).toEqual(['edge', 'old'])
  })

  it('expires an inbox whose age is unknown: nothing else would ever clean it', () => {
    expect(expiredInboxes([{ id: 'x', modifiedMs: null }], NOW)).toEqual(['x'])
  })

  it('honours another age limit and an empty list', () => {
    expect(expiredInboxes([{ id: 'a', modifiedMs: NOW - 61_000 }], NOW, 60_000)).toEqual(['a'])
    expect(expiredInboxes([], NOW)).toEqual([])
  })
})
