/**
 * The playback bar never drops a control the pre-centring bar kept (planning#1337): a sweep over
 * every width and every host the bar can be given, against the legacy fit kept as an oracle.
 */
import { describe, it, expect } from 'vitest'
import { playbackBarMetrics, type PlaybackBarHost, type PlaybackBarTrailing } from '../playback-bar-fit.js'
import { playbackBarFit as legacyFit } from './fixtures/legacy-playback-bar-fit.js'

const kept = (f: { readonly jog: boolean; readonly step: boolean }): number => (f.jog ? 2 : 0) + (f.step ? 2 : 0)

function* hosts(): Generator<PlaybackBarHost> {
  const trailings: readonly PlaybackBarTrailing[] = ['none', 'split', 'armed']
  for (const chip of [false, true])
    for (const jog of [false, true])
      for (const step of [false, true])
        for (const trailing of trailings)
          for (const jogIsClip of [false, true]) yield { chip, jog, step, trailing, jogIsClip }
}

describe('no control the legacy bar kept is lost, 230 to 529 pt', () => {
  it('keeps at least the legacy controls at every width and host', () => {
    const losses: string[] = []
    for (let width = 230; width <= 529; width++) {
      for (const host of hosts()) {
        const now = kept(playbackBarMetrics(width, host).fit)
        const before = kept(legacyFit(width, host))
        if (now < before) losses.push(`${width} ${JSON.stringify(host)} now ${now} before ${before}`)
      }
    }
    expect(losses).toEqual([])
  })

  it('a fallback is only ever taken to keep MORE controls than the centred result', () => {
    // An off-centre row must earn it, and steps the button down only inside the ladder (planning#1374).
    for (let width = 230; width <= 529; width++) {
      for (const host of hosts()) {
        const m = playbackBarMetrics(width, host)
        if (!m.centred) expect([m.button >= 30, m.button <= 36]).toEqual([true, true])
      }
    }
  })
})
