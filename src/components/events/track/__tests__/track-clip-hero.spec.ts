/**
 * The track Clip lives in the top "Best shot" block (planning#1367): a switch
 * on the label row, the player in place of the still, and no Clip entry in the
 * Media strip. The mode rule is pure and asserted by value; the wiring is
 * asserted on the source, in the style of the neighbouring track-detail specs
 * (the detail has no renderer in this suite).
 */
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import enLocale from '../../../../../locales/en.json'
import itLocale from '../../../../../locales/it.json'
import { resolveHeroMode, resolveClipPlayback, trackClipWindow } from '../track-clip-window.js'

const read = (rel: string): string => readFileSync(join(process.cwd(), 'src', rel), 'utf8')
const view = (): string => read('components/events/track/TrackDetailView.tsx')
const WIN = trackClipWindow(1_000_000, 1_030_000)

describe('resolveHeroMode', () => {
  it('is the still until the Clip is opened for THIS track', () => {
    expect(resolveHeroMode(null, '1:a', WIN)).toBe('shot')
    expect(resolveHeroMode('1:a', '1:a', WIN)).toBe('clip')
  })

  it('prev/next resets to the still: the Clip was opened for another track', () => {
    expect(resolveHeroMode('1:a', '1:b', WIN)).toBe('shot')
  })

  it('never shows the Clip without a covered window', () => {
    expect(resolveHeroMode('1:a', '1:a', null)).toBe('shot')
    // The real gate: no recorded coverage over the window resolves to null.
    expect(resolveClipPlayback(WIN, [])).toBeNull()
  })
})

describe('TrackDetailView wiring', () => {
  it('renders the switch only when the clip is available', () => {
    expect(view()).toMatch(/\{clipAvailable \? \(\s*<View style=\{styles\.heroSwitch\}>\s*<SegmentedControl/)
  })

  it('swaps the zoomable image for the player (the image is not mounted in Clip mode)', () => {
    const src = view()
    const clipAt = src.indexOf('{clipShown && clipWindow !== null ? (')
    const heroImageAt = src.indexOf('resetKey={`hero:${track.bestEventId}`}')
    expect(clipAt).toBeGreaterThan(-1)
    expect(heroImageAt).toBeGreaterThan(clipAt)
    // The player sits in the ternary's first arm, the image in the other.
    expect(src.slice(clipAt, heroImageAt)).toContain('<TrackClipPlayer')
    expect(src.slice(clipAt, heroImageAt)).toContain(') : (')
  })

  it('has no Clip tile or Clip branch left in the Media strip and viewer', () => {
    const src = view()
    expect(src).not.toContain('ClipTile')
    expect(src).not.toContain("kind: 'clip'")
    expect(src).not.toContain('onSelectClip')
    expect(src.match(/<TrackClipPlayer/g)).toHaveLength(1)
  })

  it('keys the opened Clip by the track, so navigation cannot carry the player over', () => {
    const src = view()
    expect(src).toContain('const [clipOpenFor, setClipOpenFor] = useState<string | null>(null)')
    expect(src).toContain('resolveHeroMode(clipOpenFor, trackKey, clipWindow)')
  })

  it('forgets the opened Clip on a track change, so A -> B -> A returns on the still', () => {
    // The key rule alone cannot do it: A's key matches again on the way back.
    expect(view()).toContain('useEffect(() => { setClipOpenFor(null) }, [trackKey])')
    expect(resolveHeroMode('1:a', '1:a', WIN)).toBe('clip')
  })

  it('the bar names its go-live slot "Restart" for a clip, in both languages', () => {
    expect(read('components/events/track/TrackClipPlayer.tsx')).toContain('restartLabel={t(')
    const tracks = (l: unknown): Record<string, string> =>
      (l as { v2: { tracks: Record<string, string> } }).v2.tracks
    expect(tracks(enLocale).clipRestart).toBe('Restart')
    expect(tracks(itLocale).clipRestart).toBe('Ricomincia')
  })
})
