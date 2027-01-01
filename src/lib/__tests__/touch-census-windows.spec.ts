/**
 * @vitest-environment jsdom
 *
 * planning#1777 — the windows are read after a return on a camera page and with the census line, and said only when a
 * window that is not the app's takes the touch, or no touch was counted.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const native = vi.hoisted(() => ({ windows: [] as object[], has: true, calls: 0 }))
vi.mock('expo-modules-core', () => ({
  requireOptionalNativeModule: () =>
    native.has ? { describeWindows: () => (native.calls++, Promise.resolve(native.windows)) } : {},
}))
vi.mock('../logger.js', () => ({ log: { info: vi.fn(), warn: vi.fn(), debug: vi.fn(), error: vi.fn() } }))

import { log } from '../logger.js'
import { appStateChanged, noteRawTouch, openCameraVisit, resetTouchCensus, CENSUS_AFTER_ACTIVE_MS, WINDOWS_AFTER_RETURN_MS } from '../touch-census.js'
import { foreignTakers, warnIfForeignWindow, FOREIGN_WINDOW_CHECK_MS, type ProbedWindow } from '../window-probe.js'

const window_ = (more: Partial<ProbedWindow> = {}): ProbedWindow => ({
  className: 'UIWindow', level: 0, isHidden: false, alpha: 1, isUserInteractionEnabled: true, coversScreen: true,
  isAppWindow: true, hitCentre: 'UIView', hitBottom: 'UIView', ...more,
})
const foreign = window_({ className: 'PiPWindow', level: 10, isAppWindow: false })
const said = (): unknown[] => vi.mocked(log.info).mock.calls.filter((call) => call[1] === 'windows')
const pass = async (ms: number): Promise<void> => void (await vi.advanceTimersByTimeAsync(ms))
/** With a touch counted first: the departure's own census line then asks nothing of the windows but what it sees. */
const returnToFront = (): void => {
  noteRawTouch()
  appStateChanged('background')
  appStateChanged('active')
}

beforeEach(() => {
  vi.useFakeTimers()
  resetTouchCensus()
  vi.mocked(log.info).mockClear()
  vi.mocked(log.warn).mockClear()
  native.windows = [window_()]
  native.has = true
  native.calls = 0
  appStateChanged('active')
})
afterEach(() => vi.useRealTimers())

it('names a window above the app that takes the touch, after a return on a camera page', async () => {
  openCameraVisit(7)
  returnToFront()
  await pass(0)
  native.windows = [foreign, window_()]
  vi.mocked(log.info).mockClear()
  await pass(WINDOWS_AFTER_RETURN_MS)
  expect(said()).toHaveLength(1)
  expect(said()[0]).toMatchObject(['live:pip', 'windows', { tags: { deviceId: 7 }, foreignTakers: ['PiPWindow'] }])
})

it('says nothing when the touch is the app’s', async () => {
  openCameraVisit(7)
  returnToFront()
  await pass(WINDOWS_AFTER_RETURN_MS)
  // The departure's census line, and the return.
  expect(native.calls).toBe(2)
  expect(said()).toHaveLength(0)
})

it('says the windows with a census line that counted no touch, and not with one that did', async () => {
  openCameraVisit(7)
  noteRawTouch()
  await pass(CENSUS_AFTER_ACTIVE_MS)
  expect(said()).toHaveLength(0)
  resetTouchCensus()
  appStateChanged('active')
  openCameraVisit(7)
  await pass(CENSUS_AFTER_ACTIVE_MS)
  expect(said()).toHaveLength(1)
})

it('does not ask off a camera page, and an older binary is as before', async () => {
  returnToFront()
  await pass(WINDOWS_AFTER_RETURN_MS)
  expect(native.calls).toBe(0)
  native.has = false
  openCameraVisit(7)
  returnToFront()
  await pass(CENSUS_AFTER_ACTIVE_MS)
  expect(said()).toHaveLength(0)
})

it('takes no window that lets the touch through', () => {
  expect(foreignTakers([window_({ ...foreign, hitCentre: null, hitBottom: null }), window_()])).toEqual([])
  expect(foreignTakers([window_({ ...foreign, isUserInteractionEnabled: false }), window_()])).toEqual([])
})

it('warns of a foreign window over the whole screen after a new web view, and of no smaller one', async () => {
  native.windows = [{ ...foreign, coversScreen: false }, window_()]
  warnIfForeignWindow(7)
  await pass(FOREIGN_WINDOW_CHECK_MS)
  expect(log.warn).not.toHaveBeenCalled()
  native.windows = [foreign, window_()]
  warnIfForeignWindow(7)
  await pass(FOREIGN_WINDOW_CHECK_MS)
  expect(log.warn).toHaveBeenCalledTimes(1)
})
