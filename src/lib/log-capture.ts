/**
 * log-capture — what the runtime says without calling `log`.
 *
 * Two sources reached neither the ring buffer nor the hub (planning#1110):
 *
 *  1. **`console.warn` / `console.error`.** React Native itself and every
 *     library report through them; on a release build that output goes nowhere
 *     an operator can read.
 *  2. **Unhandled promise rejections.** `ErrorUtils` (see `crash-reporter.ts`)
 *     never sees them, and React Native tracks them in development only — so an
 *     `async` handler that threw in production left no line at all.
 *
 * Both are fed to the ONE logger, so they follow its rules (buffer, file sink,
 * ship queue): there is no second path to the hub here.
 *
 * ## Chaining, not replacing
 *
 * The original console method is always called, with the original arguments.
 * This adds a record; it must not change what the console does.
 *
 * ## Bounded
 *
 * `warn` and `error` always ship, and a library can warn on every frame. At
 * most `CONSOLE_LINES_PER_WINDOW` console lines per minute are recorded; the
 * rest are counted and reported in one line when the minute turns.
 */
import { describeThrown } from './crash-record.js'
import { log } from './logger.js'

export const CONSOLE_SCOPE = 'console'
export const REJECTION_SCOPE = 'unhandled-rejection'
export const CONSOLE_LINES_PER_WINDOW = 60
const CONSOLE_WINDOW_MS = 60_000
/** The hub trims a message at 4000 characters; cut here so the buffer and the file agree with it. */
const CONSOLE_MESSAGE_MAX = 4000

type ConsoleMethod = (...args: unknown[]) => void

/** The two console methods captured, declared structurally so a spec can pass its own. */
export interface ConsoleLike {
  warn: ConsoleMethod
  error: ConsoleMethod
}

function describeArgument(value: unknown): string {
  if (typeof value === 'string') return value
  if (value instanceof Error) {
    const described = describeThrown(value)
    return described.stack ?? described.message
  }
  try {
    return JSON.stringify(value) ?? String(value)
  } catch {
    return String(value)
  }
}

/** Console arguments as one message, the way the console would have joined them. */
export function formatConsoleArguments(args: readonly unknown[]): string {
  return args.map(describeArgument).join(' ').slice(0, CONSOLE_MESSAGE_MAX)
}

/** Undo an install — for specs; the app never uninstalls. */
export type Uninstall = () => void

/**
 * Record `console.warn` / `console.error` through the logger. Returns the
 * uninstaller, or null when this console is already captured.
 */
export function installConsoleCapture(target: ConsoleLike = console): Uninstall | null {
  if (captured.has(target)) return null
  captured.add(target)
  const original: ConsoleLike = { warn: target.warn, error: target.error }
  let windowStart = Number.NEGATIVE_INFINITY
  let recorded = 0
  let suppressed = 0
  /** True while a line is being recorded: a console call made from inside the logger must not re-enter. */
  let recording = false

  const record = (level: 'warn' | 'error', args: readonly unknown[]): void => {
    if (recording) return
    recording = true
    try {
      const now = Date.now()
      if (now - windowStart >= CONSOLE_WINDOW_MS) {
        if (suppressed > 0) {
          log.warn(CONSOLE_SCOPE, 'console lines not recorded (rate limit)', { suppressed })
        }
        windowStart = now
        recorded = 0
        suppressed = 0
      }
      if (recorded >= CONSOLE_LINES_PER_WINDOW) {
        suppressed += 1
        return
      }
      recorded += 1
      log[level](CONSOLE_SCOPE, formatConsoleArguments(args))
    } catch {
      // Recording must never be the reason a console call throws.
    } finally {
      recording = false
    }
  }

  target.warn = (...args: unknown[]): void => {
    record('warn', args)
    original.warn.apply(target, args)
  }
  target.error = (...args: unknown[]): void => {
    record('error', args)
    original.error.apply(target, args)
  }
  return (): void => {
    target.warn = original.warn
    target.error = original.error
    captured.delete(target)
  }
}

const captured = new WeakSet<ConsoleLike>()

// ── Unhandled promise rejections ────────────────────────────────────────────

/** The engine's rejection tracker, declared structurally: it is a bare global with no module. */
export interface RejectionTrackerHost {
  enablePromiseRejectionTracker: (options: {
    readonly allRejections: boolean
    readonly onUnhandled: (id: number, rejection: unknown) => void
    readonly onHandled?: (id: number) => void
  }) => void
}

function isRejectionTrackerHost(value: unknown): value is RejectionTrackerHost {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof Reflect.get(value, 'enablePromiseRejectionTracker') === 'function'
  )
}

function recordRejection(rejection: unknown): void {
  const described = describeThrown(rejection)
  log.error(REJECTION_SCOPE, described.message, { stack: described.stack })
}

let rejectionCaptureInstalled = false

/**
 * Record unhandled promise rejections. `development` is the build flag: in a
 * development build React Native installs its own tracker (it warns on the
 * console, which `installConsoleCapture` already records) and replacing it
 * would cost the developer that warning, so this stands aside there.
 *
 * Returns whether a tracker was installed by this call.
 */
export function installRejectionCapture(development: boolean): boolean {
  if (rejectionCaptureInstalled || development) return false
  const host: unknown = Reflect.get(globalThis, 'HermesInternal')
  if (!isRejectionTrackerHost(host)) return false
  rejectionCaptureInstalled = true
  host.enablePromiseRejectionTracker({
    allRejections: true,
    onUnhandled: (_id: number, rejection: unknown): void => recordRejection(rejection),
  })
  return true
}
