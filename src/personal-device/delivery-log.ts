/** Keeps the {@link DeliveryTally} of each hub on disk and writes its line to the hub when one is due. */
import { flushLogsNow, log } from '../lib/logger.js'
import { countOutcome, EMPTY_TALLY, lineDue, parseTally, type DeliveryTally } from './delivery-tally.js'
import { createHubDocument } from './hub-document.js'
import type { ReportOutcome } from './reporter.js'

export const DELIVERY_STORAGE_KEY = 'dominevo.v2.personal-device.delivery'
/** Listed in the logger's always-shipped scopes. */
export const DELIVERY_LOG_SCOPE = 'personal-device:delivery'

const document = createHubDocument<DeliveryTally>(DELIVERY_STORAGE_KEY, parseTally)

/** Counting never gets in the way of a report: a write that fails costs a count, and says so. */
async function change(serverId: string, next: (tally: DeliveryTally) => DeliveryTally): Promise<void> {
  try {
    await document.update(serverId, next)
  } catch (error: unknown) {
    log.info('personal-device', 'delivery count not saved', { error: error instanceof Error ? error.message : String(error) })
  }
}

export function countFixes(serverId: string, count: number): Promise<void> {
  return change(serverId, (tally) => ({ ...tally, fixes: tally.fixes + count }))
}

export function countCrossing(serverId: string): Promise<void> {
  return change(serverId, (tally) => ({ ...tally, crossings: tally.crossings + 1 }))
}

export function countDropped(serverId: string, count: number): Promise<void> {
  return change(serverId, (tally) => ({ ...tally, dropped: tally.dropped + count }))
}

/** The person signed out: the next one's line does not tell about this one's days. */
export function forgetDeliveryCount(serverId: string): Promise<void> {
  return document.clear(serverId, EMPTY_TALLY)
}

export async function countReport(serverId: string, deviceId: number | null, outcome: ReportOutcome): Promise<void> {
  const now = Date.now()
  const lines: DeliveryTally[] = []
  await change(serverId, (tally) => {
    const counted = countOutcome(tally, outcome)
    // Only right after an accepted report: that is when there is a connection to carry the line.
    if (outcome.kind !== 'sent' || !lineDue(counted, now)) return counted
    lines.push(counted)
    return { ...EMPTY_TALLY, lineAt: now }
  })
  for (const { lineAt, longestWaitMs, ...counts } of lines) {
    log.info(DELIVERY_LOG_SCOPE, 'position delivery since the last line', {
      deviceId,
      ...counts,
      longestWaitMin: Math.round(longestWaitMs / 60_000),
      sinceMin: lineAt === 0 ? null : Math.round((now - lineAt) / 60_000),
    })
    // The OS may stop the app any moment after a background report.
    void flushLogsNow()
  }
}
