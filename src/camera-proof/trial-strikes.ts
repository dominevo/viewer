/**
 * trial-strikes — a trial that closes the app twice in a row is turned off (planning#909).
 *
 * The rule of the hub's apps (`plugins/held-index.ts`): what is being opened is written down first, and a start that
 * finds it unfinished counts one. Here the page counts as unfinished for as long as it is on screen, so a crash while
 * talking counts too. In the background it does not: closing the app from there is what people do.
 */
import { afterStart, EMPTY, parseIndex, type IndexEntry } from '../plugins/held-index.js'
import { log } from '../lib/logger.js'

const PAGE = 'camera-proof'

export type TrialVerdict = 'allowed' | 'stopped'

export interface TrialStrikesDeps {
  readonly read: () => Promise<string | null>
  readonly write: (text: string) => Promise<void>
  /** The second time in a row was just found. */
  readonly onStopped: () => void
}

export interface TrialStrikes {
  /** What the previous runs say, read once. */
  readonly ready: () => Promise<TrialVerdict>
  /** On screen. Resolves once it is on disk: the page may close the app right after. */
  readonly opened: () => Promise<void>
  /** Closed by the person: the row is broken. */
  readonly closed: () => Promise<void>
  /** The app left the screen with the page open. */
  readonly paused: () => Promise<void>
  /** The page threw while drawing: the app lives on, and it counts as one. */
  readonly crashed: () => Promise<void>
  /** The person turned the trial on again. */
  readonly forgiven: () => Promise<void>
}

export function createTrialStrikes({ read, write, onStopped }: TrialStrikesDeps): TrialStrikes {
  let entry: IndexEntry | null = null
  let queue: Promise<unknown> = Promise.resolve()

  const failed = (what: string) => (e: unknown): null => {
    log.warn('plugin', `the camera page trial could not ${what} its record`, { error: e instanceof Error ? e.message : String(e) })
    return null
  }
  const stopped = (e: IndexEntry): boolean => e.failed.includes(PAGE)

  /** One step at a time, each on what the one before left. */
  const step = (change: (before: IndexEntry) => IndexEntry): Promise<IndexEntry> => {
    const run = queue.then(async () => {
      const found = entry ?? afterStart(parseIndex(await read().catch(failed('read')))[PAGE] ?? EMPTY, Date.now())
      const first = entry === null
      const next = change(found)
      const wasStopped = !first && entry !== null && stopped(entry)
      entry = next
      if (first || next !== found) await write(JSON.stringify({ [PAGE]: next })).catch(failed('write'))
      if (stopped(next) && !wasStopped) onStopped()
      return next
    })
    queue = run
    return run
  }
  const done = async (change: (before: IndexEntry) => IndexEntry): Promise<void> => {
    await step(change)
  }

  return {
    ready: async () => (stopped(await step((e) => e)) ? 'stopped' : 'allowed'),
    opened: () => done((e) => ({ ...e, opening: PAGE })),
    closed: () => done((e) => ({ ...e, opening: null, strikes: {} })),
    paused: () => done((e) => ({ ...e, opening: null })),
    crashed: () => done((e) => afterStart({ ...e, opening: PAGE }, Date.now())),
    forgiven: () => done(() => EMPTY),
  }
}
