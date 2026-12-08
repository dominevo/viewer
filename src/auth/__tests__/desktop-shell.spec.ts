import { describe, it, expect, vi } from 'vitest'
import {
  appViewApi,
  canInstall,
  forgetNoticeKey,
  hasUpdateLine,
  installNoticeKey,
  parseAppVersion,
  parseAppViewState,
  parseBoundsAnswer,
  parseOpenAppViewResult,
  parseForgetResult,
  parseInstallResult,
  parseUpdateStatus,
  shellExtras,
  watchUpdateStatus,
} from '../desktop-shell.js'

describe('desktop shell feature detection', () => {
  it('an older shell exposes nothing', () => {
    expect(shellExtras({ prepareHub: () => 1 })).toEqual({})
  })
  it('keeps only the methods that are functions, bound to the bridge', async () => {
    const bridge = { v: '1.2.3', appVersion() { return Promise.resolve(this.v) }, installUpdate: 'nope' }
    const extras = shellExtras(bridge)
    expect(extras.installUpdate).toBeUndefined()
    expect(await extras.appVersion?.()).toBe('1.2.3')
  })
})

describe('desktop shell wire parsing', () => {
  it('hides an empty or foreign version', () => {
    expect(parseAppVersion('')).toBeNull()
    expect(parseAppVersion('  ')).toBeNull()
    expect(parseAppVersion(7)).toBeNull()
    expect(parseAppVersion(' 1.4.0 ')).toBe('1.4.0')
  })
  it('narrows every status state and drops the unknown', () => {
    expect(parseUpdateStatus({ state: 'ready', version: '2.0.0' })).toEqual({ state: 'ready', version: '2.0.0' })
    expect(parseUpdateStatus({ state: 'downloading', percent: 40 })).toEqual({ state: 'downloading', percent: 40 })
    expect(parseUpdateStatus({ state: 'error', reason: 'refused' })).toEqual({ state: 'error', reason: 'refused' })
    expect(parseUpdateStatus({ state: 'ready' })).toBeNull()
    expect(parseUpdateStatus({ state: 'weird' })).toBeNull()
    expect(parseUpdateStatus(null)).toBeNull()
  })
  it('the button needs a ready update only', () => {
    expect(canInstall({ state: 'ready', version: '2' })).toBe(true)
    expect(canInstall({ state: 'downloading', percent: 99 })).toBe(false)
    expect(canInstall({ state: 'error', reason: 'refused' })).toBe(false)
    expect(canInstall(null)).toBe(false)
  })
  it('names a notice for every install outcome except installing', () => {
    expect(installNoticeKey(parseInstallResult({ status: 'installing' }))).toBeNull()
    expect(installNoticeKey(parseInstallResult({ status: 'no-update' }))).toBe('v2.login.desktopUpdate.noUpdate')
    expect(installNoticeKey(parseInstallResult({ status: 'refused-not-staged' }))).toBe('v2.login.desktopUpdate.notStaged')
    expect(installNoticeKey(parseInstallResult({ status: 'failed', message: 'refused' }))).toBe('v2.login.desktopUpdate.failed')
    expect(installNoticeKey(parseInstallResult('garbage'))).toBe('v2.login.desktopUpdate.failed')
  })
  it('narrows the forget result', () => {
    expect(parseForgetResult({ status: 'forgotten' })).toEqual({ status: 'forgotten' })
    expect(parseForgetResult({ status: 'not-pinned' })).toEqual({ status: 'not-pinned' })
    expect(parseForgetResult({ status: 'failed', reason: 'x' })).toEqual({ status: 'failed', reason: 'x' })
    expect(parseForgetResult(undefined)).toEqual({ status: 'failed', reason: 'unreadable' })
  })
})

describe('update line visibility', () => {
  it('shows nothing without a version or a ready update', () => {
    expect(hasUpdateLine(null, {}, null)).toBe(false)
    expect(hasUpdateLine('1.0.0', {}, null)).toBe(true)
    const ready = { state: 'ready' as const, version: '2' }
    expect(hasUpdateLine(null, { installUpdate: async () => ({}) }, ready)).toBe(true)
    expect(hasUpdateLine(null, {}, ready)).toBe(false)
  })
})

describe('update status watch', () => {
  it('reads once, follows pushes and unsubscribes on stop', async () => {
    const unsubscribe = vi.fn()
    let push: (s: unknown) => void = () => undefined
    const seen: string[] = []
    const watch = watchUpdateStatus(
      {
        updateStatus: async () => ({ state: 'checking' }),
        onUpdateStatus: (l) => {
          push = l
          return unsubscribe
        },
      },
      (s) => seen.push(s.state),
    )
    await Promise.resolve()
    push({ state: 'ready', version: '2' })
    push({ state: 'nonsense' })
    expect(seen).toEqual(['checking', 'ready'])
    watch.stop()
    push({ state: 'idle' })
    expect(unsubscribe).toHaveBeenCalledOnce()
    expect(seen).toEqual(['checking', 'ready'])
  })
  it('tolerates a shell with neither method', () => {
    expect(() => watchUpdateStatus({}, () => undefined).stop()).not.toThrow()
  })
})

describe('certificate reset outcomes', () => {
  it('retries sign-in only after a successful forget', () => {
    expect(forgetNoticeKey({ status: 'forgotten' })).toBeNull()
    expect(forgetNoticeKey({ status: 'not-pinned' })).toBe('v2.login.desktopCert.notPinned')
    expect(forgetNoticeKey({ status: 'failed', reason: 'x' })).toBe('v2.login.desktopCert.failed')
  })
})

describe('app view bridge (API 3)', () => {
  const full = { openAppView: () => 1, setAppViewBounds: () => 1, closeAppView: () => 1, onAppViewState: () => 1 }
  it('needs all four methods', () => {
    expect(appViewApi(full)).not.toBeNull()
    expect(appViewApi({ ...full, closeAppView: undefined })).toBeNull()
    expect(appViewApi({})).toBeNull()
  })
  it('narrows the open result and an unknown refusal', () => {
    expect(parseOpenAppViewResult({ status: 'open', viewId: 'a' })).toEqual({ status: 'open', viewId: 'a' })
    expect(parseOpenAppViewResult({ status: 'refused', reason: 'view-limit' })).toEqual({ status: 'refused', reason: 'view-limit' })
    expect(parseOpenAppViewResult({ status: 'refused', reason: 'new-thing' })).toEqual({ status: 'refused', reason: 'unknown' })
    expect(parseOpenAppViewResult({ status: 'open', viewId: '' })).toEqual({ status: 'refused', reason: 'unknown' })
    expect(parseOpenAppViewResult(null)).toEqual({ status: 'refused', reason: 'unknown' })
  })
  it('reads the bounds answer and view state', () => {
    expect(parseBoundsAnswer(null)).toBeNull()
    expect(parseBoundsAnswer('invalid-bounds')).toBe('invalid-bounds')
    expect(parseAppViewState({ kind: 'failed', reason: 'x' })).toEqual({ kind: 'failed', reason: 'x' })
    expect(parseAppViewState({ kind: 'nope' })).toBeNull()
  })
})
