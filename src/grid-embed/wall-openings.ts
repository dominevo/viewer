/**
 * wall-openings: each tile's opening on the hub's media connection, as the `live:open` line of the page of one camera
 * (`src/live/live-open.ts`), with `place: 'wall'`. A tile that opens with its wall is timed from the wall's own start,
 * and one that comes later from when its player came up: no press is known of either.
 */
import {
  beginLiveOpen,
  hasPicture,
  liveOpenLine,
  type LiveOpenLine,
  type LiveOpening,
  type LiveOpenContext,
  pageReported,
  shownAt,
} from '../live/live-open.js'
import type { LiveOpenReport } from '../live/live-open-report.js'

export interface WallOpenLine extends LiveOpenLine {
  readonly place: 'wall'
  /** Of the wall, when the line was written. */
  readonly tiles: number
}

export interface WallOpeningsDeps {
  readonly now: () => number
  readonly context: () => LiveOpenContext
  readonly write: (line: WallOpenLine) => void
}

export interface WallOpenings {
  readonly reported: (report: LiveOpenReport) => void
  /** The tiles that play now. An opening of any other ends. */
  readonly playing: (deviceIds: readonly number[]) => void
  readonly end: (why: 'closed' | 'backgrounded') => void
}

export function createWallOpenings({ now, context, write }: WallOpeningsDeps): WallOpenings {
  const startMs = now()
  const openings = new Map<number, LiveOpening>()
  /** They came with the wall, and have not been heard of. `null`: the wall has not said what it opens with. */
  let first: Set<number> | null = null
  let tiles = 0
  const finish = (opening: LiveOpening, why: 'closed' | 'backgrounded'): void => {
    openings.delete(opening.deviceId)
    const line = liveOpenLine(opening, why, context(), now())
    // Nothing lies over a tile: drawn is shown.
    const seen = hasPicture(opening) ? shownAt(line, opening.startMs, opening.startMs + line.totalMs) : line
    write({ ...seen, place: 'wall', tiles })
  }
  return {
    reported: (report) => {
      const { deviceId } = report
      if (report.step === 'ready' && !openings.has(deviceId)) {
        const nowMs = first?.delete(deviceId) === true ? startMs : now()
        openings.set(deviceId, beginLiveOpen({ deviceId, intent: null, view: 'live', nowMs }))
      }
      const known = openings.get(deviceId)
      if (known === undefined) return
      const opening = pageReported(known, report, now())
      if (hasPicture(opening)) finish(opening, 'closed')
      else openings.set(deviceId, opening)
    },
    playing: (deviceIds) => {
      const playing = new Set(deviceIds)
      tiles = playing.size
      first = first === null ? new Set(playing) : new Set([...first].filter((id) => playing.has(id)))
      for (const opening of [...openings.values()]) if (!playing.has(opening.deviceId)) finish(opening, 'closed')
    },
    end: (why) => {
      for (const opening of [...openings.values()]) finish(opening, why)
      first?.clear()
    },
  }
}
