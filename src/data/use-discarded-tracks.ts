/**
 * Unconfirmed (discarded) detections for the theater timeline.
 *
 * They are read by their OWN query, never folded into the confirmed walk: a
 * failed or slow discarded read must not hide, delay or error the confirmed
 * tracks. The two lists meet only in {@link mergeDiscardedTracks}, at the hook
 * return of `useDeviceTracks`.
 *
 * The switch decides what is asked, not what is shown: OFF still asks for the
 * detections that were NOTIFIED (`notifiedOnly`) because those are always
 * visible; ON asks for all of them.
 */
import { useQuery } from '@tanstack/react-query'
import { useConnection } from '../connection/ConnectionProvider.js'
import { isMissingProcedureError } from '../auth/missing-procedure.js'
import { log } from '../lib/logger.js'
import { RECONCILE_MS } from './reconcile.js'
import { BULK_QUERY_DEADLINE_MS, capQuery } from './cap-query.js'
import { isUnconfirmed } from '../../shared/events/events-discard.js'
import type { ObjectEvent } from '../components/camera/theater/event-cluster.js'
import { mapRawTrackRows, toServerTrackZone, type ServerTrackZone } from './use-device-tracks.js'
import type { ZoneShape } from '../components/camera/theater/zone-filter.js'

/** Rows asked per page; a scope walks at most {@link DISCARDED_MAX_PAGES}. */
export const DISCARDED_PAGE_SIZE = 500
export const DISCARDED_MAX_PAGES = 4

export interface DiscardedWindowRequest {
  readonly deviceIds: readonly number[]
  readonly since: number
  readonly until: number
  readonly classes?: readonly string[]
  /** The drawn zone, for ONE camera only: like the confirmed read, a scope carries none. */
  readonly zone?: ServerTrackZone
  /** True while the switch is OFF: only the detections that were notified. */
  readonly notifiedOnly: boolean
}

/** What a discarded read answered; an older hub without the method is its own case. */
export type DiscardedRead =
  | { readonly kind: 'rows'; readonly events: readonly ObjectEvent[] }
  | { readonly kind: 'unsupported' }

/** Keep only rows that really carry a discard record: anything else would pose as confirmed. */
export function mapDiscardedRows(raw: unknown): ObjectEvent[] {
  return mapRawTrackRows(raw).events.filter(isUnconfirmed)
}

function inputBase(req: DiscardedWindowRequest): {
  since: number
  until: number
  limit: number
  classes?: string[]
  zone?: ServerTrackZone
  notifiedOnly?: true
} {
  return {
    since: req.since,
    until: req.until,
    limit: DISCARDED_PAGE_SIZE,
    ...(req.classes !== undefined && req.classes.length > 0 ? { classes: [...req.classes] } : {}),
    ...(req.zone !== undefined && req.deviceIds.length === 1 ? { zone: req.zone } : {}),
    ...(req.notifiedOnly ? { notifiedOnly: true as const } : {}),
  }
}

export async function fetchDiscardedWindow(
  client: Record<string, unknown>,
  req: DiscardedWindowRequest,
): Promise<DiscardedRead> {
  const options = { deadlineMs: BULK_QUERY_DEADLINE_MS, rethrow: true } as const
  try {
    if (req.deviceIds.length === 1) {
      const raw = await capQuery(
        client,
        'pipelineAnalytics',
        'listDiscardedTracks',
        { deviceId: req.deviceIds[0] ?? 0, ...inputBase(req) },
        options,
      )
      // A typed client that has no such method answers null: an older hub.
      if (raw === null) return { kind: 'unsupported' }
      // The method has no cursor and no way to ask for more than one page: a full
      // page may hide older rows, and the timeline cannot say so — leave a trace.
      if (raw.length >= DISCARDED_PAGE_SIZE) {
        log.warn('discarded-tracks', 'listDiscardedTracks returned a full page; older rows may be missing', {
          deviceId: req.deviceIds[0],
          count: raw.length,
        })
      }
      return { kind: 'rows', events: mapDiscardedRows(raw) }
    }
    const events: ObjectEvent[] = []
    const seen = new Set<string>()
    let cursor: string | undefined
    for (let page = 0; page < DISCARDED_MAX_PAGES; page += 1) {
      const raw = await capQuery(
        client,
        'pipelineAnalytics',
        'listRecentDiscardedTracks',
        { deviceIds: [...req.deviceIds], ...inputBase(req), ...(cursor !== undefined ? { cursor } : {}) },
        options,
      )
      if (raw === null) return page === 0 ? { kind: 'unsupported' } : { kind: 'rows', events }
      for (const ev of mapDiscardedRows(raw.tracks)) {
        if (!seen.has(ev.id)) {
          seen.add(ev.id)
          events.push(ev)
        }
      }
      const next = raw.nextCursor
      if (typeof next !== 'string') return { kind: 'rows', events }
      cursor = next
    }
    log.warn('discarded-tracks', 'listRecentDiscardedTracks hit its page bound', {
      deviceId: req.deviceIds[0],
      scope: req.deviceIds.length,
      count: events.length,
    })
    return { kind: 'rows', events }
  } catch (err) {
    if (isMissingProcedureError(err)) return { kind: 'unsupported' }
    log.warn('discarded-tracks', 'discarded read failed', {
      deviceId: req.deviceIds[0],
      scope: req.deviceIds.length,
      error: err instanceof Error ? err.message : String(err),
    })
    throw err
  }
}

/**
 * Confirmed first, unconfirmed after. A confirmed id wins a collision, and when
 * the confirmed walk has OLDER history still unread (`floorMs`), unconfirmed
 * items older than what is loaded are held back so the list never shows a
 * deeper past for one kind than for the other.
 */
export function mergeDiscardedTracks(
  confirmed: readonly ObjectEvent[] | undefined,
  discarded: readonly ObjectEvent[] | undefined,
  floorMs: number | null,
): ObjectEvent[] | undefined {
  if (discarded === undefined || discarded.length === 0) return confirmed === undefined ? undefined : [...confirmed]
  const base = confirmed ?? []
  const ids = new Set(base.map((e) => e.id))
  const extra = discarded.filter(
    (e) => !ids.has(e.id) && (floorMs === null || e.timestamp >= floorMs),
  )
  if (confirmed === undefined && extra.length === 0) return undefined
  return [...base, ...extra]
}

export interface DiscardedTracksResult {
  readonly events: readonly ObjectEvent[] | undefined
  /** The read failed (not "none"): the caller says so. */
  readonly failed: boolean
  readonly refetch: () => Promise<unknown>
}

export function useDiscardedTracks(
  ids: readonly number[],
  fromMs: number,
  toMs: number,
  enabled: boolean,
  showUnconfirmed: boolean,
  classes: readonly string[] | null,
  live: boolean,
  zone: ZoneShape | null,
): DiscardedTracksResult {
  const { controller, state } = useConnection()
  const idsKey = ids.join(',')
  const serverZone = toServerTrackZone(zone)
  const classesKey = classes === null ? '' : [...classes].sort().join(',')
  const query = useQuery<DiscardedRead>({
    queryKey: ['v2', 'analytics', 'discarded-tracks', { idsKey, fromMs, toMs, classesKey, all: showUnconfirmed, zone }],
    enabled: enabled && state === 'connected' && ids.length > 0,
    staleTime: RECONCILE_MS,
    refetchInterval: live ? RECONCILE_MS : false,
    placeholderData: (previous) => previous,
    queryFn: async (): Promise<DiscardedRead> => {
      const system = controller.getSystem()
      if (!system) return { kind: 'rows', events: [] }
      return fetchDiscardedWindow(system.trpcClient as Record<string, unknown>, {
        deviceIds: ids,
        since: fromMs,
        until: toMs,
        ...(classes !== null && classes.length > 0 ? { classes } : {}),
        ...(serverZone !== null ? { zone: serverZone } : {}),
        notifiedOnly: !showUnconfirmed,
      })
    },
  })
  return {
    events: query.data?.kind === 'rows' ? query.data.events : undefined,
    failed: query.isError,
    refetch: query.refetch,
  }
}
