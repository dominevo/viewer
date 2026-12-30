/** talk-trouble: what a person is told of a talk that did not begin or stopped by itself. `null`: nothing to say. */
import type { TalkEnd, TalkNews, TalkObstacle, TalkRefusal } from '@dominevo/ui-library/media-player'
import type { TalkNote } from '../../../src/live/talk-notes'

function noteOfObstacle(obstacle: TalkObstacle | null): TalkNote {
  switch (obstacle) {
    case 'no-microphone-access':
      return 'talk-no-microphone'
    case 'hub':
      return 'talk-not-offered'
    case 'camera':
      return 'talk-camera'
    default:
      return 'talk-live'
  }
}

function noteOfRefusal(reason: TalkRefusal, obstacle: TalkObstacle | null): TalkNote {
  switch (reason) {
    case 'not-possible':
      return noteOfObstacle(obstacle)
    case 'busy':
      return 'talk-busy'
    case 'no-right':
    case 'camera':
      return 'talk-camera'
    case 'camera-asleep':
      return 'talk-asleep'
    case 'failed':
    case 'no-answer':
      return 'talk-failed'
    default:
      return 'talk-microphone'
  }
}

function noteOfEnd(reason: TalkEnd): TalkNote | null {
  switch (reason) {
    // The person did it.
    case 'released':
    case 'view-closed':
    case 'page-hidden':
    case 'recording':
      return null
    case 'no-right':
      return 'talk-camera'
    case 'microphone-lost':
      return 'talk-microphone'
    case 'failed':
      return 'talk-failed'
    default:
      return 'talk-ended'
  }
}

export type TalkOver = Extract<TalkNews, { readonly state: 'ended' | 'refused' }>

export const talkTroubleOf = (news: TalkOver): TalkNote | null =>
  news.state === 'refused' ? noteOfRefusal(news.reason, news.obstacle) : noteOfEnd(news.reason)
