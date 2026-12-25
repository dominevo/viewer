import { describe, expect, it } from 'vitest'

import { parseWatchDesignsState } from '../watch-designs-state.js'

const body = (extra: Record<string, unknown> = {}): Record<string, unknown> => ({ kind: 'watch-designs-state', status: 'waiting', sentAt: 1000, count: 2, ...extra })

describe('parseWatchDesignsState', () => {
  it('reads what the native bridge sends', () => {
    expect(parseWatchDesignsState(body())).toEqual({ status: 'waiting', sentAt: 1000 })
  })

  it('refuses another event of the same channel, an unknown status and a missing time', () => {
    for (const bad of [null, 'x', body({ kind: 'watch-state' }), body({ status: 'lost' }), body({ sentAt: undefined }), body({ sentAt: Number.NaN })]) {
      expect(parseWatchDesignsState(bad)).toBeNull()
    }
  })
})
