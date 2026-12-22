import { describe, expect, it } from 'vitest'

import { toKitNetwork } from '../kit-network-model.js'

describe('kit network', () => {
  it('is null while the platform has not answered', () => {
    expect(toKitNetwork(null)).toBeNull()
  })

  it('carries the kind and nothing else: no strength, no generation', () => {
    expect(toKitNetwork({ kind: 'wifi', strengthPct: 82, generation: null })).toEqual({ kind: 'wifi' })
    expect(toKitNetwork({ kind: 'cellular', strengthPct: null, generation: '5g' })).toEqual({ kind: 'cellular' })
    expect(toKitNetwork({ kind: 'ethernet', strengthPct: null, generation: null })).toEqual({ kind: 'ethernet' })
    expect(toKitNetwork({ kind: 'other', strengthPct: null, generation: null })).toEqual({ kind: 'other' })
    expect(toKitNetwork({ kind: 'offline', strengthPct: null, generation: null })).toEqual({ kind: 'offline' })
  })
})
