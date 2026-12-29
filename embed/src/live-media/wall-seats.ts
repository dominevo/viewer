/**
 * wall-seats: which connection each tile of a wall plays on (planning#1368). The hub's `welcome` says how many streams a
 * connection may have, so the first tile makes one and the others wait for that word, some tenths of a second. What does
 * not fit goes on another connection, and as few are made as possible: a person has a limited number for all their
 * devices. Above `WALL_CONNECTIONS_MAX` a tile has no seat, and says so.
 *
 * A tile keeps its seat for as long as it plays: one that comes or goes moves no other. It moves only when the hub
 * allows fewer than were seated.
 */
import type { HubLink } from '@dominevo/ui-library/media-player'

/** Of the hub's 8 for one person. The rest is for their other views and devices. */
export const WALL_CONNECTIONS_MAX = 4
/** A connection without a tile stays so long: a tile that is built again wants it back at once. */
export const EMPTY_CONNECTION_MS = 3_000

export type Seat =
  | { readonly kind: 'link'; readonly at: number; readonly link: HubLink }
  /** Nobody knows yet how many fit. */
  | { readonly kind: 'waits' }
  | { readonly kind: 'none' }

export interface WallSeatsDeps {
  /** The page's connection with this number, made when it is first asked for. */
  readonly linkAt: (at: number) => HubLink
  readonly letGo: (at: number) => void
}

type Acquired = Awaited<ReturnType<HubLink['acquire']>>
type Connection = Extract<Acquired, { ok: true }>['connection']

const WAITS: Seat = { kind: 'waits' }
const NONE: Seat = { kind: 'none' }

export class WallSeats {
  /** In the order they came. */
  private readonly seats = new Map<number, Seat>()
  /** Streams of one connection. `null`: the hub did not say yet. */
  private room: number | null = null
  /** The first attempt failed: every tile tries, and says by itself what is wrong. */
  private isOpenToAll = false
  private readonly looking = new Set<number>()
  private readonly connections = new Map<number, Connection>()
  private readonly emptied = new Map<number, ReturnType<typeof setTimeout>>()
  private readonly told = new Set<() => void>()

  constructor(private readonly deps: WallSeatsDeps) {}

  readonly subscribe = (told: () => void): (() => void) => {
    this.told.add(told)
    return () => void this.told.delete(told)
  }

  /** The same object until the seat changes. */
  seatOf(deviceId: number): Seat {
    return this.seats.get(deviceId) ?? WAITS
  }

  take(deviceId: number): void {
    if (this.seats.has(deviceId)) return
    this.seats.set(deviceId, WAITS)
    this.assign()
  }

  leave(deviceId: number): void {
    const seat = this.seats.get(deviceId)
    if (!this.seats.delete(deviceId)) return
    if (seat?.kind === 'link' && seat.at > 0 && this.taken(seat.at) === 0) this.emptiesSoon(seat.at)
    // The one that would have asked is gone, or a tile without a seat gets this one.
    this.assign()
  }

  /** The hub may allow another number on the connection that this tile has now. */
  look(deviceId: number): void {
    const seat = this.seats.get(deviceId)
    if (seat?.kind === 'link') void this.ask(seat.at, seat.link)
  }

  /** The hub answers this page, on the first connection. */
  get isHubThere(): boolean {
    return this.connections.get(0)?.isOpen === true
  }

  /** How many connections have a tile. */
  get connectionCount(): number {
    return new Set([...this.seats.values()].flatMap((seat) => (seat.kind === 'link' ? [seat.at] : []))).size
  }

  close(): void {
    for (const timer of this.emptied.values()) clearTimeout(timer)
    this.emptied.clear()
    this.seats.clear()
    this.told.clear()
  }

  private async ask(at: number, link: HubLink): Promise<void> {
    if (this.looking.has(at)) return
    this.looking.add(at)
    const taken = await link.acquire()
    this.looking.delete(at)
    if (this.seats.size === 0) return
    if (taken.ok) {
      this.connections.set(at, taken.connection)
      const streams = taken.connection.limits?.streams
      if (streams !== undefined) this.room = Math.max(1, streams)
    } else if (this.room === null) this.isOpenToAll = true
    this.assign()
  }

  private taken(at: number): number {
    return [...this.seats.values()].filter((seat) => seat.kind === 'link' && seat.at === at).length
  }

  private assign(): void {
    const before = new Map(this.seats)
    this.unseatExcess()
    let isFirst = true
    for (const [deviceId, seat] of this.seats) {
      if (seat.kind !== 'link') this.seats.set(deviceId, this.freeSeat(isFirst))
      isFirst = false
    }
    for (const [deviceId, seat] of this.seats) {
      if (before.get(deviceId) === seat) continue
      for (const tell of [...this.told]) tell()
      return
    }
  }

  /** The last ones that came make room. */
  private unseatExcess(): void {
    const { room } = this
    if (room === null) return
    const counted = new Map<number, number>()
    for (const [deviceId, seat] of this.seats) {
      if (seat.kind !== 'link') continue
      const count = (counted.get(seat.at) ?? 0) + 1
      counted.set(seat.at, count)
      if (count > room) this.seats.set(deviceId, WAITS)
    }
  }

  private freeSeat(isFirst: boolean): Seat {
    const { room } = this
    if (room === null) {
      if (!isFirst && !this.isOpenToAll) return WAITS
      const seat = this.seatAt(0)
      if (isFirst) void this.ask(0, seat.link)
      return seat
    }
    for (let at = 0; at < WALL_CONNECTIONS_MAX; at += 1) {
      if (this.taken(at) >= room) continue
      if (!this.connections.has(at) && !this.looking.has(at)) {
        // One after the other: the hub sets up few at a time for one person, and refuses the rest.
        if (this.looking.size > 0) return WAITS
        void this.ask(at, this.seatAt(at).link)
      }
      return this.seatAt(at)
    }
    return NONE
  }

  private seatAt(at: number): Extract<Seat, { kind: 'link' }> {
    const timer = this.emptied.get(at)
    if (timer !== undefined) clearTimeout(timer)
    this.emptied.delete(at)
    return { kind: 'link', at, link: this.deps.linkAt(at) }
  }

  private emptiesSoon(at: number): void {
    const timer = setTimeout(() => {
      this.emptied.delete(at)
      this.connections.delete(at)
      this.deps.letGo(at)
    }, EMPTY_CONNECTION_MS)
    this.emptied.set(at, timer)
  }
}
