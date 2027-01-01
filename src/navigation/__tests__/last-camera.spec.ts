/** The camera the person has not closed: what remembers it and what clears it. */
import { describe, it, expect } from 'vitest'

import { cameraRoute, lastCameraEffectFor } from '../last-camera.js'

describe('what a navigation does to the memory', () => {
  it('going to a single stream remembers that camera', () => {
    expect(lastCameraEffectFor('/camera/102')).toEqual({ kind: 'remember', deviceId: 102 })
  })

  it('switching camera remembers the NEW one', () => {
    // The camera switcher does `router.replace('/camera/<id>')` on the same
    // route; the memory follows the picture, not the first arrival.
    expect(lastCameraEffectFor('/camera/5')).toEqual({ kind: 'remember', deviceId: 5 })
  })

  it('every other page KEEPS it — leaving is not finishing', () => {
    // Revised 2026-09-04. This used to assert CLEAR, described as "the whole
    // semantics", and it was: navigating to Grids threw the value away, so
    // pressing Cameras afterwards could never return the operator to the
    // camera they had been watching. Clearing is now a deliberate gesture —
    // backing out, or pressing Cameras while already on a camera — see
    // `cameras-press.ts`.
    for (const path of [
      '/cameras',
      '/events',
      '/grids',
      '/grid/2',
      '/settings',
      '/settings/cameras',
      '/notifications',
      '/',
    ]) {
      expect(lastCameraEffectFor(path), path).toEqual({ kind: 'keep' })
    }
  })

  it('and a camera path this app never produces clears rather than remembering', () => {
    // Remembering an id the launch could not open is worse than remembering
    // nothing: it spends the whole startup budget to arrive at `camera-gone`.
    for (const path of ['/camera/abc', '/camera/', '/camera/1/edit', '/camera/-3', '/camera/0']) {
      expect(lastCameraEffectFor(path), path).toEqual({ kind: 'clear' })
    }
  })

  it('the route it writes is the route the launch opens', () => {
    const effect = lastCameraEffectFor(cameraRoute(42))
    expect(effect).toEqual({ kind: 'remember', deviceId: 42 })
  })
})
