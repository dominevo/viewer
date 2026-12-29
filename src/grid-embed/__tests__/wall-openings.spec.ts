/** planning#1368: one `live:open` line for each tile of a wall, from the moment its viewer waited. */
import { describe, expect, it } from 'vitest'
import type { LiveOpenReport } from '../../live/live-open-report.js'
import { createWallOpenings, type WallOpenLine } from '../wall-openings.js'

function wall(playing: readonly number[]) {
  const clock = { now: 1_000 }
  const lines: WallOpenLine[] = []
  const openings = createWallOpenings({
    now: () => clock.now,
    context: () => ({ path: 'home', requested: 'low', power: null }),
    write: (line) => lines.push(line),
  })
  openings.playing(playing)
  const say = (deviceId: number, step: 'ready' | 'connected' | 'drawn', nowMs: number): void => {
    clock.now = nowMs
    // The page began at 1100.
    const base = { type: 'liveOpen', deviceId, pageMs: nowMs - 1_100 } as const
    const report: LiveOpenReport =
      step === 'drawn' ? { ...base, step, signal: 'frame', served: 'low' } : { ...base, step }
    openings.reported(report)
  }
  return { openings, lines, say, clock }
}

describe('the openings of a wall', () => {
  it('times the tiles that came with it from its start, and a later one from its own', () => {
    const { openings, lines, say } = wall([1, 2])
    say(1, 'ready', 1_300)
    say(2, 'ready', 1_300)
    say(1, 'connected', 1_500)
    say(1, 'drawn', 1_700)
    say(2, 'drawn', 1_900)
    openings.playing([1, 2, 3])
    say(3, 'ready', 5_000)
    say(3, 'drawn', 5_200)
    expect(lines.map((l) => [l.deviceId, l.outcome, l.drawnMs, l.shownMs, l.connectedMs, l.place, l.tiles])).toEqual([
      [1, 'playing', 700, 700, 500, 'wall', 2],
      [2, 'playing', 900, 900, null, 'wall', 2],
      [3, 'playing', 200, 200, null, 'wall', 3],
    ])
  })

  it('writes one line for an opening, and none for what the page does after it', () => {
    const { lines, say, openings } = wall([1])
    say(1, 'ready', 1_200)
    say(1, 'drawn', 1_400)
    say(1, 'connected', 9_000)
    say(1, 'drawn', 9_100)
    openings.end('closed')
    expect(lines).toHaveLength(1)
  })

  it('ends the opening of a tile that was paused or taken away, and all of them with the wall', () => {
    const { lines, say, openings, clock } = wall([1, 2, 3])
    ;[1, 2, 3].forEach((id) => say(id, 'ready', 1_200))
    clock.now = 2_000
    openings.playing([2, 3])
    expect(lines.map((l) => [l.deviceId, l.outcome, l.drawnMs, l.totalMs])).toEqual([[1, 'closed', null, 1_000]])
    openings.end('backgrounded')
    expect(lines.slice(1).map((l) => [l.deviceId, l.outcome])).toEqual([[2, 'backgrounded'], [3, 'backgrounded']])
  })
})
