/**
 * kit-ai-apple-status — the last status the system answered, kept so `status()` can be a synchronous snapshot
 * (planning#1520).
 *
 * - Before the first answer the status is `unknown`: not learned yet is never "unavailable".
 * - A read that rejects, or answers something that is not a status, is `unknown` too — also after a good answer.
 * - Without the native function there is nothing to learn: `unavailable: not-supported`, at once and for good.
 * - Only a READ writes here. A run has no way in, so a refusal or a failure of one text cannot change the status.
 * - Two reads may overlap (a foreground event during the first read): only the latest one started is kept.
 */
import type { AiDeviceEngineStatus } from './kit-ai-engine.js'

export interface AppleStatusCell {
  current(): AiDeviceEngineStatus
  /** Asks the system again. Never rejects. */
  refresh(): Promise<void>
  /** Called after the status changed. Returns the way to stop. */
  subscribe(listener: () => void): () => void
}

export type AppleStatusRead = () => Promise<unknown>
export type AppleStatusParse = (wire: unknown) => AiDeviceEngineStatus | null

const UNKNOWN: AiDeviceEngineStatus = { state: 'unknown' }
const ABSENT: AiDeviceEngineStatus = { state: 'unavailable', reason: 'not-supported' }

export function createAppleStatusCell(read: AppleStatusRead | null, parse: AppleStatusParse): AppleStatusCell {
  const listeners = new Set<() => void>()
  let status: AiDeviceEngineStatus = read === null ? ABSENT : UNKNOWN
  let latest = 0

  const set = (next: AiDeviceEngineStatus): void => {
    // The same answer keeps the same object: a reader comparing snapshots sees no change where there is none.
    if (JSON.stringify(next) === JSON.stringify(status)) return
    status = next
    for (const listener of [...listeners]) {
      try {
        listener()
      } catch {
        // One listener that throws must not keep the others from hearing.
      }
    }
  }

  const ask = async (reader: AppleStatusRead): Promise<AiDeviceEngineStatus> => {
    try {
      return parse(await reader()) ?? UNKNOWN
    } catch {
      return UNKNOWN
    }
  }

  return {
    current: () => status,
    async refresh() {
      if (read === null) return
      latest += 1
      const mine = latest
      const next = await ask(read)
      if (mine === latest) set(next)
    },
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
  }
}
