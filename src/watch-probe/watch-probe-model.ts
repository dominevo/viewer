/**
 * The pure half of the watch diagnostics probe (planning#1242): what the phone hands the watch, and how a result the
 * watch measured is written to the log. Nothing here touches the network or the native module.
 *
 * The config is the hub base URL and the id of the one camera the long-poll watches, on the live plane with the
 * WATCH's own credential (planning#1282). It is never the phone's token or any credential. The base is never logged.
 */
import { parseWatchLink } from './watch-auto-pair-policy.js'
import type { WatchProbeConfig, WatchProbeResult, WatchProbeState } from 'dominevo-push-kit'

/** The sheet's watch state after a `watch-state` event: the link facts through the one parser the auto-pair uses, plus
 *  the paired and reachable flags. Nothing before activation answered (that answer is fresher than any guess), and any
 *  other event leaves the state alone. */
export function applyWatchState(previous: WatchProbeState | null, body: unknown): WatchProbeState | null {
  const link = parseWatchLink(body)
  if (previous === null || link === null || typeof body !== 'object' || body === null) return previous
  const contact: unknown = Reflect.get(body, 'lastContactAt')
  const lastContactAt = typeof contact === 'number' && contact > 0 ? contact : previous.lastContactAt
  return {
    supported: true,
    paired: Reflect.get(body, 'paired') === true,
    installed: link.installed,
    reachable: Reflect.get(body, 'reachable') === true,
    activated: link.activated,
    ...(lastContactAt === undefined ? {} : { lastContactAt }),
  }
}

export type WatchStatusId = 'paired' | 'installed' | 'open'

/** One row per fact the phone can read, each a plain yes/no: `open` is WCSession.isReachable, the watch app in the
 *  foreground right now, which is NOT the same as installed. No rows before the first answer or without a watch. */
export function watchStatusRows(state: WatchProbeState | null): readonly { readonly id: WatchStatusId; readonly on: boolean }[] {
  if (state === null || !state.supported) return []
  return [
    { id: 'paired', on: state.paired },
    { id: 'installed', on: state.installed },
    { id: 'open', on: state.reachable },
  ]
}

export const WATCH_PROBE_SCOPE = 'watch:probe'

/** `scheme://host[:port]` of the hub the phone is connected to, or null when it is not a web address. */
export function hubBaseOf(serverUrl: string | null | undefined): string | null {
  if (serverUrl === null || serverUrl === undefined) return null
  try {
    const parsed = new URL(serverUrl)
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null
    return parsed.origin
  } catch {
    return null
  }
}

/** The watch config, or null when the hub address is unusable or the camera id is not a device id. */
export function buildProbeConfig(serverUrl: string | null | undefined, cameraId: number): WatchProbeConfig | null {
  const hub = hubBaseOf(serverUrl)
  if (hub === null || !Number.isSafeInteger(cameraId) || cameraId <= 0) return null
  return { hub, camera: cameraId }
}

/** Anything URL-shaped in a text the watch sent is dropped before it is shown or logged. */
export function scrubProbeText(text: string): string {
  return text
    .split(' ')
    .map((token) => (token.includes('://') || token.includes('sig=') || /^\/[\w./-]*\.jpg/.test(token) ? '<url>' : token))
    .join(' ')
}

/** One line per result: verdict and the numbers, in the order the watch measured them. */
export function formatProbeResult(result: WatchProbeResult): string {
  const numbers = result.metrics.map((metric) => `${metric.name}=${scrubProbeText(metric.value)}`).join('; ')
  const error = result.error === undefined ? '' : ` error=${scrubProbeText(result.error)}`
  return `${result.id} ${result.status}${numbers === '' ? '' : ` ${numbers}`}${error}`
}

/** Reads what crossed WatchConnectivity as untrusted input: a malformed body is null, never a half result. */
export function parseProbeResult(body: unknown): WatchProbeResult | null {
  if (typeof body !== 'object' || body === null) return null
  const raw = body as Record<string, unknown>
  const { id, title, status, metrics, error } = raw
  if (typeof id !== 'string' || typeof title !== 'string') return null
  if (status !== 'pass' && status !== 'fail' && status !== 'unsupported') return null
  const parsedMetrics: { name: string; value: string }[] = []
  for (const entry of Array.isArray(metrics) ? metrics : []) {
    if (typeof entry !== 'object' || entry === null) continue
    const { name, value } = entry as Record<string, unknown>
    if (typeof name === 'string' && typeof value === 'string') parsedMetrics.push({ name, value })
  }
  return { id, title, status, metrics: parsedMetrics, ...(typeof error === 'string' ? { error } : {}) }
}
