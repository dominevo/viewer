/**
 * sound-lines: the log lines of the sound of one view on the media connection (planning#1743). The player knows whether
 * it is heard, so nothing is looked up on the page as `sound-report.ts` does for WebRTC. The first line comes a moment
 * after the sound was asked for, a further one when that changes, and the last when it is muted or the view ends.
 */
import type { SoundNews } from '@dominevo/ui-library/media-player'
import { SOUND_REPORT_DELAY_MS } from '../embed/sound-report'

export interface SoundLines {
  readonly news: (news: SoundNews) => void
  readonly dispose: () => void
}

export function createSoundLines(post: (data: Readonly<Record<string, unknown>>) => void): SoundLines {
  let latest: SoundNews | null = null
  let said: string | null = null
  let isAsked = false
  let first: ReturnType<typeof setTimeout> | null = null

  const stopWaiting = (): void => {
    if (first !== null) clearTimeout(first)
    first = null
  }
  const say = (isAgain = false): void => {
    if (latest === null) return
    const { state, reason, isThere, report } = latest
    const line = `${state} ${reason ?? ''}`
    // Said again by the clock (`SoundNews.isAgain`): the state is the same, the report is not.
    if (line === said && !isAgain) return
    said = line
    post({ verdict: state, reason, isThere, ...report })
  }
  return {
    news: (news) => {
      latest = news
      if (news.state === 'muted' || news.state === 'ended') {
        stopWaiting()
        if (isAsked) say()
        isAsked = false
        said = null
        return
      }
      if (!isAsked) {
        isAsked = true
        first = setTimeout(() => {
          first = null
          say()
        }, SOUND_REPORT_DELAY_MS)
        return
      }
      // It waits after each change of the picture as well.
      if (first === null && news.state !== 'waiting') say(news.isAgain === true)
    },
    dispose: stopWaiting,
  }
}
