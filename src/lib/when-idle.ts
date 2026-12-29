/** Runs work nobody waits for: not before `afterMs`, then when the browser says it has nothing to do. */
export function whenIdle(run: () => void, afterMs: number): () => void {
  let idle: number | null = null
  const timer = setTimeout(() => {
    // Safari has no idle callback: the wait alone decides there.
    if (typeof requestIdleCallback === 'function') idle = requestIdleCallback(() => run())
    else run()
  }, afterMs)
  return () => {
    clearTimeout(timer)
    if (idle !== null) cancelIdleCallback(idle)
  }
}
