/** Test doubles shared by the speech specs. */
import type { SpeechLogData } from '../kit-speech-log.js'

/** One line the speech log wrote. */
export interface LoggedLine {
  readonly message: string
  readonly data: SpeechLogData
}


/** A clock the spec drives by hand. */
export function fakeClock() {
  let now = 0
  let timers: { at: number; run: () => void; live: boolean }[] = []
  return {
    now: () => now,
    after(run: () => void, ms: number) {
      const timer = { at: now + ms, run, live: true }
      timers = [...timers, timer]
      return () => {
        timer.live = false
      }
    },
    advance(ms: number) {
      const end = now + ms
      for (;;) {
        const due = timers.filter((t) => t.live && t.at <= end).sort((a, b) => a.at - b.at)[0]
        if (due === undefined) break
        due.live = false
        now = due.at
        due.run()
      }
      now = end
    },
  }
}

export async function flush(): Promise<void> {
  for (let i = 0; i < 30; i++) await Promise.resolve()
}
