import { describe, it, expect, vi } from 'vitest'
import { APP_AUTH_CALLBACK_URLS, VIEWER_BRIDGE_GLOBAL, type DesktopViewerBridge } from '@dominevo/types'
import {
  DESKTOP_AUTH_CALLBACK,
  buildDesktopSigninUrl,
  findDesktopBridge,
  runDesktopSignin,
  type DesktopSigninDeps,
} from '../desktop-signin.js'
import type { PkcePrimitives } from '../../device-cert/pkce.js'

const pkce: PkcePrimitives = {
  randomBytes: (n) => new Uint8Array(n).fill(7),
  sha256: async (bytes) => new Uint8Array(32).fill(bytes.length % 255),
}
const log = { info: vi.fn(), warn: vi.fn() }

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
})
