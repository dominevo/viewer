import { describe, expect, it } from 'vitest'
import type { Target, TargetKind } from '../../../data/notification-center.js'
import { bucketIconOf, resolveTargetVisual } from '../history-target-visual.js'

const target: Target = { id: 't1', name: 'Phone', kind: 'phone-push', addonId: 'notifiers', enabled: true, config: {} }
const kind: TargetKind = {
  kind: 'phone-push',
  label: 'Push',
  icon: 'bell',
  addonId: 'notifiers',
  configSchema: {},
  supportsDiscovery: false,
  caps: {
    attachments: { mediaTypes: [], mode: 'url', max: 0 },
    actions: 0,
    levels: [],
    format: ['text'],
    clickUrl: false,
    sound: false,
    ttl: false,
    bodyMaxLen: 200,
  },
}

describe('resolveTargetVisual', () => {
  it('a known target draws its kind icon', () => {
    expect(resolveTargetVisual(target, [kind])).toEqual({ kind: 'brand', targetKind: kind })
  })
  it('an unknown target is the bell', () => {
    expect(resolveTargetVisual(undefined, [kind])).toEqual({ kind: 'bell' })
  })
  it('a known target whose kind is not in the catalogue is the bell', () => {
    expect(resolveTargetVisual(target, [])).toEqual({ kind: 'bell' })
  })
  it('a bucket icon, once a target carries one, wins over the kind icon', () => {
    expect(resolveTargetVisual(target, [kind], 'home')).toEqual({ kind: 'bucket', iconId: 'home' })
  })
  it('buckets do not exist yet: no target has one', () => {
    expect(bucketIconOf(target)).toBeUndefined()
  })
})
