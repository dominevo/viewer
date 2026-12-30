/**
 * carried-commands: what the viewer asked of the timeline while the player that can do it is being opened
 * (planning#1368). The media connection plays recordings and clips itself, so this is for a view that moves to WebRTC
 * for another reason: what is asked meanwhile is kept until the control channel there is open, and what was on the screen
 * is asked for again there, where it stood. Only what still counts is kept: a new position makes an older one pointless.
 */
import type { RecordedTrackSession } from '../playback/recorded-track-session'
import type { ClipPlace } from './media-clip'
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

/** The same for a clip. The media connection never asked the hub for it: it leaves a clip only for what it cannot do here. */
export function commandsToClip(
  { clip, offsetMs, rate }: ClipPlace,
  deviceId: number,
): readonly CarriedCommand<Pick<RecordedTrackSession, 'playClip' | 'setRate'>>[] {
  const { clipId, provider } = clip
  const plays = {
    what: 'playClip',
    run: (session: Pick<RecordedTrackSession, 'playClip'>) => session.playClip(deviceId, clipId, provider, offsetMs),
  }
  if (rate === 1) return [plays]
  return [plays, { what: 'setRate', run: (session: Pick<RecordedTrackSession, 'setRate'>) => session.setRate(rate) }]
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
