/**
 * Off the local network, recorded playback (and the live edge that shares its
 * target) must ask for `low`. These are wiring assertions — the pure clamp is
 * in `quality-scale.spec.ts`; this file proves the two player surfaces call it.
 */
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const here = dirname(fileURLToPath(import.meta.url))
const root = join(here, '../..')

function src(rel: string): string {
  return readFileSync(join(root, rel), 'utf8')
}

describe('remote playback quality wiring', () => {
  it('the theater clamps the LiveView target through qualityToTargetForRoute', () => {
    const detail = src('screens/CameraDetailScreen.tsx')
    expect(detail).toContain('useRouteChannel')
    expect(detail).toContain('qualityToTargetForRoute')
    // `auto` is clamped via `liveTarget`; an explicit pick is not. The chip
    // shows the preference plus `remoteClamped`, which says "(remote)" only
    // while the clamp applies.
    // The single picture's binding; with the wall up the chip binds the wall's
    // session tier instead (`wallQualityPick ?? WALL_DEFAULT_QUALITY`), still a preference.
    expect(detail).toContain('onSelectQuality: onQualityChange, remoteClamped: isRemoteClamped(quality, routeChannel, autoByHub)')
    expect(detail).toContain('{ quality: wallQualityPick ?? WALL_DEFAULT_QUALITY, onSelectQuality: onWallQualityChange }')
    expect(detail).toContain('qualityToTargetForRoute(quality, routeChannel, autoByHub)')
  })

  it('the on-demand overlay pins the same clamp (it opens recorded)', () => {
    const ondemand = src('components/camera/OnDemandPlayer.tsx')
    expect(ondemand).toContain('useRouteChannel')
    expect(ondemand).toContain('qualityToTargetForRoute')
    expect(ondemand).toContain('target={liveTarget}')
  })

  it('every surface asks who decides "Automatic"', () => {
    expect(src('components/camera/OnDemandPlayer.tsx')).toContain("qualityToTargetForRoute('auto', routeChannel, autoByHub)")
    expect(src('components/events/track/TrackClipPlayer.tsx')).toContain("qualityToTargetForRoute('auto', routeChannel, autoByHub)")
  })

  it('every surface that follows the network says what the person chose, so that an open view can stay as it is', () => {
    for (const file of [
      'screens/CameraDetailScreen.tsx',
      'components/camera/OnDemandPlayer.tsx',
      'components/events/track/TrackClipPlayer.tsx',
    ]) {
      expect(src(file)).toContain('targetChoice=')
    }
  })
})
