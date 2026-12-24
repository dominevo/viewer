import { describe, it, expect, vi } from 'vitest'
import { APP_AUTH_CALLBACK_URLS, VIEWER_BRIDGE_GLOBAL, type DesktopViewerBridge } from '@dominevo/types'
import {
  DESKTOP_AUTH_CALLBACK,
  buildDesktopSigninUrl,
  findDesktopBridge,
  pinMismatchOrigin,
  runDesktopSignin,
  startDesktopSignin,
  createDesktopSigninRunner,
  desktopFailureKey,
  type DesktopSigninDeps,
} from '../desktop-signin.js'
import type { PkcePrimitives } from '../../device-cert/pkce.js'

const pkce: PkcePrimitives = {
  randomBytes: (n) => new Uint8Array(n).fill(7),
  sha256: async (bytes) => new Uint8Array(32).fill(bytes.length % 255),
}
const log = { info: vi.fn(), warn: vi.fn() }

const API3_METHODS = {
  appVersion: vi.fn(),
  updateStatus: vi.fn(),
  onUpdateStatus: vi.fn(),
  installUpdate: vi.fn(),
  forgetHubCertificate: vi.fn(),
  // Bridge API 4; a test that needs a shell without it deletes it.
  cancelAuthSession: vi.fn(async () => undefined),
}

function bridge(open: DesktopViewerBridge['openAuthSession'], prepare?: DesktopViewerBridge['prepareHub']): DesktopViewerBridge {
  return {
    bridgeApi: 1,
    shellVersion: 'x',
    browseHubs: async () => ({ status: 'none' }),
    prepareHub: prepare ?? (async () => ({ status: 'ready', origin: 'https://hub.example' })),
    openAuthSession: open,
    migratedHubUrls: async () => [],
    ackMigratedHubUrls: async () => undefined,
    // The embedded-app view (bridge API 2) is not part of sign-in.
    openAppView: vi.fn<DesktopViewerBridge['openAppView']>(),
    setAppViewBounds: vi.fn<DesktopViewerBridge['setAppViewBounds']>(),
    closeAppView: vi.fn<DesktopViewerBridge['closeAppView']>(),
    onAppViewState: vi.fn<DesktopViewerBridge['onAppViewState']>(),
    // The self-update and certificate methods (bridge API 3) are not part of sign-in either.
    // Neither are the download and key-hold methods (bridge API 4).
    downloadHubFile: vi.fn<DesktopViewerBridge['downloadHubFile']>(),
    holdKeys: vi.fn<DesktopViewerBridge['holdKeys']>(),
    // Spread, not listed: CI resolves a published @dominevo/types that may predate them.
    ...API3_METHODS,
  }
}
const deps = (b: DesktopViewerBridge): DesktopSigninDeps => ({ bridge: b, pkce, log, lang: 'it' })

describe('desktop sign-in', () => {
  it('chooses the desktop path only when the bridge is present', () => {
    expect(findDesktopBridge({})).toBeNull()
    expect(findDesktopBridge({ [VIEWER_BRIDGE_GLOBAL]: { bridgeApi: 1 } })).toBeNull()
    const b = bridge(async () => ({ status: 'cancelled' }))
    expect(findDesktopBridge({ [VIEWER_BRIDGE_GLOBAL]: b })).toBe(b)
  })

  it('uses a redirect the hub allowlists, never the viewer scheme', () => {
    expect(APP_AUTH_CALLBACK_URLS).toContain(DESKTOP_AUTH_CALLBACK)
    expect(DESKTOP_AUTH_CALLBACK).not.toContain('dominevo-viewer')
  })

  it('builds the start URL with exact params', () => {
    const url = new URL(buildDesktopSigninUrl({ hubUrl: 'https://hub.example/', codeChallenge: 'CH', state: 'ST', lang: 'it' }))
    expect(url.origin + url.pathname).toBe('https://hub.example/auth/app/signin')
    expect(Object.fromEntries(url.searchParams)).toEqual({
      code_challenge: 'CH',
      code_challenge_method: 'S256',
      state: 'ST',
      purpose: 'new-session',
      redirect: 'dominevo://auth-callback',
      lang: 'it',
    })
  })

  it('returns the code and verifier when the state matches', async () => {
    const open = vi.fn(async (startUrl: string) => {
      const state = new URL(startUrl).searchParams.get('state') ?? ''
      return { status: 'completed' as const, callbackUrl: `dominevo://auth-callback?code=abc&state=${state}` }
    })
    const out = await runDesktopSignin(deps(bridge(open)), 'https://hub.example')
    expect(out).toMatchObject({ status: 'code', code: 'abc' })
    expect(open.mock.calls[0]?.[0]).toContain('redirect=dominevo%3A%2F%2Fauth-callback')
  })

  it('rejects a state mismatch', async () => {
    const out = await runDesktopSignin(
      deps(bridge(async () => ({ status: 'completed', callbackUrl: 'dominevo://auth-callback?code=abc&state=evil' }))),
      'https://hub.example',
    )
    expect(out).toEqual({ status: 'failed', reason: 'state-mismatch' })
  })

  it('reports cancelled and failed as plain outcomes', async () => {
    expect(await runDesktopSignin(deps(bridge(async () => ({ status: 'cancelled' }))), 'https://hub.example')).toEqual({ status: 'cancelled' })
    expect(await runDesktopSignin(deps(bridge(async () => ({ status: 'failed', reason: 'boom' }))), 'https://hub.example')).toEqual({
      status: 'failed',
      reason: 'boom',
    })
  })

  it('does not open a session when the hub is not ready', async () => {
    const open = vi.fn()
    const out = await runDesktopSignin(
      deps(bridge(open, async () => ({ status: 'declined', origin: 'https://hub.example' }))),
      'https://hub.example',
    )
    expect(out).toEqual({ status: 'hub-declined', origin: 'https://hub.example' })
    expect(open).not.toHaveBeenCalled()
  })

  it('a held pin that no longer matches is its own outcome, not a declined dialog', async () => {
    const open = vi.fn<DesktopViewerBridge['openAuthSession']>()
    const mismatch = async () => ({ status: 'pin-mismatch', origin: 'https://hub.example' })
    // @ts-expect-error the installed bridge types predate `pin-mismatch`; the shell answers it
    const out = await runDesktopSignin(deps(bridge(open, mismatch)), 'https://hub.example')
    expect(out).toEqual({ status: 'pin-mismatch', origin: 'https://hub.example' })
    expect(open).not.toHaveBeenCalled()
  })

  it('reads pin-mismatch from untrusted data only when well formed', () => {
    expect(pinMismatchOrigin({ status: 'pin-mismatch', origin: 'https://h' })).toBe('https://h')
    expect(pinMismatchOrigin({ status: 'pin-mismatch' })).toBeNull()
    expect(pinMismatchOrigin({ status: 'declined', origin: 'https://h' })).toBeNull()
    expect(pinMismatchOrigin(null)).toBeNull()
  })

  it('an unknown status stays a generic failure', async () => {
    const odd = async () => ({ status: 'brand-new', origin: 'https://hub.example' })
    // @ts-expect-error a status the bridge types do not know
    const out = await runDesktopSignin(deps(bridge(vi.fn(), odd)), 'https://hub.example')
    expect(out).toEqual({ status: 'failed', reason: 'hub-brand-new' })
  })
})

describe('cancellable desktop sign-in', () => {
  const pending = (): { open: DesktopViewerBridge['openAuthSession']; settle: (r: Awaited<ReturnType<DesktopViewerBridge['openAuthSession']>>) => void } => {
    let settle: (r: Awaited<ReturnType<DesktopViewerBridge['openAuthSession']>>) => void = () => undefined
    const p = new Promise<Awaited<ReturnType<DesktopViewerBridge['openAuthSession']>>>((resolve) => {
      settle = resolve
    })
    return { open: () => p, settle }
  }
  const flush = () => new Promise<void>((r) => setTimeout(r, 0))

  it('cancel stops waiting at once, asks the shell to close its window, and ignores the late answer', async () => {
    const w = pending()
    const b = bridge(w.open)
    const close = vi.fn(async () => undefined)
    Reflect.set(b, 'cancelAuthSession', close)
    const handle = startDesktopSignin(deps(b), 'https://hub.example')
    await flush()
    handle.cancel()
    await expect(handle.result).resolves.toEqual({ status: 'abandoned' })
    expect(close).toHaveBeenCalledTimes(1)
    w.settle({ status: 'failed', reason: 'timeout' })
    await flush()
    await expect(handle.result).resolves.toEqual({ status: 'abandoned' })
  })

  it('still stops waiting for a shell without cancelAuthSession', async () => {
    const w = pending()
    const b = bridge(w.open)
    Reflect.deleteProperty(b, 'cancelAuthSession')
    const handle = startDesktopSignin(deps(b), 'https://hub.example')
    await flush()
    handle.cancel()
    await expect(handle.result).resolves.toEqual({ status: 'abandoned' })
  })

  it('passes the leg outcome through when nobody cancels', async () => {
    const handle = startDesktopSignin(deps(bridge(async () => ({ status: 'cancelled' }))), 'https://hub.example')
    await expect(handle.result).resolves.toEqual({ status: 'cancelled' })
  })

  it('names the timeout apart from other failures', () => {
    expect(desktopFailureKey('timeout')).toBe('v2.login.desktopTimedOut')
    expect(desktopFailureKey('hub-unreachable')).toBe('v2.login.handoffFailed')
  })
})

describe('cancel edge cases', () => {
  const pend = () => {
    let settle: (r: Awaited<ReturnType<DesktopViewerBridge['openAuthSession']>>) => void = () => undefined
    const p = new Promise<Awaited<ReturnType<DesktopViewerBridge['openAuthSession']>>>((resolve) => {
      settle = resolve
    })
    return { open: (() => p) as DesktopViewerBridge['openAuthSession'], settle }
  }
  const flush = () => new Promise<void>((r) => setTimeout(r, 0))

  it('a second cancel is a no-op: the shell is asked once', async () => {
    const w = pend()
    const b = bridge(w.open)
    const close = vi.fn(async () => undefined)
    Reflect.set(b, 'cancelAuthSession', close)
    const handle = startDesktopSignin(deps(b), 'https://hub.example')
    await flush()
    handle.cancel()
    handle.cancel()
    expect(close).toHaveBeenCalledTimes(1)
  })

  it('a rejecting cancelAuthSession logs a warning and still resolves abandoned', async () => {
    const w = pend()
    const b = bridge(w.open)
    Reflect.set(b, 'cancelAuthSession', async () => {
      throw new Error('window gone')
    })
    const warn = vi.fn()
    const handle = startDesktopSignin({ ...deps(b), log: { info: vi.fn(), warn } }, 'https://hub.example')
    await flush()
    handle.cancel()
    await expect(handle.result).resolves.toEqual({ status: 'abandoned' })
    await flush()
    expect(warn).toHaveBeenCalledWith('login', 'Desktop sign-in window could not be closed', { message: 'window gone' })
  })

  it('a throwing cancelAuthSession logs a warning and still resolves abandoned', async () => {
    const w = pend()
    const b = bridge(w.open)
    Reflect.set(b, 'cancelAuthSession', () => {
      throw new Error('sync boom')
    })
    const warn = vi.fn()
    const handle = startDesktopSignin({ ...deps(b), log: { info: vi.fn(), warn } }, 'https://hub.example')
    await flush()
    handle.cancel()
    await expect(handle.result).resolves.toEqual({ status: 'abandoned' })
    expect(warn).toHaveBeenCalledTimes(1)
  })

  it('a cancelAuthSession that is not a function is never called', async () => {
    const w = pend()
    const b = bridge(w.open)
    Reflect.set(b, 'cancelAuthSession', 'nope')
    const warn = vi.fn()
    const handle = startDesktopSignin({ ...deps(b), log: { info: vi.fn(), warn } }, 'https://hub.example')
    await flush()
    handle.cancel()
    await expect(handle.result).resolves.toEqual({ status: 'abandoned' })
    // not called: calling a non-function would throw and be logged as a failed close
    expect(warn).not.toHaveBeenCalled()
  })
})

describe('desktop sign-in runner', () => {
  const pend = () => {
    let settle: (r: Awaited<ReturnType<DesktopViewerBridge['openAuthSession']>>) => void = () => undefined
    const p = new Promise<Awaited<ReturnType<DesktopViewerBridge['openAuthSession']>>>((resolve) => {
      settle = resolve
    })
    return { open: (() => p) as DesktopViewerBridge['openAuthSession'], settle }
  }
  const flush = () => new Promise<void>((r) => setTimeout(r, 0))

  it('a late answer after cancel reaches nobody', async () => {
    const w = pend()
    const pending = vi.fn()
    const onOutcome = vi.fn(async () => undefined)
    const runner = createDesktopSigninRunner(pending)
    const run = runner.run(deps(bridge(w.open)), 'https://hub.example', onOutcome, vi.fn())
    await flush()
    runner.cancel()
    w.settle({ status: 'failed', reason: 'timeout' })
    await run
    await flush()
    expect(onOutcome).not.toHaveBeenCalled()
    expect(pending.mock.calls).toEqual([[true], [false]])
  })

  it('cancel then an immediate retry: the old attempt settling does not reset the new one', async () => {
    const first = pend()
    const second = pend()
    const opens = [first.open, second.open]
    const b = bridge((url) => (opens.shift() ?? second.open)(url))
    const pending = vi.fn()
    const onOutcome = vi.fn(async () => undefined)
    const runner = createDesktopSigninRunner(pending)
    const run1 = runner.run(deps(b), 'https://hub.example', onOutcome, vi.fn())
    await flush()
    runner.cancel()
    const run2 = runner.run(deps(b), 'https://hub.example', onOutcome, vi.fn())
    await run1
    await flush()
    // the abandoned run1 has settled; the screen must still be pending for run2
    expect(pending.mock.calls.at(-1)).toEqual([true])
    second.settle({ status: 'failed', reason: 'timeout' })
    await run2
    expect(onOutcome).toHaveBeenCalledTimes(1)
    expect(pending.mock.calls.at(-1)).toEqual([false])
  })

  it('isCurrent turns false when cancelled while the outcome is handled', async () => {
    const w = pend()
    const runner = createDesktopSigninRunner(vi.fn())
    let seen: boolean[] = []
    const run = runner.run(deps(bridge(w.open)), 'https://hub.example', async (_leg, isCurrent) => {
      seen = [isCurrent()]
      runner.cancel()
      seen.push(isCurrent())
    }, vi.fn())
    await flush()
    w.settle({ status: 'failed', reason: 'x' })
    await run
    expect(seen).toEqual([true, false])
  })

  it('a rejecting openAuthSession reaches onError, not an unhandled rejection', async () => {
    const onError = vi.fn()
    const onOutcome = vi.fn(async () => undefined)
    const runner = createDesktopSigninRunner(vi.fn())
    await runner.run(deps(bridge(async () => { throw new Error('shell down') })), 'https://hub.example', onOutcome, onError)
    expect(onOutcome).not.toHaveBeenCalled()
    expect(onError).toHaveBeenCalledTimes(1)
    expect(onError.mock.calls[0]?.[0]).toBeInstanceOf(Error)
  })

  it('a rejecting prepareHub reaches onError', async () => {
    const onError = vi.fn()
    const runner = createDesktopSigninRunner(vi.fn())
    const b = bridge(async () => ({ status: 'cancelled' }), async () => { throw new Error('prepare failed') })
    await runner.run(deps(b), 'https://hub.example', vi.fn(async () => undefined), onError)
    expect(onError).toHaveBeenCalledTimes(1)
  })

  it('an abandoned run that later rejects stays silent', async () => {
    let fail: (e: Error) => void = () => undefined
    const open = (() => new Promise((_, reject) => { fail = reject })) as DesktopViewerBridge['openAuthSession']
    const onError = vi.fn()
    const runner = createDesktopSigninRunner(vi.fn())
    const run = runner.run(deps(bridge(open)), 'https://hub.example', vi.fn(async () => undefined), onError)
    await new Promise<void>((r) => setTimeout(r, 0))
    runner.cancel()
    fail(new Error('late'))
    await run
    await new Promise<void>((r) => setTimeout(r, 0))
    expect(onError).not.toHaveBeenCalled()
  })
})
