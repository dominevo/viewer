/**
 * recording-sound: the camera's sound for a recording of the live picture, over the hub's media connection
 * (planning#1368). The player lends it as a track, whether or not a person listens, and gets it back at every end.
 *
 * A camera without a microphone is no news. Of one that has sound, the page says why a recording is without it.
 */
import type { LentSound, LiveSession, SoundTrackNews } from '@dominevo/ui-library/media-player'
import { type RefObject, useState } from 'react'
import type { LiveNotes, RecordingNote } from '../../../src/live/live-notes'
import { type CaptureSound, recorderTakesSound } from '../live/live-capture'

export interface RecordingSoundInput {
  /** `null`: the media connection does not draw this view. */
  readonly session: () => Pick<LiveSession, 'soundTrackOutlook' | 'askForSoundTrack'> | null
  /** This browser can write a file with sound. */
  readonly takesSound: () => boolean
  readonly tell: (note: RecordingNote | null) => void
  readonly log: (data: Readonly<Record<string, unknown>>) => void
}

export interface RecordingSound extends CaptureSound {
  /** Whether the camera has sound. `null`: the hub has not said. */
  knows(isThere: boolean | null): void
  /** A person touched the picture, which lies under a layer of the host: this page has no touch of its own. */
  touched(): void
}

/** Made once, for one camera: what it is given must be good for the life of the player. */
export function useRecordingSound(
  deviceId: number,
  session: RefObject<LiveSession | null>,
  tellNotes: (changed: Pick<LiveNotes, 'recording'>) => void,
  post: (message: Record<string, unknown>) => void,
): RecordingSound {
  const [sound] = useState(() =>
    createRecordingSound({
      session: () => session.current,
      takesSound: recorderTakesSound,
      tell: (recording) => tellNotes({ recording }),
      log: (data) => post({ type: 'log', scope: 'live-audio', msg: 'sound of the recording', data: { deviceId, ...data } }),
    }),
  )
  return sound
}

/** `null`: it comes, or passes, or the camera has none. */
function noteOf(news: SoundTrackNews): RecordingNote | null {
  if (news.kind === 'blocked') return 'record-blocked'
  if (news.kind === 'ended') return news.reason === 'browser' ? 'record-unplayable' : null
  if (news.kind === 'sounding') return null
  switch (news.reason) {
    case 'no-right':
      return 'record-no-right'
    case 'codec':
      return 'record-unplayable'
    case 'failed':
      return 'record-failed'
    default:
      return null
  }
}

export function createRecordingSound({ session, takesSound, tell, log }: RecordingSoundInput): RecordingSound {
  let isRecording = false
  let isThere: boolean | null = null
  let lent: LentSound | null = null
  let why: RecordingNote | null = null
  let said: RecordingNote | null = null

  const says = (): void => {
    // The hub refuses the sound of a camera without saying whether there is any.
    const isMissed = isThere === true || (isThere === null && why === 'record-no-right')
    const note = isRecording && isMissed ? why : null
    if (note === said) return
    said = note
    tell(note)
  }
  const isWithout = (reason: RecordingNote | null, word: string): null => {
    log({ sound: 'none', reason: word })
    why = reason
    says()
    return null
  }
  const hears = (news: SoundTrackNews): void => {
    log({ sound: news.kind, ...('reason' in news ? { reason: news.reason } : {}) })
    why = noteOf(news)
    says()
  }

  return {
    begin: () => {
      const from = session()
      if (from === null) return null
      isRecording = true
      why = null
      const outlook = from.soundTrackOutlook
      switch (outlook) {
        case 'no-track':
        case 'not-served':
        case 'view-closed':
          return isWithout(null, outlook)
        case 'no-right':
          return isWithout('record-no-right', outlook)
        case 'codec':
        case 'browser':
          return isWithout('record-unplayable', outlook)
        case 'possible':
          isThere = true
          break
        case 'not-known':
        case 'no-picture':
      }
      if (!takesSound()) return isWithout('record-unplayable', 'no recorder type')
      const answer = from.askForSoundTrack(hears)
      if (!answer.ok) return isWithout(answer.reason === 'browser' ? 'record-unplayable' : null, answer.reason)
      lent = answer
      return answer.track
    },
    refused: () => {
      lent?.giveBack()
      lent = null
      isWithout('record-unplayable', 'recorder')
    },
    end: () => {
      isRecording = false
      lent?.giveBack()
      lent = null
      says()
    },
    knows: (is) => {
      isThere = is
      says()
    },
    touched: () => {
      // The player waits for a touch in its own document, and has no other way to be told of one.
      if (lent !== null && why === 'record-blocked') document.dispatchEvent(new Event('pointerup'))
    },
  }
}
