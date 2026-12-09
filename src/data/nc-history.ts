/**
 * nc-history — the viewer's typed client onto `nc.listHistory`: the caller's own
 * notification deliveries (and, for an administrator, everyone's), newest first.
 *
 * Same transport as the rest of NC: an `nc.*` action on `pipeline-analytics`
 * over the `addons.custom` bridge, with viewer auth. Pure — no React, no
 * transport — so it is unit-tested with a mock delegate.
 *
 * Rows are parsed PER ROW (one row this build cannot decode costs that row, not
 * the list). Paging walks a cursor taken from the last WIRE row (so an
 * undecodable row never makes a page repeat); the next page starts at its
 * `createdAt` + `id`; a `truncated` answer continues at `resumeUntil`.
 */
import { z } from 'zod'
import { NcHistoryEntrySchema } from '@dominevo/types/client'
import type { NcHistoryEntry } from '@dominevo/types'
import type { NcClientDeps } from './notification-center.js'

/** Rows per page — the server's default, named so a spec can assert it. */
export const NC_HISTORY_PAGE_SIZE = 100

const HISTORY_ADDON = 'pipeline-analytics'

/** Where the next page starts. Absent on the first page. */
export interface NcHistoryCursor {
  readonly until: number
  readonly untilId?: string
}

export interface NcListHistoryInput {
  readonly allUsers?: true
  readonly limit: number
  readonly until?: number
  readonly untilId?: string
}

/** One decoded page. */
export interface NcHistoryPage {
  readonly entries: readonly NcHistoryEntry[]
  readonly truncated: boolean
  readonly resumeUntil?: number
  /** Rows the hub sent, before the per-row parse. */
  readonly received: number
  /** The cursor of the page after this one, or `undefined` at the end. */
  readonly next: NcHistoryCursor | undefined
}

/** The two fields a cursor needs, read off the raw last row. */
const CursorRowSchema = z.object({ id: z.string(), createdAt: z.number() })

const WireSchema = z.object({
  entries: z.array(z.unknown()),
  truncated: z.boolean().optional(),
  resumeUntil: z.number().optional(),
})

/** Build the wire input. `allUsers` is only ever sent as `true`. */
export function buildListHistoryInput(allUsers: boolean, cursor: NcHistoryCursor | undefined): NcListHistoryInput {
  return {
    ...(allUsers ? { allUsers: true as const } : {}),
    limit: NC_HISTORY_PAGE_SIZE,
    ...(cursor !== undefined ? { until: cursor.until } : {}),
    ...(cursor?.untilId !== undefined ? { untilId: cursor.untilId } : {}),
  }
}

/** Pure: decode one answer and work out where the next page starts. */
export function parseHistoryPage(raw: unknown): NcHistoryPage {
  const wire = WireSchema.parse(raw)
  const entries: NcHistoryEntry[] = []
  for (const row of wire.entries) {
    const parsed = NcHistoryEntrySchema.safeParse(row)
    if (parsed.success) entries.push(parsed.data)
  }
  const truncated = wire.truncated === true
  const last = CursorRowSchema.safeParse(wire.entries[wire.entries.length - 1])
  let next: NcHistoryCursor | undefined
  if (truncated && wire.resumeUntil !== undefined) next = { until: wire.resumeUntil }
  else if (wire.entries.length >= NC_HISTORY_PAGE_SIZE && last.success) {
    next = { until: last.data.createdAt, untilId: last.data.id }
  }
  return {
    entries,
    truncated,
    ...(wire.resumeUntil !== undefined ? { resumeUntil: wire.resumeUntil } : {}),
    received: wire.entries.length,
    next,
  }
}

export interface NcHistoryClient {
  readonly listHistory: (allUsers: boolean, cursor: NcHistoryCursor | undefined) => Promise<NcHistoryPage>
}

export function makeNcHistoryClient(deps: NcClientDeps): NcHistoryClient {
  return {
    listHistory: (allUsers, cursor) =>
      deps
        .addonsCustomMutate({
          addonId: HISTORY_ADDON,
          action: 'nc.listHistory',
          input: buildListHistoryInput(allUsers, cursor),
        })
        .then(parseHistoryPage),
  }
}

/** The title a row shows: what was sent, else the rule that fired. */
export function historyRowTitle(row: NcHistoryEntry): string {
  return row.title !== undefined && row.title.length > 0 ? row.title : row.ruleName
}

/** The body a row shows, if any. */
export function historyRowBody(row: NcHistoryEntry): string | undefined {
  return row.body !== undefined && row.body.length > 0 ? row.body : undefined
}
