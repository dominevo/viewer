/**
 * The pure half of the watch diagnostics probe (planning#1242): what the phone hands the watch, and how a result the
 * watch measured is written to the log. Nothing here touches the network or the native module.
 *
 * The config is the hub base URL and ONE short-lived signed live path from `cameraStreams.getJpegLiveGrant`. It is
 * never the phone's token or any credential. Neither the base nor the path is ever logged.
 */
import type { WatchProbeConfig, WatchProbeResult } from 'dominevo-push-kit'

export const WATCH_PROBE_SCOPE = 'watch:probe'

/** The slice of the grant answer the watch needs. */
export interface JpegLiveGrantLike {
  readonly url: string
  readonly expiresAt: number
}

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

/** The watch config, or null when the hub address is unusable or the grant is not a root-relative path. */
export function buildProbeConfig(serverUrl: string | null | undefined, grant: JpegLiveGrantLike): WatchProbeConfig | null {
  const hub = hubBaseOf(serverUrl)
  if (hub === null || !grant.url.startsWith('/') || grant.url.startsWith('//')) return null
  if (!Number.isFinite(grant.expiresAt)) return null
  return { hub, path: grant.url, exp: grant.expiresAt }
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
