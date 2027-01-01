/**
 * The native live picture of one camera (iPhone only). The view draws the picture and nothing else: controls, overlays
 * and touches stay with what is drawn over it. `modules/live-picture/README.md` says what each event is for.
 */
import { requireNativeViewManager } from 'expo-modules-core'
import type { ComponentType, Ref } from 'react'
import type { NativeSyntheticEvent, ViewProps } from 'react-native'

export type LivePictureQuality = 'auto' | 'high' | 'mid' | 'low'

export interface LivePictureSource {
  /** The https address of the hub the app is signed in to. */
  readonly address: string
  /** The numeric device id. */
  readonly camera: number
}

export type LivePictureState =
  | { readonly state: 'connecting' | 'waking' | 'loading' | 'converting' | 'playing' | 'stalled' | 'reconnecting' }
  /** `stopped`, `connection-lost`, `late`, `no-way`, or the hub's own word (`source-lost`, `access-changed`, …). */
  | { readonly state: 'ended'; readonly reason: string }

/** Of the coded picture, each time the decoder is given another one. */
export interface LivePictureAspect {
  readonly width: number
  readonly height: number
}

export interface LivePictureServed {
  readonly served: 'high' | 'mid' | 'low' | null
  readonly codecPath: string
  readonly reduced: string | null
  readonly profiles: readonly string[]
  readonly autoStep: string | null
}

export interface LivePictureSound {
  readonly on: boolean
  readonly reason: string | null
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
  readonly onPictureState?: Heard<LivePictureState>
  readonly onPictureAspect?: Heard<LivePictureAspect>
  readonly onPictureQuality?: Heard<LivePictureServed>
  readonly onPictureSound?: Heard<LivePictureSound>
  readonly onPicturePresented?: Heard<LivePicturePresented>
  readonly onPictureInPicture?: Heard<LivePictureInPicture>
  /** One for each dial: the first, and each one after a lost connection. Not answered within 5 s, it is none. */
  readonly onTicketNeeded?: Heard<{ readonly id: number }>
}

export const LivePictureView: ComponentType<LivePictureViewProps> = requireNativeViewManager('DominevoLivePicture')
