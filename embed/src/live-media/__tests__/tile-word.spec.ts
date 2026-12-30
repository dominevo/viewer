import { expect, it } from 'vitest'
import { tileWord } from '../tile-word'

const SEAT = { kind: 'none' } as const
const HUB = { isThere: true, isOld: false }

it('tells of a smaller picture only while there is one', () => {
  const seat = { kind: 'link', at: 0, link: Object.create(null) } as const
  expect(tileWord({ state: 'playing' }, seat, HUB, 'link-slow')).toBe('link-slow')
  expect(tileWord({ state: 'playing' }, seat, HUB, null)).toBeNull()
  expect(tileWord({ state: 'connecting', waitingFor: null }, seat, HUB, 'link-slow')).toBeNull()
  expect(tileWord({ state: 'trying-again', reason: 'frozen', isLong: false }, seat, HUB, 'link-slow')).toBe('frozen')
  expect(tileWord({ state: 'playing' }, SEAT, HUB, 'link-slow')).toBe('busy')
})

it('says first why nothing is heard: that was asked for just now', () => {
  const seat = { kind: 'link', at: 0, link: Object.create(null) } as const
  expect(tileWord({ state: 'playing' }, seat, HUB, 'link-slow', 'sound-failed')).toBe('sound-failed')
  expect(tileWord({ state: 'playing' }, seat, HUB, 'link-slow', 'sound-blocked')).toBe('link-slow')
  expect(tileWord({ state: 'trying-again', reason: 'frozen', isLong: false }, seat, HUB, null, 'sound-failed')).toBe('frozen')
})

it('says that the hub is too old in the place of a ticket that did not come', () => {
  const seat = { kind: 'link', at: 0, link: Object.create(null) } as const
  const noTicket = { state: 'trying-again', reason: 'ticket-refused', isLong: false } as const
  expect(tileWord(noTicket, seat, HUB, null)).toBe('ticket-refused')
  expect(tileWord(noTicket, seat, { isThere: false, isOld: true }, null)).toBe('old-hub')
})
