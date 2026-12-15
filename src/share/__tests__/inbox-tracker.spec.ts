import { describe, expect, it } from 'vitest'

import { createInboxTracker } from '../inbox-tracker.js'

describe('inbox tracker', () => {
  it('names the inbox only when its LAST handle is released', () => {
    const tracker = createInboxTracker()
    tracker.track('inbox-1', ['h1', 'h2', 'h3'])
    expect(tracker.release('h1')).toBeNull()
    expect(tracker.release('h3')).toBeNull()
    expect(tracker.held('inbox-1')).toBe(true)
    expect(tracker.release('h2')).toBe('inbox-1')
    expect(tracker.held('inbox-1')).toBe(false)
  })

  it('keeps inboxes apart and ignores a handle it never tracked or a second release', () => {
    const tracker = createInboxTracker()
    tracker.track('a', ['a1'])
    tracker.track('b', ['b1'])
    expect(tracker.release('picked-elsewhere')).toBeNull()
    expect(tracker.release('a1')).toBe('a')
    expect(tracker.release('a1')).toBeNull()
    expect(tracker.held('b')).toBe(true)
  })

  it('knows which handles are live and forgets all on clear', () => {
    const tracker = createInboxTracker()
    tracker.track('a', ['a1', 'a2'])
    tracker.release('a1')
    expect(tracker.live('a1')).toBe(false)
    expect(tracker.live('a2')).toBe(true)
    tracker.clear()
    expect(tracker.live('a2')).toBe(false)
    expect(tracker.held('a')).toBe(false)
  })
})
