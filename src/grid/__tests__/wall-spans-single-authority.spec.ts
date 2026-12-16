import { describe, expect, it } from 'vitest'
import { nextSpan as hostNext, snapSpan as hostSnap, SPAN_PRESETS } from '../wall-spans'
import { nextSpan as embedNext, snapSpan as embedSnap } from '../../../embed/src/embed/tile-spans'

/**
 * The host stores and edits spans; the embed draws the editor that snaps them.
 * Two bundles, so two copies of `snapSpan` and `nextSpan` — run over the same
 * inputs, they must answer the same (planning#1258).
 */
describe('wall spans: the host and the embed agree', () => {
  it('the size cycle is the same from every size', () => {
    for (const s of SPAN_PRESETS) expect(embedNext(s)).toEqual(hostNext(s))
  })

  it('a drag snaps to the same span', () => {
    const drags = [-300, -120, -60, -49, -10, 0, 10, 49, 51, 60, 120, 300]
    for (const start of SPAN_PRESETS) {
      for (const dx of drags) {
        for (const dy of drags) {
          expect(embedSnap(start, dx, dy, 100, 56)).toEqual(hostSnap(start, dx, dy, 100, 56))
        }
      }
    }
  })
})
