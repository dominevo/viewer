/** Time a spec moves by hand, for the bounds of the AI model. */
import type { AiTimers } from '../kit-ai-timers.js'

interface Armed {
  readonly at: number
  readonly run: () => void
}

export interface FakeAiTimers {
  readonly timers: AiTimers
  /** Moves time forward and fires, in order, every timer that came due. */
  advance(ms: number): void
  /** Timers that are armed and were neither fired nor cleared: what a settled run must leave at zero. */
  pending(): number
  /** How many timers were ever armed. */
  armed(): number
}

export function fakeAiTimers(): FakeAiTimers {
  let now = 0
  let waiting: readonly Armed[] = []
  let armed = 0
  return {
    timers: {
      set(run, ms) {
        const entry: Armed = { at: now + ms, run }
        armed += 1
        waiting = [...waiting, entry]
        return () => {
          waiting = waiting.filter((other) => other !== entry)
        }
      },
    },
    advance(ms) {
      now += ms
      for (;;) {
        const due = waiting.filter((entry) => entry.at <= now).sort((a, b) => a.at - b.at)[0]
        if (due === undefined) return
        waiting = waiting.filter((other) => other !== due)
        due.run()
      }
    },
    pending: () => waiting.length,
    armed: () => armed,
  }
}
