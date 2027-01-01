/**
 * The native live picture of one camera (iPhone only). The view draws the picture and nothing else: controls, overlays
 * and touches stay with what is drawn over it. `modules/live-picture/README.md` says what each event is for.
 */
import { requireNativeModule, requireNativeViewManager } from 'expo-modules-core'
import type { ComponentType, Ref } from 'react'
import type { NativeSyntheticEvent, ViewProps } from 'react-native'

export type LivePictureQuality = 'auto' | 'high' | 'mid' | 'low'

/** `play`: a person asked, and a sleeping camera may be woken. `glance`: anything else. */
export type LivePictureIntent = 'play' | 'glance'

export interface LivePictureSource {
  /** The address of the hub the app is signed in to: https (a socket) or http (a data channel). */
  readonly address: string
  /** The numeric device id. */
  readonly camera: number
  /**
   * `glance` when left out: a tile of a grid never wakes a battery camera, a tap does. Read when the source starts:
   * two sources of one address and camera are the same one, whatever they intend. A dial the player makes by itself
   * after a lost connection is always a glance.
   */
  readonly intent?: LivePictureIntent
}

/** Every word of a view carries the camera it is said of: one may still be on its way when the source changed. */
export interface LivePictureOf {
  readonly camera: number
}

export type LivePictureState =
  | { readonly state: 'connecting' | 'waking' | 'loading' | 'converting' | 'playing' | 'stalled' | 'reconnecting' }
  /**
   * `stopped`, `connection-lost`, `late`, `no-way` (an address no carrier leads to, or no camera), or the hub's own
   * word (`source-lost`, `access-changed`, …). After any of them but `stopped`, `reopen` asks again.
   */
  | { readonly state: 'ended'; readonly reason: string }

/** Of the coded picture, each time the decoder is given another one. */
export interface LivePictureAspect {
  readonly width: number
  readonly height: number
}

export interface LivePictureServed {
  /** A word of a later hub is handed on as it is. */
  readonly served: 'high' | 'mid' | 'low' | (string & {}) | null
  readonly codecPath: string
  readonly reduced: string | null
  /** The qualities the camera has, of `high`, `mid`, `low`. */
  readonly profiles: readonly ('high' | 'mid' | 'low')[]
  readonly autoStep: string | null
}

export interface LivePictureSound {
  readonly on: boolean
  readonly reason: string | null
}

/**
 * What came of a wish to hear the camera: once for the first sound that is heard, and before it once when none was for a
 * second. Later again, with `afterMs` 0, when the phone takes the sound away.
 */
export interface LivePictureHeard {
  readonly word: 'heard' | 'no-frames' | 'late' | 'renderer-failed' | 'timeline-stopped'
  /** Since sound was wanted. */
  readonly afterMs: number
  readonly frames: number
  /** Of them, those that came too shortly before their moment to be played. */
  readonly late: number
  /** The most one of them was late. */
  readonly lateByMs: number
  /** Frames the phone's renderer did not take, not being ready for more; absent in an older binary. */
  readonly refused?: number
  /** Of `renderer-failed`: the system's number. */
  readonly code?: number
}

/** Which picture is on the screen, told on every change, and every 100 ms while the same one stays. */
export interface LivePicturePresented {
  /** When the camera took it, epoch ms; `null` while the hub has not said. */
  readonly momentMs: number | null
  /** The same picture on the stream's own timeline. */
  readonly streamMs: number
  /** This phone's clock when the event left the player: `Date.now() - sentAtMs` is what the way here cost. */
  readonly sentAtMs: number
}

export type LivePictureInPicture =
  | { readonly state: 'started' | 'stopped' | 'failed' }
  /** The person asked for the app back: show the page of `camera`, then call `pictureInPictureRestored`. */
  | { readonly state: 'restore'; readonly camera: number | null }

type Heard<T> = (event: NativeSyntheticEvent<T>) => void

export interface LivePictureViewRef {
  /** The answer to `onTicketNeeded`: a ticket for one dial, or `null` when there is none. */
  handTicket(id: number, ticket: string | null): Promise<void>
  /** The answer to `onChannelOfferNeeded`: the hub's answer to the offer, or `null` when it gave none. */
  handChannelAnswer(id: number, answer: string | null): Promise<void>
  /**
   * The camera of the source once more, after `ended`: the same source is an equal prop and restarts nothing.
   * `play` for a person who asks ("Try again"), `glance` for anything else. Without a source it does nothing.
   */
  reopen(intent: LivePictureIntent): Promise<void>
  startPictureInPicture(): Promise<void>
  stopPictureInPicture(): Promise<void>
  pictureInPictureRestored(isShown: boolean): Promise<void>
  stop(): Promise<void>
}

export interface LivePictureViewProps extends ViewProps {
  readonly ref?: Ref<LivePictureViewRef>
  /** `null`: no picture. Another source ends the view of the one before. */
  readonly source: LivePictureSource | null
  /** `true` unless said otherwise. */
  readonly muted?: boolean
  readonly quality?: LivePictureQuality
  /**
   * `true`: the system's window starts when the app is left with a picture on. `false`, the default: only when
   * `startPictureInPicture` asks.
   */
  readonly startsPictureInPictureByItself?: boolean
  readonly onPictureState?: Heard<LivePictureState & LivePictureOf>
  readonly onPictureAspect?: Heard<LivePictureAspect & LivePictureOf>
  readonly onPictureQuality?: Heard<LivePictureServed & LivePictureOf>
  readonly onPictureSound?: Heard<LivePictureSound & LivePictureOf>
  readonly onPictureHeard?: Heard<LivePictureHeard & LivePictureOf>
  readonly onPicturePresented?: Heard<LivePicturePresented & LivePictureOf>
  readonly onPictureInPicture?: Heard<LivePictureInPicture>
  /** One for each dial: the first, and each one after a lost connection. Not answered within 5 s, it is none. */
  readonly onTicketNeeded?: Heard<{ readonly id: number }>
  /**
   * For an http address, one for each dial: give `offer` to the hub over the signed-in connection (a fresh ticket and
   * the offer to the hub's media channel procedure) and hand its answer to `handChannelAnswer`. Never log either.
   */
  readonly onChannelOfferNeeded?: Heard<{ readonly id: number; readonly offer: string }>
}

export const LivePictureView: ComponentType<LivePictureViewProps> = requireNativeViewManager('DominevoLivePicture')

interface LivePictureNative {
  footprintMb(): number
}

/** What the system counts against the app's process now, in MB. A page player's web content is another process. */
export function livePictureFootprintMb(): number {
  return requireNativeModule<LivePictureNative>('DominevoLivePicture').footprintMb()
}
