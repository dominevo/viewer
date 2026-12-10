/**
 * Console output and unhandled rejections reach the ONE logger (planning#1110):
 * recorded, chained to the original, and bounded.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ConsoleLike } from '../log-capture.js'

async function load(): Promise<{
  readonly capture: typeof import('../log-capture.js')
  readonly lines: (scope: string) => readonly import('../logger.js').LogEntry[]
}> {
  vi.resetModules()
  const logger = await import('../logger.js')
  const capture = await import('../log-capture.js')
  return { capture, lines: (scope) => logger.useLogStore.getState().entries.filter((e) => e.scope === scope) }
}

function fakeConsole(): ConsoleLike & { readonly warnings: unknown[][]; readonly errors: unknown[][] } {
  const warnings: unknown[][] = []
  const errors: unknown[][] = []
  return {
    warnings,
    errors,
    warn: (...args: unknown[]) => void warnings.push(args),
    error: (...args: unknown[]) => void errors.push(args),
  }
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-12-10T10:00:00Z'))
  Reflect.deleteProperty(globalThis, 'HermesInternal')
})
afterEach(() => {
  vi.useRealTimers()
  Reflect.deleteProperty(globalThis, 'HermesInternal')
})

describe('installConsoleCapture', () => {
  it('records warn and error at their level and still calls the original with the same arguments', async () => {
    const { capture, lines } = await load()
    const target = fakeConsole()
    capture.installConsoleCapture(target)
    const failure = new RangeError('out of range')
    target.warn('slow frame', { ms: 41 })
    target.error('request failed:', failure)

    expect(target.warnings).toEqual([['slow frame', { ms: 41 }]])
    expect(target.errors).toEqual([['request failed:', failure]])
    const recorded = lines('console')
    expect(recorded.map((e) => e.level)).toEqual(['warn', 'error'])
    expect(recorded[0]?.msg).toBe('slow frame {"ms":41}')
    expect(recorded[1]?.msg.startsWith('request failed: RangeError: out of range')).toBe(true)
  })

  it('is installed once per console, and the uninstaller restores the originals', async () => {
    const { capture, lines } = await load()
    const target = fakeConsole()
    const originalWarn = target.warn
    const uninstall = capture.installConsoleCapture(target)
    expect(capture.installConsoleCapture(target)).toBeNull()
    target.warn('once')
    expect(lines('console')).toHaveLength(1)
    uninstall?.()
    expect(target.warn).toBe(originalWarn)
  })

  it('records at most the window budget, counts the rest, and says so when the minute turns', async () => {
    const { capture, lines } = await load()
    const target = fakeConsole()
    capture.installConsoleCapture(target)
    const budget = capture.CONSOLE_LINES_PER_WINDOW
    for (let i = 0; i < budget + 25; i += 1) target.warn(`flood ${i}`)
    expect(lines('console')).toHaveLength(budget)
    // Chained regardless: the rate limit is on the record, never on the console.
    expect(target.warnings).toHaveLength(budget + 25)

    vi.advanceTimersByTime(60_000)
    target.warn('after')
    const recorded = lines('console')
    expect(recorded).toHaveLength(budget + 2)
    expect(recorded[budget]?.data).toEqual({ suppressed: 25 })
    expect(recorded[budget + 1]?.msg).toBe('after')
  })

  it('never throws into the caller, whatever was logged', async () => {
    const { capture, lines } = await load()
    const target = fakeConsole()
    capture.installConsoleCapture(target)
    const circular: Record<string, unknown> = {}
    circular['self'] = circular
    expect(() => target.error(circular, undefined, Symbol('s'))).not.toThrow()
    expect(lines('console')).toHaveLength(1)
  })

  it('cuts a message at what the hub keeps', async () => {
    const { capture } = await load()
    expect(capture.formatConsoleArguments(['x'.repeat(9000)])).toHaveLength(4000)
  })
})

describe('installRejectionCapture', () => {
  it('records an unhandled rejection as an error line with its stack', async () => {
    const { capture, lines } = await load()
    const enable = vi.fn()
    Reflect.set(globalThis, 'HermesInternal', { enablePromiseRejectionTracker: enable })
    expect(capture.installRejectionCapture(false)).toBe(true)
    const options: unknown = enable.mock.calls[0]?.[0]
    const onUnhandled: unknown = typeof options === 'object' && options !== null ? Reflect.get(options, 'onUnhandled') : null
    expect(typeof onUnhandled).toBe('function')
    if (typeof onUnhandled === 'function') onUnhandled(1, new TypeError('x is not a function'))

    const recorded = lines('unhandled-rejection')
    expect(recorded).toHaveLength(1)
    expect(recorded[0]?.level).toBe('error')
    expect(recorded[0]?.msg).toBe('TypeError: x is not a function')
    // Installed once: a second tracker would replace the first.
    expect(capture.installRejectionCapture(false)).toBe(false)
    expect(enable).toHaveBeenCalledTimes(1)
  })

  it('stands aside in a development build, where the runtime already tracks them', async () => {
    const { capture } = await load()
    const enable = vi.fn()
    Reflect.set(globalThis, 'HermesInternal', { enablePromiseRejectionTracker: enable })
    expect(capture.installRejectionCapture(true)).toBe(false)
    expect(enable).not.toHaveBeenCalled()
  })

  it('is a no-op where the engine has no tracker, instead of throwing', async () => {
    const { capture } = await load()
    expect(capture.installRejectionCapture(false)).toBe(false)
  })
})
