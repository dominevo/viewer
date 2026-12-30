import { expect, it } from 'vitest'
import { tileWord } from '../tile-word'

const SEAT = { kind: 'none' } as const

it('tells of a smaller picture only while there is one', () => {
  const seat = { kind: 'link', at: 0, link: Object.create(null) } as const
  expect(tileWord({ state: 'playing' }, seat, true, 'link-slow')).toBe('link-slow')
  expect(tileWord({ state: 'playing' }, seat, true, null)).toBeNull()
  expect(tileWord({ state: 'connecting', waitingFor: null }, seat, true, 'link-slow')).toBeNull()
  expect(tileWord({ state: 'trying-again', reason: 'frozen', isLong: false }, seat, true, 'link-slow')).toBe('frozen')
  expect(tileWord({ state: 'playing' }, SEAT, true, 'link-slow')).toBe('busy')
})

it('says first why nothing is heard: that was asked for just now', () => {
  const seat = { kind: 'link', at: 0, link: Object.create(null) } as const
  expect(tileWord({ state: 'playing' }, seat, true, 'link-slow', 'sound-failed')).toBe('sound-failed')
  expect(tileWord({ state: 'playing' }, seat, true, 'link-slow', 'sound-blocked')).toBe('link-slow')
  expect(tileWord({ state: 'trying-again', reason: 'frozen', isLong: false }, seat, true, null, 'sound-failed')).toBe('frozen')
})
