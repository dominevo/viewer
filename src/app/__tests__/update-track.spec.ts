import { describe, expect, it } from 'vitest'
import {
  describeTrackedUpdate,
  resolveUpdateTrack,
  type UpdateTrackInput,
} from '../update-track.js'

const base: UpdateTrackInput = { platform: 'ios', buildTrack: undefined, override: null }
const r = (over: Partial<UpdateTrackInput>) => resolveUpdateTrack({ ...base, ...over })

describe('resolveUpdateTrack', () => {
  it('the web has no OTA, whatever else is set', () => {
    expect(r({ platform: 'web', override: 'beta', buildTrack: 'beta' })).toBeNull()
  })

  it('every native install is stable by default, on both platforms', () => {
    expect(r({})).toBe('stable')
    expect(r({ platform: 'android' })).toBe('stable')
  })

  it('a build track applies on both platforms', () => {
    for (const platform of ['ios', 'android']) {
      expect(r({ platform, buildTrack: 'beta' })).toBe('beta')
      expect(r({ platform, buildTrack: 'stable' })).toBe('stable')
    }
  })

  it('an unknown build track counts as unset', () => {
    expect(r({ buildTrack: 'nightly' })).toBe('stable')
    expect(r({ buildTrack: 7 })).toBe('stable')
  })

  it('the user choice beats the build track', () => {
    expect(r({ override: 'beta' })).toBe('beta')
    expect(r({ override: 'beta', buildTrack: 'stable' })).toBe('beta')
    expect(r({ override: 'stable', buildTrack: 'beta' })).toBe('stable')
  })
})

describe('describeTrackedUpdate', () => {
  it('shows the track and the day of the running update', () => {
    const createdAt = new Date(2026, 11, 13, 10, 0)
    expect(describeTrackedUpdate({ track: 'beta', embedded: false, createdAt, embeddedLabel: 'embedded' })).toBe('beta · 13/12')
  })
  it('shows embedded on the bundle in the binary or without a date', () => {
    expect(describeTrackedUpdate({ track: 'stable', embedded: true, createdAt: new Date(), embeddedLabel: 'embedded' })).toBe('stable · embedded')
    expect(describeTrackedUpdate({ track: 'stable', embedded: false, createdAt: null, embeddedLabel: 'embedded' })).toBe('stable · embedded')
  })
})
