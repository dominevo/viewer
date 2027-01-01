/** planning#1794 — what the page's playback says to the picture the host draws: when the page's own is to be seen. */
import { describe, expect, it, vi } from 'vitest'
import type { HostPictureController } from '../host-picture-controller'
import { watchPlayback } from '../host-playback'
import type { PagePlayback } from '../use-page-playback'

function watched() {
  const picture = { recorded: vi.fn(), pageShows: vi.fn(), pressed: vi.fn() }
  const playback = { news: () => undefined, clipNews: () => undefined, place: () => ({ atMs: 1, rate: 1 }), isClip: () => false }
  // Only what the watcher reads of the two.
  const fake = <T extends object>(of: object): T =>
    Object.create(null, Object.fromEntries(Object.entries(of).map(([name, value]) => [name, { value }])))
  const made = watchPlayback(fake<PagePlayback>(playback), fake<HostPictureController>(picture))
  return { made, picture }
}

describe('a recording or a clip the player will not open', () => {
  it.each(['open', 'seek', 'scrubCommit'])('shows the page’s own: no live picture stays under it (%s)', (command) => {
    const { made, picture } = watched()
    made.news({ kind: 'refused', command, reason: 'no-recording' })
    expect(picture.pageShows).toHaveBeenCalled()
  })

  it('is not one that refused something of the picture that is there', () => {
    const { made, picture } = watched()
    made.news({ kind: 'refused', command: 'setRate', reason: 'command-unsupported' })
    expect(picture.pageShows).not.toHaveBeenCalled()
  })

  it('shows the page’s word of a clip that is over, but not of one that was left', () => {
    const { made, picture } = watched()
    made.clipNews({ kind: 'over', reason: 'left', detail: null, offsetMs: 0, isFinal: true })
    expect(picture.pageShows).not.toHaveBeenCalled()
    made.clipNews({ kind: 'over', reason: 'source-lost', detail: null, offsetMs: 0, isFinal: true })
    expect(picture.pageShows).toHaveBeenCalled()
  })
})
