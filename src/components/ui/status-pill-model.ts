/**
 * The status vocabulary of the plugin kit, pure. One word set for every plugin
 * (`StatusPill`), so "online" is the same colour and glyph in the Admin app, the
 * scraper and the next plugin. `unknown` is NOT `offline`: it means "no answer yet or no
 * way to tell" and is drawn dashed and neutral, never as a failure (an unanswered query is
 * not an empty answer).
 */
import type { BadgeLook, BadgeTone } from './badge-colors.js'

export const STATUS_KINDS = ['online', 'degraded', 'failed', 'updating', 'offline', 'unknown'] as const
export type StatusKind = (typeof STATUS_KINDS)[number]

export type StatusGlyph = 'check' | 'alert' | 'cross' | 'refresh' | 'wifi-off' | 'help'

export interface StatusLook {
  readonly tone: BadgeTone
  readonly look: BadgeLook
  readonly dashed: boolean
  readonly glyph: StatusGlyph
  /** Key under `v2.kit.status` and the English text used when the viewer has no such key. */
  readonly labelKey: string
  readonly fallback: string
}

const LOOKS: Readonly<Record<StatusKind, StatusLook>> = {
  online: { tone: 'success', look: 'fill', dashed: false, glyph: 'check', labelKey: 'v2.kit.status.online', fallback: 'Online' },
  degraded: { tone: 'warning', look: 'fill', dashed: false, glyph: 'alert', labelKey: 'v2.kit.status.degraded', fallback: 'Degraded' },
  failed: { tone: 'danger', look: 'fill', dashed: false, glyph: 'cross', labelKey: 'v2.kit.status.failed', fallback: 'Failed' },
  updating: { tone: 'info', look: 'fill', dashed: false, glyph: 'refresh', labelKey: 'v2.kit.status.updating', fallback: 'Updating' },
  offline: { tone: 'neutral', look: 'fill', dashed: false, glyph: 'wifi-off', labelKey: 'v2.kit.status.offline', fallback: 'Offline' },
  unknown: { tone: 'neutral', look: 'outline', dashed: true, glyph: 'help', labelKey: 'v2.kit.status.unknown', fallback: 'Unknown' },
}

export function statusLook(kind: StatusKind): StatusLook {
  return LOOKS[kind]
}

const ALIASES: Readonly<Record<string, StatusKind>> = {
  ok: 'online',
  up: 'online',
  running: 'online',
  healthy: 'online',
  ready: 'online',
  warning: 'degraded',
  warn: 'degraded',
  partial: 'degraded',
  error: 'failed',
  crashed: 'failed',
  terminal: 'failed',
  restarting: 'updating',
  starting: 'updating',
  down: 'offline',
  stopped: 'offline',
  disconnected: 'offline',
}

/**
 * A server word → the vocabulary. Anything that is not recognised (and `null` / `undefined`,
 * a status not yet answered) is `unknown` — never `offline`.
 */
export function toStatusKind(raw: string | null | undefined): StatusKind {
  if (raw === null || raw === undefined) return 'unknown'
  const word = raw.trim().toLowerCase()
  const exact = STATUS_KINDS.find((k) => k === word)
  if (exact !== undefined) return exact
  return ALIASES[word] ?? 'unknown'
}
