/**
 * page-timeline: the timeline of the page of one camera while the media connection draws it (planning#1368), with its
 * news as the messages the host has always had from the WebRTC player: `recState`, `position`, `presented`,
 * `servedProfile`, `scrubDrawn`. Why a recording is not shown goes with the other notes of the picture.
 */
import type { OpenedPicture } from '@dominevo/ui-library/media-player'
import type { LiveNotes } from '../../../src/live/live-notes'
import type { EmbedTarget } from '../embed/set-device-command'
import type { StepWatch } from '../playback/step-watch'
import type { TimelineGestureWatch } from '../playback/timeline-gesture-watch'
import type { OverlayPlaybackFeedApi } from '../playback/use-overlay-playback'
import { createMediaTimeline, type MediaTimeline, type MediaTimelineInput } from './media-timeline'

export interface PageTimelineInput {
  readonly deviceId: number
  /** The moment the page was opened at. */
  readonly startMs: number | undefined
  readonly post: (message: Readonly<Record<string, unknown>>) => void
  readonly overlay: OverlayPlaybackFeedApi
  readonly gestures: TimelineGestureWatch
  readonly steps: () => StepWatch
  /** Heard again with each picture: whoever is told passes on what is new. */
  readonly tellNotes: (changed: Pick<LiveNotes, 'recorded'>) => void
  /** A player that is being made (`media-timeline.ts`). */
  readonly coming?: MediaTimelineInput['coming']
}

export interface PageTimeline extends MediaTimeline {
  /** The profile a recording is sent in. */
  served(picture: Pick<OpenedPicture, 'served'>, target: EmbedTarget): void
}

export function createPageTimeline(input: PageTimelineInput): PageTimeline {
  const { deviceId, startMs, post, overlay, gestures, steps, tellNotes, coming } = input
  let servedSaid: string | null = null
  const timeline = createMediaTimeline({
    startMs: startMs ?? null,
    gestures,
    ...(coming === undefined ? {} : { coming }),
    hears: {
      state: (state) => {
        steps().state(state)
        post({ type: 'recState', state })
      },
      shows: overlay.state,
      position: (positionMs) => {
        steps().position(positionMs)
        steps().presented(positionMs)
        overlay.position(positionMs)
        overlay.presented(positionMs)
        post({ type: 'position', positionMs })
        // This player names the picture on the screen, and no other.
        post({ type: 'presented', positionMs })
      },
      scrubDrawn: () => post({ type: 'scrubDrawn' }),
      stepRefused: () => steps().refused('the player did not take the step'),
      note: (recorded) => tellNotes({ recorded }),
      notDone: (what, reason, data) =>
        post({ type: 'log', scope: 'recorded:session', msg: 'recording not shown', data: { deviceId, what, reason, ...data } }),
    },
  })
  return {
    ...timeline,
    served: ({ served: profile }, target) => {
      if (timeline.place() === null) {
        servedSaid = null
        return
      }
      if (profile !== 'high' && profile !== 'mid' && profile !== 'low') return
      // "Automatic" asks for no profile: whatever comes is what was wanted.
      const requested = target.kind === 'profile' ? target.profile : profile
      const said = `${profile}<${requested}`
      if (said === servedSaid) return
      servedSaid = said
      post({ type: 'servedProfile', profile, requested })
    },
  }
}
