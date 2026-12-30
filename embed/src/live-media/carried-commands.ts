/**
 * carried-commands: what the viewer asked of the timeline while the player that can do it is being opened
 * (planning#1368). The media connection plays recordings itself (`media-timeline.ts`), but not every clip: such a clip
 * moves the view to WebRTC, as talk does, and this keeps what was asked until the control channel there is open. A
 * recording that was on the screen is asked for again there, where it stood. Only what still counts is kept: a new
 * position makes an older one pointless.
 */
import type { RecordedTrackSession } from '../playback/recorded-track-session'
import type { RecordingPlace } from './media-timeline'

type Plays = Pick<RecordedTrackSession, 'playRecorded' | 'setRate'>

export interface CarriedCommand<S> {
  readonly what: string
  readonly run: (session: S) => boolean
}

/** What puts a control channel where the media connection's player stood. */
export function commandsTo(
  place: RecordingPlace | null,
  deviceId: number,
  profile: string,
): readonly CarriedCommand<Plays>[] {
  if (place === null) return []
  const { atMs, rate } = place
  const plays = { what: 'playRecorded', run: (session: Plays) => session.playRecorded(deviceId, atMs, profile) }
  return rate === 1 ? [plays] : [plays, { what: 'setRate', run: (session: Plays) => session.setRate(rate) }]
}

/** They say what is played, and end whatever was. */
const SOURCES: ReadonlySet<string> = new Set(['playRecorded', 'playClip'])
/** They move inside it: in a clip the time they name is the clip's own. `scrubEnd` arrives as `scrubCommit`. */
const MOVES: ReadonlySet<string> = new Set(['seek', 'scrubStart', 'scrubCommit'])
const GO_LIVE = 'goLive'

export function withCommand<S>(
  held: readonly CarriedCommand<S>[],
  next: CarriedCommand<S>,
): readonly CarriedCommand<S>[] {
  // The view is live already, and so is the one that is coming.
  if (next.what === GO_LIVE) return []
  const kept = held.filter(({ what }) => {
    if (SOURCES.has(next.what)) return what === 'setRate'
    if (MOVES.has(next.what)) return what === 'setRate' || what === 'playClip'
    return what !== next.what
  })
  return [...kept, next]
}

/** A still is asked for in a drag; outside one it is a stray sample. */
export const isStray = <S>(held: readonly CarriedCommand<S>[], what: string): boolean =>
  what === 'scrubTo' && !held.some((command) => command.what === 'scrubStart')
