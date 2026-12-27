/**
 * Web boot gate for hub-served deployments (viewer auth forwarding,
 * Phase 1). Rendered by the root auth gate INSTEAD of the login screen
 * when `canReuseHubSession` says the unconfigured viewer is being
 * served by a hub: it exchanges the browser's httpOnly admin session
 * cookie for a bearer via `auth.exchangeSession` and auto-provisions
 * the server entry (serverUrl = the serving origin).
 *
 *   • exchange OK        → save server + token → the gate re-renders
 *                          into the app;
 *   • 401 (not logged in)→ ONE full-page bounce to the admin-ui login
 *                          (`/login?redirect=<this page>`); a session-
 *                          scoped flag prevents a redirect loop if the
 *                          user comes back still unauthenticated —
 *                          never from an INSTALLED web app, whose own
 *                          cookie jar the admin login cannot fill;
 *   • anything else      → fall back to the manual login screen;
 *   • framed by the admin UI (`?frame=admin`) → NEVER a bounce, never the manual login: a
 *                          "session expired — reload the page" state (planning#1055).
 */
import React, { useEffect, useState } from 'react'
import { ActivityIndicator, Platform, Pressable, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { useServer } from '../app/ServerProvider.js'
import { useTheme } from '../theme/theme-provider.js'
import { log } from '../lib/logger.js'
import { isAdminFrame } from '../shell/admin-frame.js'
import { RADIUS, SPACING, TYPOGRAPHY } from '../theme/tokens.js'
import { hubCookieUsable } from './browser-sign-out.js'
import type { HubAuthOutcome } from './hub-auth-wire.js'
import {
  buildHubLoginUrl,
  exchangeHubSession,
  hubExchangeFailureAction,
  shouldAttemptHubSessionExchange,
} from './hub-session-exchange.js'

/** Session-scoped "we already bounced to login once" guard. */
const BOUNCE_FLAG_KEY = 'v2.hubLoginBounced'

function hasBounced(): boolean {
  try {
    return window.sessionStorage.getItem(BOUNCE_FLAG_KEY) === '1'
  } catch {
    return true // storage blocked → never auto-redirect
  }
}

function setBounced(on: boolean): void {
  try {
    if (on) window.sessionStorage.setItem(BOUNCE_FLAG_KEY, '1')
    else window.sessionStorage.removeItem(BOUNCE_FLAG_KEY)
  } catch {
    /* best-effort */
  }
}

/**
 * Whether the page runs as an INSTALLED web app. Both signals, because each
 * alone misses a platform: `display-mode: standalone` is the standard (Android
 * Chrome, iOS 16.4+), `navigator.standalone` is iOS on every version. Never
 * throws — a stubbed `matchMedia` reads as "not standalone".
 */
export function readStandalone(): boolean {
  if (typeof window === 'undefined') return false
  try {
    if (
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(display-mode: standalone)').matches
    ) {
      return true
    }
  } catch {
    /* a stub matchMedia — fall through to the iOS flag */
  }
  const nav = window.navigator
  return 'standalone' in nav && nav.standalone === true
}

/**
 * Whether the root gate should try the hub session exchange instead of
 * showing the login screen: web platform, no server configured yet, and
 * the page lives under the hub's viewer mount (built base path, or the
 * well-known `/viewer/` prefix).
 */
export function canReuseHubSession(hasServerConfigured: boolean): boolean {
  return shouldAttemptHubSessionExchange({
    platform: Platform.OS,
    pathname:
      typeof window !== 'undefined' && typeof window.location !== 'undefined'
        ? window.location.pathname
        : null,
    webBasePath: process.env.EXPO_PUBLIC_WEB_BASE_PATH ?? null,
    hasServerConfigured,
    standalone: readStandalone(),
  })
}

/** Reload the admin page that frames this viewer; the page itself when the top window is not reachable. */
export function reloadTopWindow(): void {
  try {
    const top = window.top
    if (top !== null) {
      top.location.reload()
      return
    }
  } catch {
    /* a cross-origin top window refuses — reload this page */
  }
  window.location.reload()
}

/** The admin frame's session ended: the admin owns the session, so the only way out is to reload it. */
export function SessionExpired(): React.JSX.Element {
  const { t } = useTranslation()
  const { colors } = useTheme()
  return (
    <View
      testID="admin-frame-session-expired"
      style={{
        flex: 1,
        backgroundColor: colors.background,
        alignItems: 'center',
        justifyContent: 'center',
        gap: SPACING.lg,
        padding: SPACING.xl,
      }}
    >
      <Text style={{ color: colors.foreground, fontSize: TYPOGRAPHY.size.lg, textAlign: 'center' }}>
        {t('v2.adminFrame.expiredBody')}
      </Text>
      <Pressable
        testID="admin-frame-reload"
        accessibilityRole="button"
        onPress={reloadTopWindow}
        style={{
          backgroundColor: colors.primary,
          borderRadius: RADIUS.md,
          paddingHorizontal: SPACING.xl,
          paddingVertical: SPACING.md,
        }}
      >
        <Text style={{ color: colors.primaryForeground, fontWeight: TYPOGRAPHY.weight.medium }}>{t('v2.adminFrame.reload')}</Text>
      </Pressable>
    </View>
  )
}

export type UnauthenticatedGate = 'bootstrap' | 'expired' | 'login'

/**
 * What the root gate shows when no server or token is stored — at boot, or after the session
 * renewer signed the session out (the `(app)` layout redirects here). Framed by the admin UI it is
 * never the login or the hub picker: the exchange when the origin can serve it, else "session
 * expired" (planning#1055).
 */
export function unauthenticatedGate(env: {
  readonly adminFrame: boolean
  readonly canReuse: boolean
}): UnauthenticatedGate {
  if (env.canReuse) return 'bootstrap'
  return env.adminFrame ? 'expired' : 'login'
}

export interface HubSessionBootstrapProps {
  /** Rendered when the exchange definitively fails (manual login). */
  readonly fallback: React.ReactElement
}

export function HubSessionBootstrap({ fallback }: HubSessionBootstrapProps) {
  const { save } = useServer()
  const { colors } = useTheme()
  const [failed, setFailed] = useState(false)
  const [expired, setExpired] = useState(false)

  useEffect(() => {
    let cancelled = false
    void (async () => {
      const origin = window.location.origin
      // The cookie of a session that was signed out never signs in again (`browser-sign-out.ts`).
      const outcome: HubAuthOutcome = (await hubCookieUsable(origin))
        ? await exchangeHubSession(origin)
        : { status: 'error', message: 'The cookie of a signed-out session is not cleared yet' } // i18n-ok: never shown
      if (cancelled) return
      if (outcome.status === 'ok') {
        setBounced(false)
        log.info('hub-session', 'Provisioned from hub session', { username: outcome.username })
        await save(
          { id: origin, label: origin, serverUrl: origin },
          { token: outcome.token, refreshToken: outcome.refreshToken },
          { keepRefresh: true },
        )
        return
      }
      const standalone = readStandalone()
      const action = hubExchangeFailureAction({
        status: outcome.status,
        standalone,
        bounced: hasBounced(),
        adminFrame: isAdminFrame(),
      })
      if (action === 'expired') {
        log.warn('hub-session', 'Hub session exchange failed in the admin frame — session expired', {
          status: outcome.status,
        })
        setExpired(true)
        return
      }
      if (action === 'bounce') {
        // Not logged into the hub — bounce through the admin-ui login,
        // which returns here via its `redirect` param. One attempt per
        // browser session so a still-unauthenticated return doesn't loop.
        // Never from an installed web app: its cookie jar is its own and
        // `/login` is outside the PWA scope — see `shouldBounceToHubLogin`.
        setBounced(true)
        log.info('hub-session', 'No hub session — redirecting to hub login')
        window.location.assign(buildHubLoginUrl(origin, window.location.pathname))
        return
      }
      log.warn('hub-session', 'Hub session exchange failed — manual login', {
        status: outcome.status,
        standalone,
      })
      setFailed(true)
    })()
    return () => {
      cancelled = true
    }
  }, [save])

  if (expired) return <SessionExpired />
  if (failed) return fallback

  return (
    <View
      style={{
        flex: 1,
        backgroundColor: colors.background,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <ActivityIndicator color={colors.primary} />
    </View>
  )
}
