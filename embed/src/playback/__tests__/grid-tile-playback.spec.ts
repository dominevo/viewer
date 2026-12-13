/**
 * The wall's timeline verbs, per tile (planning#1199). A tile with an open
 * control channel takes each verb as ONE pointer move; a tile without one
 * reports the gap once and is otherwise silent.
 */
import { describe, expect, it, vi } from 'vitest'
import { createTilePlayback, createWallPlayback, GRID_TILE_PLAYBACK_PROFILE } from '../grid-tile-playback.js'

interface FakeChannel {
  readyState: string
  readonly sent: string[]
  send(data: string): void
  addEventListener(type: string, cb: unknown): void
  removeEventListener(type: string, cb: unknown): void
}

function channel(state = 'open'): FakeChannel {
  const sent: string[] = []
  return { readyState: state, sent, send: (d) => sent.push(d), addEventListener: () => undefined, removeEventListener: () => undefined }
}

const types = (c: FakeChannel): string[] => c.sent.map((m) => (JSON.parse(m) as { t: string }).t)

function open(deviceId = 7) {
  const gaps: string[] = []
  const tile = createTilePlayback({ deviceId, video: () => null, onGap: (w) => gaps.push(w) })
  const ch = channel()
  tile.bindChannel(ch)
  return { tile, ch, gaps }
}

describe('a tile with an open channel', () => {
  it('a drag is begin → retarget → one commit that lands on the wall profile', () => {
    const { tile, ch } = open()
    tile.controller.scrubStart()
    tile.controller.scrubTo(1_000)
    tile.controller.scrubCommit(2_000)
    const sent = ch.sent.map((m) => JSON.parse(m) as { t: string; profile?: string })
    expect(sent.length).toBeGreaterThanOrEqual(2)
    const landing = sent[sent.length - 1]
    expect(landing?.t).toBe('playRecorded')
    expect(landing?.profile).toBe(GRID_TILE_PLAYBACK_PROFILE)
  })

  it('seek, rate and go-live are each one pointer move', () => {
    const { tile, ch } = open()
    tile.controller.seek(5_000)
    tile.controller.setRate(2)
    tile.controller.goLive()
    expect(types(ch)).toEqual(['playRecorded', 'setRate', 'goLive'])
  })

  it('a malformed epoch or rate is a no-op', () => {
    const { tile, ch, gaps } = open()
    tile.controller.seek(Number.NaN)
    tile.controller.setRate(Number.NaN)
    tile.controller.scrubCommit(Number.POSITIVE_INFINITY)
    expect(ch.sent).toEqual([])
    expect(gaps).toEqual([])
  })
})

describe('a tile with no open session', () => {
  it('reports the gap ONCE however many verbs arrive', () => {
    const gaps: string[] = []
    const tile = createTilePlayback({ deviceId: 7, video: () => null, onGap: (w) => gaps.push(w) })
    tile.controller.seek(1)
    tile.controller.setRate(1)
    tile.controller.goLive()
    expect(gaps).toEqual(['seek'])
  })

  it('a new channel re-arms the gap report', () => {
    const gaps: string[] = []
    const tile = createTilePlayback({ deviceId: 7, video: () => null, onGap: (w) => gaps.push(w) })
    tile.controller.seek(1)
    tile.bindChannel(channel('closed'))
    tile.controller.seek(2)
    expect(gaps).toEqual(['seek', 'seek'])
  })
})

describe('the wall', () => {
  it('applies a verb to every registered tile, and a removed tile stops hearing it', () => {
    const wall = createWallPlayback()
    const a = { scrubStart: vi.fn(), scrubTo: vi.fn(), scrubCommit: vi.fn(), seek: vi.fn(), setRate: vi.fn(), goLive: vi.fn() }
    const b = { ...a, seek: vi.fn() }
    const offA = wall.register(1, a)
    wall.register(2, b)
    wall.all.seek(9)
    expect(a.seek).toHaveBeenCalledWith(9)
    expect(b.seek).toHaveBeenCalledWith(9)
    offA()
    wall.all.seek(10)
    expect(a.seek).toHaveBeenCalledTimes(1)
    expect(wall.size()).toBe(1)
  })
})
