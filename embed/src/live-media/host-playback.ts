/**
 * host-playback: the page's playback, watched while the host draws the live picture (planning#1794). After each command
 * and each piece of news it says whether a recording or a clip is what is to be shown, which only the page's player can.
 */
import type { HostPictureController } from './host-picture-controller'
import type { PagePlayback } from './use-page-playback'

/** News that come with a picture of the page's player, or with its word that there is none to have. */
const SHOWN: ReadonlySet<string> = new Set(['position', 'scrub-drawn', 'gap'])
/** A refusal of one of these means the recording is not coming: no state of the player's need follow it. */
const OF_A_RECORDING: ReadonlySet<string> = new Set(['open', 'seek', 'scrubStart', 'scrubTo', 'scrubCommit', 'resume'])

interface News {
  readonly kind: string
  readonly command?: string
  readonly reason?: string
}

const isFailure = ({ kind, command, reason }: News): boolean =>
  (kind === 'refused' && command !== undefined && OF_A_RECORDING.has(command)) || (kind === 'over' && reason !== 'left')

export function watchPlayback(playback: PagePlayback, picture: HostPictureController): PagePlayback {
  const looks = (): void => picture.recorded(playback.place() !== null || playback.isClip())
  const then = <A extends unknown[]>(command: (...args: A) => void): ((...args: A) => void) => {
    return (...args) => {
      command(...args)
      looks()
    }
  }
  const heard = <N extends News>(tell: (news: N) => void): ((news: N) => void) => {
    return (news) => {
      tell(news)
      looks()
      if (SHOWN.has(news.kind) || isFailure(news)) picture.pageShows()
    }
  }
  return {
    ...playback,
    hold: then(playback.hold),
    news: heard(playback.news),
    clipNews: heard(playback.clipNews),
    again: then(playback.again),
    seek: then(playback.seek),
    scrubStart: then(playback.scrubStart),
    scrubTo: then(playback.scrubTo),
    scrubCommit: then(playback.scrubCommit),
    setRate: then(playback.setRate),
    step: then(playback.step),
    goLive: then(playback.goLive),
    playClip: (clipId, provider, offsetMs, asker) => {
      if (asker === 'press') picture.pressed()
      playback.playClip(clipId, provider, offsetMs, asker)
      looks()
    },
  }
}
