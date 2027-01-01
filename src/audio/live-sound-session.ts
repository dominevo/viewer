/**
 * live-sound-session: the phone's audio session while the app itself plays a camera's sound (planning#1368, iOS). It is
 * the one place that changes the session for a live view: nothing changes before sound is wanted (planning#1771), a
 * call, the talk-back, the walkie and a video keep the session they set, and after the last sound it goes back.
 *
 * The registry (`audio-owners.ts`) says who is busy and changes nothing of the phone; this reads it.
 */
import { AppState, Platform } from 'react-native'

import { walkieHoldsAudioNow } from '../intercom/walkie-phase-probe.js'
import { log } from '../lib/logger.js'
import { audioOwners, type AudioOwnerKind, type AudioOwners } from './audio-owners.js'
import { listenNoMore, listenOnSilent } from './audio-session.js'

/** `taken`: asked for and answered. `theirs`: somebody else's session, left as it is. */
export type LiveSoundWord = 'taken' | 'theirs' | 'failed' | 'no-answer'

export interface LiveSoundHold {
  /** Never rejects, and never takes longer than `ANSWER_MAX_MS`: a phone that does not answer still plays. */
  readonly ready: Promise<LiveSoundWord>
  readonly release: () => void
}

export interface LiveSoundSession {
  hold(): LiveSoundHold
}

export interface LiveSoundPorts {
  readonly owners: Pick<AudioOwners, 'held' | 'subscribe'>
  readonly isWalkieOn: () => boolean
  readonly take: () => Promise<void>
  readonly giveBack: () => void
  /** Runs the listener each time the app is in front again. */
  readonly onForeground: (listener: () => void) => () => void
}

export const ANSWER_MAX_MS = 500

const SETS_ITS_OWN: ReadonlySet<AudioOwnerKind> = new Set(['intercom', 'call', 'walkie', 'video'])

export function createLiveSoundSession(ports: LiveSoundPorts): LiveSoundSession {
  let holds = 0
  let isOurs = false
  let stopWatching: (() => void) | null = null

  const isTheirs = (): boolean => ports.owners.held().some((kind) => SETS_ITS_OWN.has(kind)) || ports.isWalkieOn()

  const take = (): Promise<LiveSoundWord> => {
    if (isTheirs()) {
      isOurs = false
      return Promise.resolve('theirs')
    }
    isOurs = true
    let timer: ReturnType<typeof setTimeout> | undefined
    const answered = ports.take().then(
      () => 'taken' as const,
      (e: unknown) => {
        log.warn('live:sound', 'the audio session was refused', { error: e instanceof Error ? e.message : String(e) })
        return 'failed' as const
      },
    )
    const late = new Promise<LiveSoundWord>((resolve) => {
      timer = setTimeout(() => resolve('no-answer'), ANSWER_MAX_MS)
    })
    return Promise.race([answered, late]).finally(() => clearTimeout(timer))
  }

  const watch = (): (() => void) => {
    let wasTheirs = isTheirs()
    const unsubscribe = ports.owners.subscribe(() => {
      const isNowTheirs = isTheirs()
      if (wasTheirs === isNowTheirs) return
      wasTheirs = isNowTheirs
      if (isNowTheirs) isOurs = false
      else void take()
    })
    const unwatch = ports.onForeground(() => void take())
    return () => {
      unsubscribe()
      unwatch()
    }
  }

  return {
    hold() {
      holds += 1
      stopWatching ??= watch()
      const ready = take()
      let isReleased = false
      return {
        ready,
        release: () => {
          if (isReleased) return
          isReleased = true
          holds -= 1
          if (holds > 0) return
          stopWatching?.()
          stopWatching = null
          if (isOurs && !isTheirs()) ports.giveBack()
          isOurs = false
        },
      }
    },
  }
}

const NOTHING: LiveSoundSession = { hold: () => ({ ready: Promise.resolve('taken'), release: () => undefined }) }

/** The app's own. Only iOS has a silent switch that a session's category decides about. */
export const liveSoundSession: LiveSoundSession =
  Platform.OS === 'ios'
    ? createLiveSoundSession({
        owners: audioOwners,
        isWalkieOn: () => walkieHoldsAudioNow(),
        take: () => listenOnSilent(),
        giveBack: () => listenNoMore(),
        onForeground: (listener) => {
          const sub = AppState.addEventListener('change', (next) => {
            if (next === 'active') listener()
          })
          return () => sub.remove()
        },
      })
    : NOTHING
