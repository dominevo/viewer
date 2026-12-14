import { describe, expect, it } from 'vitest'
import { isDirty, openDraft, replaceDraft, resetAll, setFactor, settleDraft } from '../tile-size-draft.js'

describe('tile size draft', () => {
  it('opens clean on the stored factors, dropping 1× and hostile values', () => {
    const s = openDraft({ '1': 2, '2': 1, '3': Number.NaN, '4': 9 })
    expect(s.draft).toEqual({ '1': 2, '4': 3 })
    expect(isDirty(s)).toBe(false)
  })

  it('sets a factor, and 1× removes the entry', () => {
    let s = openDraft({})
    s = setFactor(s, 7, 2)
    expect(s.draft).toEqual({ '7': 2 })
    expect(isDirty(s)).toBe(true)
    s = setFactor(s, 7, 1)
    expect(s.draft).toEqual({})
    expect(isDirty(s)).toBe(false)
  })

  it('Cancel restores the saved factors and writes nothing', () => {
    let s = openDraft({ '1': 2 })
    s = setFactor(s, 2, 3)
    const r = settleDraft(s, 'cancel')
    expect(r.write).toBeNull()
    expect(r.next.draft).toEqual({ '1': 2 })
    expect(isDirty(r.next)).toBe(false)
  })

  it('Done saves once: the second Done writes nothing', () => {
    let s = openDraft({ '1': 2 })
    s = setFactor(s, 2, 1.5)
    const first = settleDraft(s, 'done')
    expect(first.write).toEqual({ '1': 2, '2': 1.5 })
    const second = settleDraft(first.next, 'done')
    expect(second.write).toBeNull()
  })

  it('Done with no change writes nothing', () => {
    expect(settleDraft(openDraft({ '1': 2 }), 'done').write).toBeNull()
  })

  it('Reset all clears the draft only; Cancel after it brings the saved factors back', () => {
    const s = resetAll(openDraft({ '1': 2, '2': 3 }))
    expect(s.draft).toEqual({})
    expect(s.saved).toEqual({ '1': 2, '2': 3 })
    expect(settleDraft(s, 'cancel').next.draft).toEqual({ '1': 2, '2': 3 })
    expect(settleDraft(s, 'done').write).toEqual({})
  })

  it('replaces the draft from the other orientation without touching saved', () => {
    const s = replaceDraft(openDraft({ '1': 2 }), { '5': 3, '6': 1 })
    expect(s.draft).toEqual({ '5': 3 })
    expect(s.saved).toEqual({ '1': 2 })
  })
})
