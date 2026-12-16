import { describe, expect, it } from 'vitest'
import { draftWithSpan, sameDraft, spansToCommit } from '../workspace-span-edit.js'

describe('workspace span edit', () => {
  it('1x1 clears a tile', () => {
    const d = draftWithSpan({}, 7, { cw: 2, ch: 1 })
    expect(d).toEqual({ '7': { cw: 2, ch: 1 } })
    expect(draftWithSpan(d, 7, { cw: 1, ch: 1 })).toEqual({})
  })
  it('an untouched draft commits nothing, even with an automatic primary span in it', () => {
    const base = { '1': { cw: 3, ch: 3 } }
    expect(spansToCommit(base, base, [1, 2])).toEqual([])
    expect(sameDraft(base, { '1': { cw: 3, ch: 3 } })).toBe(true)
  })
  it('a change commits every camera on the wall, keeping the primary size it had', () => {
    const base = { '1': { cw: 3, ch: 3 } }
    const draft = draftWithSpan(base, 2, { cw: 2, ch: 1 })
    expect(spansToCommit(base, draft, [1, 2, 3])).toEqual([
      { deviceId: 1, span: { cw: 3, ch: 3 } },
      { deviceId: 2, span: { cw: 2, ch: 1 } },
      { deviceId: 3, span: { cw: 1, ch: 1 } },
    ])
  })
})
