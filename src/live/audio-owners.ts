/**
 * audio-owners — the one place that answers "is the app's audio busy".
 *
 * Whatever makes the phone play or capture sound (a live view with sound, a grid, the talk-back, a call, the walkie,
 * a video) holds a claim while it does; the speech engine refuses to start while any claim is held and aborts when
 * one appears. A claim is released by the function `claim` returned, which is idempotent: releasing twice, or after
 * the registry moved on, changes nothing. A leaked claim would silence speech for good and a missed one would let it
 * talk over a call, so every claim point releases on unmount, on mute / pause / end and on error.
 */

export type AudioOwnerKind = 'live' | 'grid' | 'intercom' | 'call' | 'walkie' | 'video'

export type AudioOwnersListener = () => void

export interface AudioOwners {
  /** Marks the audio busy for `kind` until the returned release runs. */
  claim(kind: AudioOwnerKind): () => void
  isBusy(): boolean
  /** The kinds currently held, in claim order, one entry per claim (two live views read `live, live`). */
  held(): readonly AudioOwnerKind[]
  /** Runs `listener` after every change of the held set; the returned function unsubscribes. */
  subscribe(listener: AudioOwnersListener): () => void
}

interface Claim {
  readonly id: number
  readonly kind: AudioOwnerKind
}

export function createAudioOwners(): AudioOwners {
  let claims: readonly Claim[] = []
  let listeners: readonly AudioOwnersListener[] = []
  let nextId = 0

  const notify = (): void => {
    for (const listener of listeners) listener()
  }

  return {
    claim(kind) {
      const mine: Claim = { id: nextId++, kind }
      claims = [...claims, mine]
      notify()
      let released = false
      return () => {
        if (released) return
        released = true
        claims = claims.filter((c) => c.id !== mine.id)
        notify()
      }
    },
    isBusy: () => claims.length > 0,
    held: () => claims.map((c) => c.kind),
    subscribe(listener) {
      listeners = [...listeners, listener]
      return () => {
        listeners = listeners.filter((l) => l !== listener)
      }
    },
  }
}

/** The app's registry: what the claim points use and what the speech engine reads. */
export const audioOwners: AudioOwners = createAudioOwners()
