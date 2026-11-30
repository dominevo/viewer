import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { RECONCILE_MS, STATIONARY_POLL_MS } from '../../../../data/reconcile.js'

/**
 * Why the parked boxes never drew, and what now makes them drawable.
 *
 * Two independent mechanisms, both verified:
 *
 *  1. NO GATE OF THEIR OWN. the old host overlay drew the parked objects inside
 *     the component that draws the live detections, so the only switch was
 *     `overlay.boxes !== 'off'` — and `boxes` defaults to `off`. A fresh install
 *     never drew a parked car, and "parked only" was inexpressible.
 *
 *  2. NO FRESHNESS. `useCurrentOccupancy` polls at `RECONCILE_MS` (5 minutes)
 *     and the live nudge that would have covered it never fires for this
 *     transition: the hub emits `zone-analytics.occupancy-changed` ONLY when
 *     `frame.totalObjects` CHANGES (server `zone-analytics-provider.ts`), and a
 *     promoted object is folded straight back into the occupancy `tracked` list
 *     as `stationary:<id>` (server `pipeline-analytics/index.ts`) — so the total
 *     is identical across the promotion and no event is emitted. The 5-minute
 *     reconcile was the ONLY path, which reads as "the box didn't show up".
 *
 * Source guards, because this repo has no renderer (vitest runs `node`,
 * `*.spec.ts` only). One assertion per defect.
 */
const SRC = join(process.cwd(), 'src')
const read = (rel: string): string => readFileSync(join(SRC, rel), 'utf8')

describe('the parked layer has a gate of its own', () => {
  it('lives in its own feed instead of riding the detection boxes', () => {
    const feeds = readFileSync(join(process.cwd(), 'embed', 'src', 'components', 'box-feeds.ts'), 'utf8')
    expect(feeds).toContain('useLiveStationary')
    expect(feeds).toContain('stationaryObjects')
    const detections = feeds.slice(feeds.indexOf('export function useLiveDetections'), feeds.indexOf('export function useLiveMotionRegions'))
    expect(detections).not.toContain('stationaryObjects')
    expect(detections).not.toContain('becameStationaryAt')
  })

  it('the embed mounts each layer from its OWN membership test', () => {
    const src = readFileSync(join(process.cwd(), 'embed', 'src', 'components', 'TileBoxLayers.tsx'), 'utf8')
    for (const layer of ['motion', 'objects', 'discarded', 'stationary']) {
      expect(src).toContain(`'${layer}'`)
    }
  })
})

describe('the parked layer is fresh enough to look alive', () => {
  it('no longer polls faster than the five-minute reconcile — the event is the mechanism', () => {
    expect(STATIONARY_POLL_MS).toBeLessThan(RECONCILE_MS)
    expect(readFileSync(join(process.cwd(), 'embed', 'src', 'components', 'box-feeds.ts'), 'utf8')).not.toContain('STATIONARY_POLL_MS')
    expect(read('data/use-live-invalidation.ts')).toContain("'pipeline-analytics.stationary-changed'")
  })

  it('pairs staleTime with whatever interval the caller asked for', () => {
    const hook = read('data/use-occupancy.ts')
    expect(hook).toContain('staleTime: intervalMs')
    expect(hook).toContain('refetchInterval: intervalMs')
  })

  it('only the parked overlay used to ask for the fast cadence — occupancy chips never did', () => {
    expect(read('components/camera/OccupancyBadge.tsx')).not.toContain('STATIONARY_POLL_MS')
  })
})

describe('nothing parsed is left unrendered', () => {
  it('renders the parked COUNT, which was parsed and consumed by nothing', () => {
    // `stationaryCount` counts every reported parked object; the overlay draws
    // only the DRAWABLE ones. A leftover that describes the right design is
    // worse than nothing, so the number has a home.
    const badge = read('components/camera/OccupancyBadge.tsx')
    expect(badge).toContain('stationaryCount')
  })
})
