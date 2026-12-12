/**
 * The state of one long-running operation (an update, a restart), pure. A job moves forward
 * only: queued → running → succeeded | failed; `retry` is the one way back (to queued).
 * Progress is `Progress` (`lib/progress.ts`): a running job whose size is not known is
 * indeterminate, never "0 %".
 */
import { progressFrom, type Progress } from '../../lib/progress.js'

export interface JobError {
  /** The error by name (`EACCES`, `HubUnreachable`): what the operator can search for. */
  readonly name: string
  readonly message?: string
}

export type JobState =
  | { readonly kind: 'queued' }
  | { readonly kind: 'running'; readonly progress: Progress }
  | { readonly kind: 'succeeded' }
  | { readonly kind: 'failed'; readonly error: JobError }

export type JobEvent =
  | { readonly type: 'start' }
  | { readonly type: 'progress'; readonly fraction: number | null }
  | { readonly type: 'succeed' }
  | { readonly type: 'fail'; readonly error: JobError }
  | { readonly type: 'retry' }

export const QUEUED: JobState = { kind: 'queued' }

export function advanceJob(state: JobState, event: JobEvent): JobState {
  switch (event.type) {
    case 'start':
      return state.kind === 'queued' ? { kind: 'running', progress: progressFrom(null) } : state
    case 'progress': {
      // A late report on a finished job changes nothing; a report before `start` starts it.
      if (state.kind === 'succeeded' || state.kind === 'failed') return state
      const next = progressFrom(event.fraction)
      const before = state.kind === 'running' ? state.progress : progressFrom(null)
      // The bar never goes backwards; an unknown report keeps what was known.
      if (next.kind === 'unknown') return { kind: 'running', progress: before }
      if (before.kind === 'known' && before.fraction > next.fraction) return { kind: 'running', progress: before }
      return { kind: 'running', progress: next }
    }
    case 'succeed':
      return state.kind === 'failed' ? state : { kind: 'succeeded' }
    case 'fail':
      return state.kind === 'succeeded' ? state : { kind: 'failed', error: event.error }
    case 'retry':
      return state.kind === 'failed' ? QUEUED : state
  }
}

/** 0–100, or `null` while the size is not known (nothing to print). */
export function jobPercent(state: JobState): number | null {
  if (state.kind === 'succeeded') return 100
  if (state.kind === 'running' && state.progress.kind === 'known') return Math.round(state.progress.fraction * 100)
  return null
}

export function isJobFinished(state: JobState): boolean {
  return state.kind === 'succeeded' || state.kind === 'failed'
}
