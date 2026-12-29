/**
 * What the page can say about the sound a moment after it was turned on
 * (planning#1743: a view that opened silent and stayed silent). Pure.
 *
 * The two causes look the same from outside and need different fixes: no sound
 * arrives (`silentAtSource`: a remote track is `muted` while nothing is
 * received), or it arrives and the browser does not play it (an element that is
 * paused or muted, a track that is still switched off).
 */

/** Long enough for a new player to start, short enough to be about THIS press. */
export const SOUND_REPORT_DELAY_MS = 2_000

export interface SoundTrack {
  readonly enabled: boolean
  readonly silentAtSource: boolean
  readonly state: string
}

export interface SoundElement {
  readonly muted: boolean
  readonly paused: boolean
  readonly volume: number
  readonly readyState: number
  readonly tracks: readonly SoundTrack[]
}

export interface SoundReport {
  /** `playing`: one element at least has everything it needs, as far as the page can see. */
  readonly verdict: 'playing' | 'no-player' | 'no-audio-track' | 'nothing-received' | 'not-played'
  readonly elements: readonly SoundElement[]
}

function describe(video: HTMLVideoElement): SoundElement {
  const source = video.srcObject
  const tracks = source instanceof MediaStream ? source.getAudioTracks() : []
  return {
    muted: video.muted,
    paused: video.paused,
    volume: video.volume,
    readyState: video.readyState,
    tracks: tracks.map((track) => ({
      enabled: track.enabled,
      silentAtSource: track.muted,
      state: track.readyState,
    })),
  }
}

export function judgeSound(elements: readonly SoundElement[]): SoundReport['verdict'] {
  if (elements.length === 0) return 'no-player'
  const withTracks = elements.filter((element) => element.tracks.length > 0)
  if (withTracks.length === 0) return 'no-audio-track'
  const receiving = (track: SoundTrack): boolean => track.state === 'live' && !track.silentAtSource
  const fed = withTracks.filter((element) => element.tracks.some(receiving))
  if (fed.length === 0) return 'nothing-received'
  const heard = fed.some(
    (element) =>
      !element.muted &&
      !element.paused &&
      element.volume > 0 &&
      element.tracks.some((track) => receiving(track) && track.enabled),
  )
  return heard ? 'playing' : 'not-played'
}

export function readSound(root: ParentNode): SoundReport {
  const elements = Array.from(root.querySelectorAll('video')).map(describe)
  return { verdict: judgeSound(elements), elements }
}
