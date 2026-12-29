/** planning#1368: a wall on as few connections as the hub's word allows, 4 streams or 16, and never a tile without a word. */
import type { HubLink } from '@dominevo/ui-library/media-player'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { EMPTY_CONNECTION_MS, WALL_CONNECTIONS_MAX, WallSeats } from '../wall-seats'

/** What `acquire` answers, per connection. */
type Answer = { readonly streams: number } | 'fails'

function wall(answer: (at: number) => Answer, tookMs = 0) {
  const dialling = { now: 0, most: 0 }
  const made: number[] = []
  const gone: number[] = []
  const links = new Map<number, HubLink>()
  const linkAt = (at: number): HubLink => {
    const known = links.get(at)
    if (known !== undefined) return known
    made.push(at)
    const stand = {
      acquire: async () => {
        dialling.now += 1
        dialling.most = Math.max(dialling.most, dialling.now)
        if (tookMs > 0) await new Promise((over) => setTimeout(over, tookMs))
        dialling.now -= 1
        const said = answer(at)
        return said === 'fails'
          ? { ok: false, kind: 'failed', failure: 'no-connection', detail: 'late', againInMs: 1 }
          : { ok: true, warm: true, connection: { isOpen: true, limits: { streams: said.streams } } }
      },
    }
    // A stand-in for a class with private fields.
    const link = stand as unknown as HubLink
    links.set(at, link)
    return link
  }
  const seats = new WallSeats({ linkAt, letGo: (at) => { gone.push(at); links.delete(at) } })
  const where = (...ids: number[]): (number | string)[] =>
    ids.map((id) => {
      const seat = seats.seatOf(id)
      return seat.kind === 'link' ? seat.at : seat.kind
    })
  return { seats, made, gone, where, dialling }
}
const settled = (): Promise<void> => vi.advanceTimersByTimeAsync(0).then(() => undefined)
const ids = (n: number): number[] => Array.from({ length: n }, (_, i) => i + 1)

beforeEach(() => void vi.useFakeTimers())
afterEach(() => void vi.useRealTimers())

it('lets one tile make the connection, and seats the others when the hub said how many fit', async () => {
  const { seats, where, made } = wall(() => ({ streams: 4 }))
  ids(9).forEach((id) => seats.take(id))
  expect(where(1, 2, 9)).toEqual([0, 'waits', 'waits'])
  expect(made).toEqual([0])
  await settled()
  expect(where(...ids(9))).toEqual([0, 0, 0, 0, 1, 1, 1, 1, 2])
  expect(seats.connectionCount).toBe(3)
})

it('needs one connection for 16 tiles where the hub allows 16', async () => {
  const { seats, where, made } = wall(() => ({ streams: 16 }))
  ids(16).forEach((id) => seats.take(id))
  await settled()
  expect(new Set(where(...ids(16)))).toEqual(new Set([0]))
  expect(made).toEqual([0])
})

it('has no seat above its share of the connections of a person, and gives one that is free to who waits', async () => {
  const { seats, where } = wall(() => ({ streams: 1 }))
  ids(6).forEach((id) => seats.take(id))
  await settled()
  expect(where(...ids(6))).toEqual([0, 1, 2, 3, 'none', 'none'])
  expect(WALL_CONNECTIONS_MAX).toBe(4)
  seats.leave(2)
  expect(where(1, 3, 4, 5, 6)).toEqual([0, 2, 3, 1, 'none'])
})

it('moves no tile when another one comes or goes', async () => {
  const { seats } = wall(() => ({ streams: 2 }))
  ids(4).forEach((id) => seats.take(id))
  await settled()
  const before = [1, 3, 4].map((id) => seats.seatOf(id))
  seats.leave(2)
  seats.take(5)
  expect([1, 3, 4].map((id) => seats.seatOf(id))).toEqual(before)
  expect([1, 3, 4].every((id, i) => seats.seatOf(id) === before[i])).toBe(true)
  expect(seats.seatOf(5)).toMatchObject({ at: 0 })
})

it('lets go of a connection that stayed without a tile, not of one that gets a tile again', async () => {
  const { seats, gone } = wall(() => ({ streams: 1 }))
  ids(2).forEach((id) => seats.take(id))
  await settled()
  seats.leave(2)
  await vi.advanceTimersByTimeAsync(EMPTY_CONNECTION_MS - 1)
  seats.take(2)
  await vi.advanceTimersByTimeAsync(EMPTY_CONNECTION_MS)
  expect(gone).toEqual([])
  seats.leave(2)
  await vi.advanceTimersByTimeAsync(EMPTY_CONNECTION_MS)
  expect(gone).toEqual([1])
})

it('leaves no tile waiting when the hub does not answer, and seats them when it does', async () => {
  let answer: Answer = 'fails'
  const { seats, where } = wall(() => answer)
  ids(3).forEach((id) => seats.take(id))
  await settled()
  // Each of them tries now, and says what is wrong.
  expect(where(1, 2, 3)).toEqual([0, 0, 0])
  expect(seats.isHubThere).toBe(false)
  answer = { streams: 2 }
  seats.look(1)
  await settled()
  expect(where(1, 2, 3)).toEqual([0, 0, 1])
  expect(seats.isHubThere).toBe(true)
})

it('moves the last ones when the hub allows fewer than before', async () => {
  let streams = 3
  const { seats, where } = wall(() => ({ streams }))
  ids(3).forEach((id) => seats.take(id))
  await settled()
  streams = 2
  seats.look(1)
  await settled()
  expect(where(1, 2, 3)).toEqual([0, 0, 1])
})

it('passes the question on when the tile that asked leaves before the answer', async () => {
  const { seats, where } = wall(() => ({ streams: 4 }))
  ids(3).forEach((id) => seats.take(id))
  seats.leave(1)
  await settled()
  expect(where(2, 3)).toEqual([0, 0])
})

it('makes its connections one after the other: the hub sets up few at once for one person', async () => {
  const { seats, where, dialling } = wall((at) => (at === 1 ? 'fails' : { streams: 2 }), 100)
  ids(7).forEach((id) => seats.take(id))
  await vi.advanceTimersByTimeAsync(100)
  expect(where(...ids(7))).toEqual([0, 0, 1, 1, 'waits', 'waits', 'waits'])
  // One that fails is tried again by its tiles, and holds up no other.
  await vi.advanceTimersByTimeAsync(100)
  expect(where(...ids(7))).toEqual([0, 0, 1, 1, 2, 2, 'waits'])
  await vi.advanceTimersByTimeAsync(200)
  expect(where(7)).toEqual([3])
  expect(dialling.most).toBe(1)
})
