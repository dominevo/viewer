import { expect, it, vi } from 'vitest'
import { HubFeatures } from '../hub-features'
import { missingForQuality } from '../missing-for-quality'

const AUTO = { kind: 'adaptive' } as const
const HUB = 'https://hub.test'

it('automatic quality is missing only on a hub that is known not to have it', () => {
  expect(missingForQuality(AUTO, null)).toBeNull()
  expect(missingForQuality(AUTO, ['auto'])).toBeNull()
  expect(missingForQuality(AUTO, [])).toBe('automatic-quality')
  expect(missingForQuality(AUTO, ['sound'])).toBe('automatic-quality')
  expect(missingForQuality({ kind: 'profile', profile: 'high' }, [])).toBeNull()
})

it('what the hub says itself is newer than what the host remembers', () => {
  const hub = new HubFeatures()
  const told = vi.fn()
  hub.subscribe(told)
  expect(hub.of(HUB)).toBeNull()
  hub.remember(HUB, undefined)
  expect(hub.of(HUB)).toBeNull()
  hub.remember(`${HUB}/`, [])
  expect(hub.of(HUB)).toEqual([])
  hub.heard({ hubUrl: HUB, features: ['auto'] })
  hub.remember(HUB, [])
  expect(hub.of(HUB)).toEqual(['auto'])
  expect(hub.of('https://other.test')).toBeNull()
  expect(told).toHaveBeenCalledTimes(2)
  const list = hub.of(HUB)
  hub.heard({ hubUrl: HUB, features: ['auto'] })
  expect(hub.of(HUB)).toBe(list)
  expect(told).toHaveBeenCalledTimes(2)
})
