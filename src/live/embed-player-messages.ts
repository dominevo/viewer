/**
 * Player (single-camera) embed message vocabulary, mirroring the server
 * `EmbedPlayerPage` contract. `PlayerCommand` = host→embed; `PlayerHostMessage`
 * = embed→host (state / micState). Pure.
 */
import {
  HIGHLIGHT_SOUND_TONES,
  HIGHLIGHT_SOUND_VOLUMES,
  HIGHLIGHT_VIBRATION_INTENSITIES,
  type HighlightSoundTone,
  type HighlightSoundVolume,
  type HighlightVibrationIntensity,
} from '../../shared/highlight-actions.js'
import type { ChannelAnswerCommand } from './page-channel.js'
import type { TicketAnswerCommand } from './page-ticket.js'
import type { WebrtcTarget } from './signaling-types.js'
import { type TalkNote, talkNoteOf } from './talk-notes.js'
import type { GridHighlightEmbedConfig, TileOverlayEmbedConfig } from '../grid-embed/embed-config.js'
import type { DeviceInfoEmbed, ReservedSlotsEmbed } from './overlay-bridge.js'

export type EmbedPlayerState = 'connecting' | 'playing' | 'error'
export type MicState = 'idle' | 'starting' | 'talking' | 'error'

export type PlayerCommand =
  | { readonly kind: 'setMuted'; readonly value: boolean }
  | { readonly kind: 'setTarget'; readonly value: WebrtcTarget }
  | { readonly kind: 'setStats'; readonly value: boolean }
  | { readonly kind: 'setHighlight'; readonly value: GridHighlightEmbedConfig }
  | { readonly kind: 'setOverlay'; readonly value: TileOverlayEmbedConfig | null }
  | { readonly kind: 'setReservedSlots'; readonly value: ReservedSlotsEmbed }
  | { readonly kind: 'setControlsVisible'; readonly value: boolean }
  | { readonly kind: 'setPictureOnly'; readonly value: boolean }
  | { readonly kind: 'setDeviceInfo'; readonly value: DeviceInfoEmbed | null }
  | { readonly kind: 'setSnapshot'; readonly value: string }
  | { readonly kind: 'setMic'; readonly value: boolean }
  | { readonly kind: 'fit'; readonly w: number; readonly h: number }
  | { readonly kind: 'reconnect' }
  /** Host pushed a renewed access token (D812). Page: `__dominevoEmbedPage.setToken`. */
  | { readonly kind: 'setToken'; readonly value: string }
  /** Page: `__dominevoEmbedPage.ticketAnswer`. */
  | TicketAnswerCommand
  /** Page: `__dominevoEmbedPage.channelAnswer`. */
  | ChannelAnswerCommand

// `setDevice` is deliberately NOT here. The in-place camera swap (D483) lives
// in the SHARED `PlaybackCommand` vocabulary (`live-control-map.ts`) with the
// native and web encoders beside each other, because both player variants send
// it and a second copy in this union is exactly the fork those encoders exist
// to prevent.

/** Who tries again without a picture: the page itself, or nobody, because it would end the same. */
const RETRIERS = ['page', 'never'] as const
export type PlayerRetrier = (typeof RETRIERS)[number]

export interface PlayerStateMessage {
  readonly type: 'state'
  readonly state: EmbedPlayerState
  readonly message?: string
  /** Absent: the host does (`use-host-auto-retry`). */
  readonly retry?: PlayerRetrier
  /** No picture for so long that the person may want to change the live protocol. */
  readonly isLong?: boolean
  /** The hub said that it wakes the camera. */
  readonly isWaking?: boolean
  /** The camera it is said of. Absent from a page older than this field. */
  readonly deviceId?: number
}

export interface MicStateMessage {
  readonly type: 'micState'
  readonly state: MicState
  /** Why it is an `error` (`talk-notes.ts`). Absent: the page does not say. */
  readonly reason?: TalkNote
}

export type PlayerHostMessage =
  | PlayerStateMessage
  | MicStateMessage
  /** A highlight trigger fired its vibration action (planning#861); the host plays the haptic. */
  | { readonly type: 'highlightVibrate'; readonly intensity: HighlightVibrationIntensity }
  /** A highlight trigger fired its sound action (planning#936); the host plays the tone. */
  | HighlightSoundRequest

export interface HighlightSoundRequest {
  readonly type: 'highlightSound'
  readonly deviceId: number
  readonly tone: HighlightSoundTone
  readonly volume: HighlightSoundVolume
}

const PLAYER_STATES: readonly EmbedPlayerState[] = ['connecting', 'playing', 'error']
const MIC_STATES: readonly MicState[] = ['idle', 'starting', 'talking', 'error']

function coercePlayerState(m: Record<string, unknown>): PlayerStateMessage | null {
  const state = PLAYER_STATES.find((known) => known === m.state)
  if (state === undefined) return null
  const retry = RETRIERS.find((known) => known === m.retry)
  return {
    type: 'state',
    state,
    ...(typeof m.message === 'string' ? { message: m.message } : {}),
    ...(retry === undefined ? {} : { retry }),
    ...(m.isLong === true ? { isLong: true } : {}),
    ...(m.isWaking === true ? { isWaking: true } : {}),
    ...(typeof m.deviceId === 'number' ? { deviceId: m.deviceId } : {}),
  }
}

/** Validate an already-parsed embed→host message object (web postMessage). */
export function coercePlayerHostMessage(data: unknown): PlayerHostMessage | null {
  if (typeof data !== 'object' || data === null) return null
  const m = data as Record<string, unknown>
  if (m.type === 'state') return coercePlayerState(m)
  if (m.type === 'micState') {
    const state = MIC_STATES.find((known) => known === m.state)
    const reason = talkNoteOf(m.reason)
    return state === undefined ? null : { type: 'micState', state, ...(reason === null ? {} : { reason }) }
  }
  if (m.type === 'highlightVibrate') {
    const intensity = HIGHLIGHT_VIBRATION_INTENSITIES.find((i) => i === m.intensity)
    return intensity === undefined ? null : { type: 'highlightVibrate', intensity }
  }
  if (m.type === 'highlightSound') {
    const tone = HIGHLIGHT_SOUND_TONES.find((i) => i === m.tone)
    const volume = HIGHLIGHT_SOUND_VOLUMES.find((i) => i === m.volume)
    if (typeof m.deviceId !== 'number' || tone === undefined || volume === undefined) return null
    return { type: 'highlightSound', deviceId: m.deviceId, tone, volume }
  }
  return null
}

/** The same validator for the native host's JSON string form. */
export function parsePlayerVibrate(raw: string): HighlightVibrationIntensity | null {
  if (!raw.includes('"highlightVibrate"')) return null
  let data: unknown
  try {
    data = JSON.parse(raw)
  } catch {
    return null
  }
  const msg = coercePlayerHostMessage(data)
  return msg !== null && msg.type === 'highlightVibrate' ? msg.intensity : null
}

/** What the page says of its microphone, in the native host's JSON string form, else null. */
export function parseMicState(raw: string): MicStateMessage | null {
  if (!raw.includes('"micState"')) return null
  let data: unknown
  try {
    data = JSON.parse(raw)
  } catch {
    return null
  }
  const msg = coercePlayerHostMessage(data)
  return msg !== null && msg.type === 'micState' ? msg : null
}

/** The sound request in the native host's JSON string form, else null. */
export function parsePlayerSound(raw: string): HighlightSoundRequest | null {
  if (!raw.includes('"highlightSound"')) return null
  let data: unknown
  try {
    data = JSON.parse(raw)
  } catch {
    return null
  }
  const msg = coercePlayerHostMessage(data)
  return msg !== null && msg.type === 'highlightSound' ? msg : null
}
