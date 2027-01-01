/**
 * player-config — what a host gives the player page: the configuration it is loaded with, and the camera it takes later
 * (planning#1368). Both cross a trust boundary (injected JS, `postMessage`), so both are validated here.
 */
import { z } from 'zod'
import { HOST_PICTURE } from '../../../src/live/host-picture'
import { embedTargetSchema } from './set-device-command'
import { gridHighlightSchema, tileOverlaySchema } from './embed-grid-config'
import type { ConfigResult } from './host-bridge'

export const embedConfigSchema = z.object({
  serverUrl: z.string().min(1),
  token: z.string().min(1),
  deviceId: z.number().int().nonnegative(),
  target: embedTargetSchema,
  muted: z.boolean(),
  /** Show the live client-side stats overlay (host-toggleable via setStats). */
  stats: z.boolean().optional(),
  /** Per-camera highlight config (rendered IN the embed — a native border over
   *  the WebView is occluded by the video's compositing layer on iOS). */
  highlight: gridHighlightSchema.optional(),
  /** The indicators placed on the picture (same schema as a wall tile's). */
  overlay: tileOverlaySchema.optional(),
  /** Last-known snapshot data URL — cold-start poster only (before the first
   *  frame). The live stream + retained frame take over once playing. */
  snapshot: z.string().optional(),
  /** Deep-link "go to this moment" (epoch ms): enter recorded playback at this
   *  instant the moment the control channel opens — no host round-trip. The
   *  host clears it from the config once settled, so a reload never re-seeks. */
  initialSeekMs: z.number().positive().optional(),
  /** A CLIP to open on, instead of live. Same contract as `initialSeekMs`:
   *  read AT LOAD only, and it means the page never dials the live edge —
   *  which is what lets a sleeping battery camera play a file (D575). */
  initialClipId: z.string().min(1).optional(),
  initialClipProvider: z.string().min(1).optional(),
  initialClipProfile: z.string().min(1).optional(),
  /** The host answers ticket questions, so the page may use the hub's media connection (`src/live/page-ticket.ts`). */
  media: z.literal(true).optional(),
  /** The host draws the live picture itself, under the page (`src/live/host-picture.ts`). Nothing without `media`. */
  picture: z.literal(HOST_PICTURE).optional(),
  /** The host's picture can be heard as well. Absent, the page's own player takes over while the camera is heard. */
  pictureSound: z.literal(HOST_PICTURE).optional(),
  /** The host opens data channels for the page, so that connection is also there at an http address (`src/live/page-channel.ts`). */
  mediaChannel: z.literal(true).optional(),
  /** What the hub said last that its live connection can do (`src/lib/hub-word.ts`). Absent: nothing yet. */
  hubFeatures: z.array(z.string()).optional(),
  /** Loaded again by the host alone: no person asked, so a sleeping camera is not woken. */
  unasked: z.literal(true).optional(),
})

export type EmbedConfig = z.infer<typeof embedConfigSchema>

/** Loaded before a camera is chosen (`src/lib/page-camera.ts`). */
const waitingConfigSchema = z.object({ waiting: z.literal(true) })

export type PlayerPageConfig = EmbedConfig | z.infer<typeof waitingConfigSchema>

const takeCameraSchema = z.object({
  request: z.string().min(1),
  config: embedConfigSchema,
  box: z.object({ w: z.number().positive(), h: z.number().positive() }).optional(),
})

export type TakeCameraCommand = z.infer<typeof takeCameraSchema>

/** Paths and messages only: never the value, which may be a token. */
function issuesOf(error: z.ZodError): string {
  return error.issues.map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`).join('; ')
}

/** Parse the injected/handshake config into a host-bridge ConfigResult. */
export function parsePlayerPageConfig(raw: unknown): ConfigResult<PlayerPageConfig> {
  const waiting = waitingConfigSchema.safeParse(raw)
  if (waiting.success) return { ok: true, config: waiting.data }
  const parsed = embedConfigSchema.safeParse(raw)
  return parsed.success ? { ok: true, config: parsed.data } : { ok: false, error: issuesOf(parsed.error) }
}

/** The name a command asks to be answered by; `null` when it has none, and then nothing is done. */
export function requestOf(raw: unknown): string | null {
  const parsed = z.object({ request: z.string().min(1) }).safeParse(raw)
  return parsed.success ? parsed.data.request : null
}

export function parseTakeCamera(raw: unknown): ConfigResult<TakeCameraCommand> {
  const parsed = takeCameraSchema.safeParse(raw)
  return parsed.success ? { ok: true, config: parsed.data } : { ok: false, error: issuesOf(parsed.error) }
}
