/**
 * Shared single-camera embed config — the payload the player embed reads as
 * `window.__DOMINEVO_EMBED__`. The shape MUST match the server's
 * `embedConfigSchema`. Pure. Used by `LiveViewWebView.tsx` (native) and
 * `LiveView.web.tsx` (web).
 */
import type { HOST_PICTURE } from './host-picture.js'
import type { InitialClip } from './live-view-types.js'
import type { WebrtcTarget } from './signaling-types.js'
import type { GridHighlightEmbedConfig, TileOverlayEmbedConfig } from '../grid-embed/embed-config.js'

export interface EmbedConfig {
  readonly serverUrl: string
  readonly token: string
  readonly deviceId: number
  readonly target: WebrtcTarget
  readonly muted: boolean
  readonly stats: boolean
  readonly highlight?: GridHighlightEmbedConfig
  /** The indicators placed on the picture (the page draws them). */
  readonly overlay?: TileOverlayEmbedConfig
  readonly snapshot?: string
  /** Deep-link "go to this moment" (`?at=` → epoch ms): the embed enters
   *  recorded playback at this instant on its own, the moment its control
   *  channel opens — no host round-trip. Omitted ⇒ the player opens live. */
  readonly initialSeekMs?: number
  /** The clip the page opens on — see `LiveViewProps.initialClip`. */
  readonly initialClipId?: string
  readonly initialClipProvider?: string
  readonly initialClipProfile?: string
  /** The page may play over the hub's media connection: this host answers its ticket questions (`page-ticket.ts`).
   *  Absent without the setting, and the page then plays as it always did. */
  readonly media?: true
  /** This host draws the live picture itself, under the page (`host-picture.ts`). Only with `media`. */
  readonly picture?: typeof HOST_PICTURE
  /** The host's picture can be heard as well. Absent, the page's own player takes over while the camera is heard. */
  readonly pictureSound?: typeof HOST_PICTURE
  /** This host opens data channels for the page (`page-channel.ts`), so the media connection is also there at an http
   *  address. Of the host, not of a camera: every page is told, also one that is offered the connection later. */
  readonly mediaChannel?: true
  /** What the hub said last that its live connection can do (`lib/hub-word.ts`). Absent: it has said nothing yet. */
  readonly hubFeatures?: readonly string[]
  /** The host loads the page again by itself. The page then opens the camera without waking it. */
  readonly unasked?: true
}

/** The clip a player is asked to open on, as the page's configuration names it. */
export function clipConfigOf(
  clip: InitialClip | undefined,
): Pick<EmbedConfig, 'initialClipId' | 'initialClipProvider' | 'initialClipProfile' | 'unasked'> {
  if (clip === undefined) return {}
  return {
    initialClipId: clip.clipId,
    initialClipProvider: clip.provider,
    ...(clip.profile === undefined ? {} : { initialClipProfile: clip.profile }),
    // Nobody pressed for this page: it shows that there is a clip, and waits for the person.
    ...(clip.isSpent === true ? { unasked: true } : {}),
  }
}

export type BuildPlayerEmbedConfigInput = Omit<EmbedConfig, 'mediaChannel'>

export function buildPlayerEmbedConfig(input: BuildPlayerEmbedConfigInput): EmbedConfig {
  return {
    serverUrl: input.serverUrl,
    token: input.token,
    deviceId: input.deviceId,
    target: input.target,
    muted: input.muted,
    stats: input.stats,
    ...(input.highlight ? { highlight: input.highlight } : {}),
    ...(input.overlay ? { overlay: input.overlay } : {}),
    ...(input.snapshot ? { snapshot: input.snapshot } : {}),
    ...(input.initialSeekMs !== undefined ? { initialSeekMs: input.initialSeekMs } : {}),
    ...(input.initialClipId !== undefined ? { initialClipId: input.initialClipId } : {}),
    ...(input.initialClipProvider !== undefined ? { initialClipProvider: input.initialClipProvider } : {}),
    ...(input.initialClipProfile !== undefined ? { initialClipProfile: input.initialClipProfile } : {}),
    ...(input.media === true ? { media: true } : {}),
    ...(input.media === true && input.picture !== undefined ? { picture: input.picture } : {}),
    ...(input.media === true && input.picture !== undefined && input.pictureSound !== undefined ? { pictureSound: input.pictureSound } : {}),
    mediaChannel: true,
    ...(input.hubFeatures !== undefined ? { hubFeatures: input.hubFeatures } : {}),
    ...(input.unasked === true ? { unasked: true } : {}),
  }
}
