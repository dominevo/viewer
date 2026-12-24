import type { TextInputInstance } from 'react-native'
import React, { useEffect, useMemo, useRef, useState } from 'react'
import {
  ActivityIndicator,
  Platform,
  Pressable,
  Text,
  TextInput,
  View,
} from 'react-native'
import { useTranslation } from 'react-i18next'
import { router } from 'expo-router'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { login, verifyPasskey, verifyTotp, type LoginOutcome, type SecondFactor } from '../auth/login.js'
import { passkeyCeremonyAvailable, runPasskeyAssertion } from '../auth/webauthn-assertion.js'
import { isValidServerUrl } from '../auth/handoff.js'
import { appFlowErrorKey, redeemBoundHandoffCode } from '../device-cert/app-login-handoff.js'
import { useSessionNotice } from '../auth/session-notice-store.js'
import { useDeviceNotice } from '../device-cert/device-notice-store.js'
import { renewInBackground } from '../device-cert/device-sign-in.js'
import { loginWithCertificate, setAutoLoginAfterSignIn } from '../device-cert/device-session.js'
import { deviceTarget, isSecureHub } from '../device-cert/transport.js'
import { fetchLoginMethods, primaryBrowserArms, type BrowserArm, type LoginMethodView } from '../device-cert/login-methods.js'
import { deviceCertDeps, deviceCertificatesSupported } from '../device-cert/deps.js'
import { createHandoffDeps } from '../device-cert/runtime.js'
import { runAppLoginHandoff } from '../device-cert/run-app-login-handoff.js'
import { isForeignOrigin, webHandoffErrorKey } from '../auth/web-handoff.js'
import { startWebSignin, type WebSigninRun } from '../auth/web-signin-flow.js'
import { handoffLang } from '../device-cert/app-login-handoff.js'
import { createDesktopSigninRunner, desktopFailureKey, findDesktopBridge } from '../auth/desktop-signin.js'
import { forgetNoticeKey, parseForgetResult, shellExtras } from '../auth/desktop-shell.js'
import { Button } from '../components/ui/Button.js'
import { DesktopUpdateLine } from '../components/DesktopUpdateLine.js'
import { useConfirm, useNotice } from '../components/ui/confirm.js'
import { expoPkcePrimitives } from '../device-cert/pkce-expo.js'
import i18n from '../app/i18n.js'
import { log } from '../lib/logger.js'
import { importMigratedHubs, migratedHubSuggestions, prefillUrl, verifyMigratedHubUrls } from '../auth/migrated-hubs.js'
import { HubSuggestions } from '../components/HubSuggestions.js'
import { TypedHubAddresses } from '../components/TypedHubAddresses.js'
import { addressChips, allChips, fetchHubAddresses, type HubAddressesAnswer } from '../connection/hub-addresses.js'
import { announcedHttpTwin, chooseHubUrl } from '../connection/hub-reach.js'
import type { CandidateProbeDeps } from '../connection/candidate-probe.js'
import { desktopHubBrowserFactory } from '../connection/desktop-hub-browser.js'
import { useHubDiscovery, type UseHubDiscoveryOptions } from '../connection/use-hub-discovery.js'
import {
  HubUnreachableError,
  currentPageProtocol,
  hubHostOf,
  isHubUnreachable,
  isMixedContentHub,
  isNotDominevoHub,
} from '../auth/web-reachability.js'
import { loginEnterAction, loginReturnKey, type LoginField } from './login-enter.js'
import { useServer } from '../app/ServerProvider.js'
import { useTheme } from '../theme/theme-provider.js'
import { KeyboardAwareScrollView } from '../components/ui/KeyboardInset.js'
import { SPACING, RADIUS } from '../theme/tokens.js'
import type { ColorTokens } from '../theme/tokens.js'
import { BrandLogo } from '../theme/brand-logo.js'
import { Eye, EyeOff, Scan, Server as ServerIcon } from '../lib/icons.js'
import { sameHubOrigin, serverDisplayName } from '../connection/hub-origin.js'
import { fetchCustomServerName, serverLabelOf } from '../connection/server-name.js'
import type { SavedServer } from '../connection/server-switch.js'
import type { SessionCredentials } from '../connection/server-store.js'

/** Two-phase login state:
 *   • 'credentials' — server URL + username + password form
 *   • 'totp'        — credentials accepted, awaiting 6-digit TOTP code
 */
type LoginPhase = 'credentials' | 'totp'

/** React Native's fetch: a request that got no response. */
function isNativeNetworkFailure(error: unknown): boolean {
  return error instanceof Error && /network request failed/i.test(error.message)
}

/** Props that give a login field its Enter / return-key behaviour. */
interface EnterProps {
  readonly returnKeyType: 'next' | 'go'
  readonly onSubmitEditing: () => void
  /** Web keeps focus on submit (an error leaves the operator in the field);
   *  native keeps the keyboard up while moving to the next field. */
  readonly blurOnSubmit: boolean
  readonly ref: (node: TextInputInstance | null) => void
}

function useEnterProps(onSubmit: () => void): (field: LoginField) => EnterProps {
  const refs = useRef<Partial<Record<LoginField, TextInputInstance | null>>>({})
  return (field) => ({
    ref: (node) => {
      refs.current[field] = node
    },
    returnKeyType: loginReturnKey(field),
    blurOnSubmit: Platform.OS !== 'web' && loginReturnKey(field) === 'go',
    onSubmitEditing: () => {
      const action = loginEnterAction(field, Platform.OS)
      if (action.kind === 'submit') onSubmit()
      else refs.current[action.field]?.focus()
    },
  })
}

/**
 * How long a login request may run before the screen says it is still trying.
 * The request itself is bounded at `LOGIN_REACH_TIMEOUT_MS` (15 s); without
 * this, those 15 s are a spinner and nothing else, which reads as a hang.
 */
export const LOGIN_SLOW_HINT_MS = 5_000

/** One credentials / TOTP request in flight — an object, so two attempts at
 *  the same host are still two attempts. */
interface PendingRequest {
  readonly host: string
}

/**
 * The host a login request is waiting on, once it has waited
 * {@link LOGIN_SLOW_HINT_MS}; null before that and as soon as it ends.
 */
function useSlowHintHost(pending: PendingRequest | null): string | null {
  const [slowFor, setSlowFor] = useState<PendingRequest | null>(null)
  useEffect(() => {
    if (pending === null) return undefined
    const timer = setTimeout(() => setSlowFor(pending), LOGIN_SLOW_HINT_MS)
    return () => clearTimeout(timer)
  }, [pending])
  // Identity, not host: a stale mark from the previous attempt never shows.
  return pending !== null && slowFor === pending ? pending.host : null
}

function getErrorMessage(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback
}

export interface LoginScreenProps {
  /** Prefill for the URL field — a link's hub, or "Add server". Takes the
   *  place of the last-used URL. */
  readonly initialServerUrl?: string
  /** A line above the card ("Add hub.example.com"). */
  readonly heading?: string
  readonly subheading?: string
  /** Signed-in "add a server" flow: a Cancel under the card. Absent on the
   *  auth gate, which has nowhere to go back to. */
  readonly onCancel?: () => void
  /** Runs once a sign-in has been SAVED (the new server is active). */
  readonly onSignedIn?: () => void
  /** The seam for the LAN search (specs pass a fake browser). */
  readonly discovery?: Pick<UseHubDiscoveryOptions, 'createBrowser' | 'timeoutMs'>
}

/** Admin-ui-style login: a centered card on the theme background with the
 *  Dominevo logo, a server URL field (the mobile-only addition over admin-ui),
 *  username + password, and a second TOTP phase when the server requires it. */
/** Real-world I/O for the pick-time address probe (the same prober the connection race uses). */
function hubProbeDeps(): CandidateProbeDeps {
  return { fetchImpl: (url, init) => fetch(url, init), now: () => Date.now() }
}

/** The hub's passkey belongs to ONE origin (its relying party): the in-page
 *  ceremony works only from a page served by that very origin. */
/** An answer about a hub speaks for the address it was asked at, and for every address it lists. */
function typedHubCovers(typed: { readonly forUrl: string; readonly answer: HubAddressesAnswer }, url: string): boolean {
  return sameHubOrigin(typed.forUrl, url) || allChips(addressChips(typed.answer.addresses, null)).some((c) => sameHubOrigin(c.url, url))
}

function pageIsHubOrigin(hubUrl: string): boolean {
  try {
    return typeof window !== 'undefined' && window.location.origin === new URL(hubUrl).origin
  } catch {
    return false
  }
}

export function LoginScreen({
  initialServerUrl,
  heading,
  subheading,
  onCancel,
  onSignedIn,
  discovery,
}: LoginScreenProps = {}) {
  const { t } = useTranslation()
  const {
    save,
    lastServerUrl,
    rememberServerUrl,
    servers,
    server: activeServer,
    switchServer,
    migratedHubUrls,
    rememberMigratedHubUrls,
  } = useServer()
  const { colors } = useTheme()
  // The keyboard shrinks the scroll area; without the insets the centred
  // content slides under the status bar (no header above this screen).
  const insets = useSafeAreaInsets()

  const [phase, setPhase] = useState<LoginPhase>('credentials')
  const [serverUrl, setServerUrl] = useState(initialServerUrl ?? 'https://')
  // Hubs the LAN announces are suggested only on a blank start: a link or a
  // re-sign-in already names its hub.
  // A tapped suggestion continues like a typed address: once the field holds
  // it, sign in when the credentials are already there, else move to the
  // username (what Enter in the URL field does on a phone).
  const [pickedUrl, setPickedUrl] = useState<string | null>(null)
  const [focusUsernameTick, setFocusUsernameTick] = useState(0)
  // The desktop shell browses the LAN for the page (no mDNS in a browser); anywhere else this is null.
  const desktopBrowser = useMemo(() => desktopHubBrowserFactory(findDesktopBridge(typeof window === 'undefined' ? undefined : window)), [])
  const hubSearch = useHubDiscovery({
    enabled: (initialServerUrl === undefined || initialServerUrl === 'https://') && phase === 'credentials',
    ...(desktopBrowser === null ? {} : { createBrowser: desktopBrowser }),
    ...discovery,
  })
  // Prefill the last-used server URL (persisted on every sign-in ATTEMPT,
  // so it survives sign-out and aborted handoffs). Seed-once-during-render
  // so provider hydration can't clobber in-progress typing. An explicit
  // `initialServerUrl` is the seed already.
  const [urlSeeded, setUrlSeeded] = useState(initialServerUrl !== undefined)
  if (!urlSeeded && lastServerUrl !== null) {
    setUrlSeeded(true)
    if (serverUrl === 'https://' || serverUrl.trim().length === 0) {
      setServerUrl(lastServerUrl)
    }
  }
  // Inside the desktop shell: addresses the old desktop viewer left behind are stored here, then
  // the shell is told to forget them. They prefill an empty field and join the suggestions.
  useEffect(() => {
    if (initialServerUrl !== undefined && initialServerUrl !== 'https://') return
    const bridge = findDesktopBridge(typeof window === 'undefined' ? undefined : window)
    if (bridge === null) return
    void importMigratedHubs(bridge, { persist: rememberMigratedHubUrls, log }).then((urls) => {
      setServerUrl((current) => prefillUrl(current, lastServerUrl, urls) ?? current)
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, when the login screen mounts
  }, [])
  // A migrated address is offered only once its /health answered (the stored list is untouched).
  const migratedCandidates = useMemo(() => migratedHubSuggestions(migratedHubUrls, hubSearch.hubs), [migratedHubUrls, hubSearch.hubs])
  const migratedKey = migratedCandidates.map((hub) => hub.url).join('\n')
  const [aliveMigrated, setAliveMigrated] = useState<readonly string[]>([])
  const reportedMigrated = useRef(new Set<string>())
  useEffect(() => {
    const urls = migratedKey.length === 0 ? [] : migratedKey.split('\n')
    if (urls.length === 0) {
      setAliveMigrated([])
      return
    }
    let stale = false
    void verifyMigratedHubUrls(urls, { ...hubProbeDeps(), log, reported: reportedMigrated.current }).then((alive) => {
      if (!stale) setAliveMigrated(alive)
    })
    return () => {
      stale = true
    }
  }, [migratedKey])
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [challengeToken, setChallengeToken] = useState('')
  const [factors, setFactors] = useState<readonly SecondFactor[]>([])
  const [totpCode, setTotpCode] = useState('')
  const [error, setError] = useState('')
  /** The hub origin whose certificate the desktop shell refused, while a reset can be offered. */
  const [resettableOrigin, setResettableOrigin] = useState<string | null>(null)
  const confirm = useConfirm()
  const notice = useNotice()
  const [submitting, setSubmitting] = useState(false)
  // The host a credentials / TOTP request is waiting on. Only those legs: the
  // native hub sign-in also sets `submitting`, but there the wait is the
  // operator typing in the browser sheet, not the hub being slow.
  const [pending, setPending] = useState<PendingRequest | null>(null)
  const slowHost = useSlowHintHost(pending)

  const trimmedUrl = serverUrl.trim()
  const disconnectedNotice = useDeviceNotice((st) => st.disconnected)
  const endedServer = useSessionNotice((st) => st.endedServer)
  // The saved server this address belongs to (one credential per hub, whichever route is typed).
  const knownServer = servers.find((s) => sameHubOrigin(s.serverUrl, trimmedUrl))
  const knownServerId = knownServer?.id
  // What the hub offers (debounced while the URL is typed), and whether this
  // device already holds a certificate for it.
  const [found, setFound] = useState<{
    readonly url: string
    readonly views: readonly LoginMethodView[] | null
    readonly hasDeviceCert: boolean
    /** The hub's custom name (D861), `null` for the default or an old hub. */
    readonly hubName: string | null
  } | null>(null)
  useEffect(() => {
    if (!isValidServerUrl(trimmedUrl)) return undefined
    let cancelled = false
    const timer = setTimeout(() => {
      const certKey = knownServerId
      const usable = deviceCertificatesSupported() && isSecureHub(trimmedUrl)
      void Promise.all([
        fetchLoginMethods(trimmedUrl),
        fetchCustomServerName(trimmedUrl),
        usable && certKey !== undefined ? deviceCertDeps.store.get(certKey) : Promise.resolve(null),
      ]).then(([views, hubName, record]) => {
        if (!cancelled) setFound({ url: trimmedUrl, views, hubName, hasDeviceCert: record !== null })
      })
    }, 500)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [trimmedUrl, knownServerId])
  // An answer belongs to the URL it was asked for; a retyped URL starts over.
  const methods = found?.url === trimmedUrl ? found.views : null
  const hasDeviceCert = found?.url === trimmedUrl && found.hasDeviceCert
  const hubName = found?.url === trimmedUrl ? found.hubName : null
  // The addresses the typed hub says it answers on (an older hub has no such query: no chips, as before).
  const [typedHub, setTypedHub] = useState<{ readonly forUrl: string; readonly answer: HubAddressesAnswer } | null>(null)
  useEffect(() => {
    if (!isValidServerUrl(trimmedUrl)) return undefined
    // A chip chosen from the answer rewrites the field; the answer already covers that address.
    if (typedHub !== null && typedHubCovers(typedHub, trimmedUrl)) return undefined
    let cancelled = false
    const timer = setTimeout(() => {
      void fetchHubAddresses(trimmedUrl).then((answer) => {
        if (!cancelled) setTypedHub(answer === null ? null : { forUrl: trimmedUrl, answer })
      })
    }, 500)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- asked when the typed address changes; `typedHub` only tells whether this address is already covered
  }, [trimmedUrl])
  // The hub's own name heads the sign-in; a caller's heading (the add flow) wins.
  const shownHeading = heading ?? (hubName !== null ? t('v2.login.signInTo', { name: hubName }) : undefined)
  const credentialsReady = trimmedUrl.length > 0 && username.trim().length > 0 && password.length > 0

  const hubKey = knownServer?.id ?? trimmedUrl

  const persist = async (session: SessionCredentials, options: { readonly offerDevice: boolean; readonly serverUrl?: string } = { offerDevice: true }): Promise<void> => {
    await save(
      {
        id: hubKey,
        label: knownServer?.label ?? trimmedUrl,
        serverUrl: knownServer?.serverUrl ?? options.serverUrl ?? trimmedUrl,
        ...(hubName !== null ? { name: hubName } : {}),
      },
      session,
    )
    useDeviceNotice.getState().setDisconnected(false)
    useSessionNotice.getState().clear()
    if (options.offerDevice) {
      // Signing in on purpose with a password (or any web method) lifts the pause a sign-out put on the
      // person's OWN certificate; somebody else's stays paused.
      void setAutoLoginAfterSignIn(deviceCertDeps, hubKey, session.token).catch(() => undefined)
      // After any login: offer "Keep this device signed in" once, in the signed-in app.
      useDeviceNotice.getState().setEnrollOfferPending(true)
    }
    onSignedIn?.()
  }

  // Other servers this device is still signed in to — one tap back in after
  // signing out of one. Only on the auth gate; the add flow is for a NEW one.
  const otherSessions =
    onCancel === undefined
      ? servers.filter((s) => s.signedIn && s.id !== activeServer?.id)
      : []
  const handlePickSaved = (target: SavedServer): void => {
    if (submitting) return
    setError('')
    void switchServer(target.id).then((outcome) => {
      if (outcome.status === 'needs-login') setServerUrl(outcome.serverUrl)
    })
  }

  /** A request that never got an answer, or got one that was not a hub's —
   *  named as such, with the host, or null to show the hub's own error (see
   *  auth/web-reachability.ts). On web
   *  that covers the TLS and connection failures a browser reports as a bare
   *  network error; natively, the bounded login wait running out. */
  const reachMessage = (err: unknown): string | null => {
    const host = hubHostOf(trimmedUrl)
    // Something answered, so "can't reach" would be false — and the raw
    // parser error the client raises for it ("Unexpected token '<'…") tells
    // the operator nothing. Checked first: it is a different fact.
    if (isNotDominevoHub(err)) return t('v2.login.notDominevoHub', { host })
    if (Platform.OS === 'web') {
      return isHubUnreachable(err) ? t('v2.login.unreachableFromBrowser', { host }) : null
    }
    return err instanceof HubUnreachableError || isNativeNetworkFailure(err)
      ? t('v2.login.unreachable', { host })
      : null
  }

  useEffect(() => {
    if (pickedUrl === null || trimmedUrl !== pickedUrl) return
    setPickedUrl(null)
    if (credentialsReady) void handleSubmitCredentials()
    else setFocusUsernameTick((n) => n + 1)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs once per pick, on the render that holds the picked URL
  }, [pickedUrl, trimmedUrl])

  /** The hub owes a second factor: the token is a CHALLENGE, kept only in
   *  memory for the second leg and never persisted as a session. */
  const enterSecondFactor = (out: LoginOutcome): void => {
    const passkeyUsable = Platform.OS === 'web' && passkeyCeremonyAvailable() && pageIsHubOrigin(trimmedUrl)
    const usable = out.factors.filter((f) => f === 'totp' || passkeyUsable)
    if (usable.length === 0) {
      setError(t(out.factors.includes('passkey') ? 'v2.login.passkeyOtherOrigin' : 'v2.login.secondFactorUnavailable'))
      return
    }
    setChallengeToken(out.token)
    setFactors(usable)
    setPhase('totp')
  }

  const handleSubmitCredentials = async (): Promise<void> => {
    if (!credentialsReady || submitting) return
    // Decided before anything is sent or remembered: `abc` would otherwise be
    // fetched RELATIVE to the page (on web, the PWA's own HTML comes back) and
    // `ftp://x` would fail inside the client with a message about neither.
    if (!isValidServerUrl(trimmedUrl)) {
      setError(t('v2.login.invalidServerUrl'))
      return
    }
    await rememberServerUrl(trimmedUrl)
    if (Platform.OS === 'web' && isMixedContentHub(currentPageProtocol(), trimmedUrl)) {
      setError(t('v2.login.needsHttps'))
      return
    }
    setError('')
    setSubmitting(true)
    setPending({ host: hubHostOf(trimmedUrl) })
    try {
      const out = await login(trimmedUrl, username.trim(), password)
      if (out.status === 'second-factor') {
        enterSecondFactor(out)
        return
      }
      await persist({ token: out.token, refreshToken: out.refreshToken })
    } catch (err) {
      const twin = reachMessage(err) !== null ? announcedHttpTwin(trimmedUrl, hubSearch.hubs, currentPageProtocol()) : null
      if (twin !== null) {
        log.warn('login', 'Typed https address unreachable; using the hub\'s announced http twin', { twin })
        setServerUrl(twin)
        try {
          const out = await login(twin, username.trim(), password)
          if (out.status === 'second-factor') {
            enterSecondFactor(out)
            return
          }
          await persist({ token: out.token, refreshToken: out.refreshToken }, { offerDevice: true, serverUrl: twin })
          return
        } catch (twinErr) {
          setError(reachMessage(twinErr) ?? getErrorMessage(twinErr, t('v2.login.loginFailed')))
          return
        }
      }
      log.warn('login', 'Sign-in failed', { message: err instanceof Error ? err.message : String(err) })
      setError(reachMessage(err) ?? getErrorMessage(err, t('v2.login.loginFailed')))
    } finally {
      setSubmitting(false)
      setPending(null)
    }
  }

  /** Native sign-in through one of the hub's browser arms (OIDC, passkey): the
   *  hub's dedicated app flow (D858) in a system auth session, bound to this run
   *  by PKCE S256 and a `state`; the hub bounces back with a one-time code that
   *  only this run's verifier redeems (the session itself never rides the
   *  redirect). The admin-UI login is never opened. Web builds served by the
   *  hub reuse the session directly instead (see HubSessionBootstrap), so this
   *  path is native-only. */
  const handleHubSignIn = async (arm: BrowserArm): Promise<void> => {
    if (submitting) return
    if (!isValidServerUrl(trimmedUrl)) {
      setError(t('v2.login.invalidServerUrl'))
      return
    }
    // Remember the attempt BEFORE the browser redirect — a dismissed or
    // failed sheet must still prefill this URL on the next visit.
    await rememberServerUrl(trimmedUrl)
    setError('')
    setSubmitting(true)
    try {
      const leg = await runAppLoginHandoff(createHandoffDeps(), {
        serverUrl: trimmedUrl,
        startPath: arm.startPath,
        purpose: 'new-session',
      })
      // Operator dismissed the sheet — not an error.
      if (leg.status === 'cancelled') return
      if (leg.status === 'error') {
        log.warn('login', 'Hub sign-in refused', { code: leg.code })
        setError(t(appFlowErrorKey(leg.code)))
        return
      }
      if (leg.status === 'refused') {
        log.warn('login', 'Handoff callback refused', { reason: leg.reason })
        setError(t('v2.login.handoffFailed'))
        return
      }
      const outcome = await redeemBoundHandoffCode(trimmedUrl, leg)
      if (outcome.status !== 'ok') {
        log.warn('login', 'Handoff code redeem failed', { status: outcome.status })
        setError(t('v2.login.handoffFailed'))
        return
      }
      await persist({ token: outcome.token, refreshToken: outcome.refreshToken })
    } catch (err) {
      log.warn('login', 'Hub sign-in handoff failed', {
        message: err instanceof Error ? err.message : String(err),
      })
      setError(getErrorMessage(err, t('v2.login.handoffFailed')))
    } finally {
      setSubmitting(false)
    }
  }

  /** A web page on another origin than the hub cannot run the hub's second factor: sign in on the hub's own
   *  domain (popup, else this tab) and take the one-shot code back (src/auth/web-handoff.ts). */
  const foreignWeb = Platform.OS === 'web' && typeof window !== 'undefined' && isForeignOrigin(window.location.origin, trimmedUrl)
  // The run waiting on the hub's window, if any. A click while one waits REPLACES it (the escape for a
  // window the person closed): the old run is cancelled and clears its own listener and pending entry.
  const webRun = useRef<WebSigninRun | null>(null)
  // The desktop sign-in waiting on the shell's window, if any (cancelled from the screen).
  const [desktopPending, setDesktopPending] = useState(false)
  const desktopRunner = useMemo(
    () =>
      createDesktopSigninRunner((pending) => {
        setDesktopPending(pending)
        setSubmitting(pending)
      }),
    [],
  )
  // Leaving the screen abandons the pending sign-in: no state set, no code redeemed afterwards.
  useEffect(() => () => desktopRunner.cancel(), [desktopRunner])
  /** The desktop shell's sign-in: its bridge runs the hub's app flow in a shell window (src/auth/desktop-signin.ts). */
  const handleDesktopSignIn = async (bridge: NonNullable<ReturnType<typeof findDesktopBridge>>): Promise<void> => {
    if (submitting) return
    if (!isValidServerUrl(trimmedUrl)) {
      setError(t('v2.login.invalidServerUrl'))
      return
    }
    void rememberServerUrl(trimmedUrl)
    setError('')
    setResettableOrigin(null)
    await desktopRunner.run(
      { bridge, pkce: expoPkcePrimitives, log, lang: handoffLang(i18n.resolvedLanguage) },
      trimmedUrl,
      async (leg, isCurrent) => {
        try {
          if (leg.status === 'cancelled') return
          if (leg.status === 'hub-declined') {
            setError(t('v2.login.desktopCert.notTrusted'))
            return
          }
          if (leg.status === 'pin-mismatch') {
            // Only a shell that can forget the pin is offered the reset; any other keeps the plain message.
            if (shellExtras(bridge).forgetHubCertificate === undefined) {
              setError(t('v2.login.desktopCert.notTrusted'))
            } else {
              setError(t('v2.login.desktopCert.changed'))
              setResettableOrigin(leg.origin)
            }
            return
          }
          if (leg.status === 'error') {
            setError(t(appFlowErrorKey(leg.code)))
            return
          }
          if (leg.status === 'failed') {
            setError(t(desktopFailureKey(leg.reason)))
            return
          }
          const outcome = await redeemBoundHandoffCode(trimmedUrl, leg)
          // Cancelled (or left the screen) while the code was redeemed: nothing is signed in.
          if (!isCurrent()) return
          if (outcome.status !== 'ok') {
            log.warn('login', 'Desktop handoff code redeem failed', { status: outcome.status })
            setError(t('v2.login.handoffFailed'))
            return
          }
          await persist({ token: outcome.token, refreshToken: outcome.refreshToken })
        } catch (err) {
          log.warn('login', 'Desktop sign-in failed', { message: err instanceof Error ? err.message : String(err) })
          setError(getErrorMessage(err, t('v2.login.handoffFailed')))
        }
      },
      (err) => {
        log.warn('login', 'Desktop sign-in failed', { message: err instanceof Error ? err.message : String(err) })
        setError(getErrorMessage(err, t('v2.login.handoffFailed')))
      },
    )
  }

  /** Forget the certificate the shell holds for the hub (after a confirm), then sign in again: the shell asks for trust afresh. */
  const handleForgetCertificate = async (bridge: NonNullable<ReturnType<typeof findDesktopBridge>>, origin: string): Promise<void> => {
    const forget = shellExtras(bridge).forgetHubCertificate
    if (forget === undefined) return
    const ok = await confirm({
      title: t('v2.login.desktopCert.title'),
      message: t('v2.login.desktopCert.confirmMessage'),
      confirmLabel: t('v2.login.desktopCert.confirm'),
      destructive: true,
    })
    if (!ok) return
    let result: ReturnType<typeof parseForgetResult>
    try {
      result = parseForgetResult(await forget(origin))
    } catch (err) {
      log.warn('login', 'Desktop certificate reset threw', { message: err instanceof Error ? err.message : String(err) })
      result = { status: 'failed', reason: 'threw' }
    }
    log.info('login', 'Desktop certificate reset', { status: result.status })
    const key = forgetNoticeKey(result)
    if (key !== null) {
      notice({ title: t('v2.login.desktopCert.title'), message: t(key) })
      return
    }
    setResettableOrigin(null)
    await handleDesktopSignIn(bridge)
  }

  const handleWebHubSignIn = (): void => {
    const desktopBridge = findDesktopBridge(typeof window === 'undefined' ? undefined : window)
    if (desktopBridge !== null) {
      void handleDesktopSignIn(desktopBridge)
      return
    }
    if (submitting && webRun.current === null) return
    // Everything up to the popup is synchronous: a window opened after an await is blocked.
    if (!isValidServerUrl(trimmedUrl)) {
      setError(t('v2.login.invalidServerUrl'))
      return
    }
    if (isMixedContentHub(currentPageProtocol(), trimmedUrl)) {
      setError(t('v2.login.needsHttps'))
      return
    }
    webRun.current?.cancel()
    const run = startWebSignin({ hubUrl: trimmedUrl, lang: handoffLang(i18n.resolvedLanguage) })
    webRun.current = run
    void rememberServerUrl(trimmedUrl)
    setError('')
    setSubmitting(true)
    void run.done.then(async (outcome) => {
      // A newer click owns the screen now.
      if (webRun.current !== run) return
      webRun.current = null
      try {
        if (outcome.kind === 'error') {
          log.warn('login', 'Web sign-in refused', { error: outcome.error })
          setError(t(webHandoffErrorKey(outcome.error)))
        } else if (outcome.kind === 'signed-in') {
          await persist({ token: outcome.token, refreshToken: outcome.refreshToken })
        }
      } finally {
        // A redirect leaves the page; the callback route finishes the sign-in.
        if (outcome.kind !== 'redirected') setSubmitting(false)
      }
    })
  }

  /** "Sign in with this device": the stored certificate, on purpose (a tap). */
  const handleDeviceSignIn = async (): Promise<void> => {
    if (submitting) return
    await rememberServerUrl(trimmedUrl)
    setError('')
    setSubmitting(true)
    try {
      const target = deviceTarget({
        hubKey,
        liveUrl: trimmedUrl,
        knownUrls: knownServer === undefined ? [] : [knownServer.serverUrl],
      })
      const outcome = await loginWithCertificate(deviceCertDeps, target)
      if (outcome.status === 'signed-in') {
        await persist({ token: outcome.session.token, refreshToken: outcome.session.refreshToken }, { offerDevice: false })
        // Renewal comes after the session, never in front of it.
        renewInBackground(target)
        return
      }
      if (outcome.status === 'disconnected') {
        useDeviceNotice.getState().setDisconnected(true)
        setFound(null)
        return
      }
      setError(
        outcome.status === 'unreachable'
          ? (reachMessage(new HubUnreachableError(trimmedUrl)) ?? t('v2.device.signInFailed'))
          : t('v2.device.signInFailed'),
      )
    } catch (err) {
      log.warn('login', 'Device sign-in failed', { message: err instanceof Error ? err.message : String(err) })
      setError(reachMessage(err) ?? getErrorMessage(err, t('v2.device.signInFailed')))
    } finally {
      setSubmitting(false)
    }
  }

  const handleSubmitTotp = async (): Promise<void> => {
    if (totpCode.length !== 6 || submitting) return
    setError('')
    setSubmitting(true)
    setPending({ host: hubHostOf(trimmedUrl) })
    try {
      await persist(await verifyTotp(trimmedUrl, challengeToken, totpCode))
    } catch (err) {
      setError(reachMessage(err) ?? getErrorMessage(err, t('v2.login.verifyFailed')))
      setTotpCode('')
    } finally {
      setSubmitting(false)
      setPending(null)
    }
  }

  const handleSubmitPasskey = async (): Promise<void> => {
    if (submitting) return
    setError('')
    setSubmitting(true)
    setPending({ host: hubHostOf(trimmedUrl) })
    try {
      await persist(await verifyPasskey(trimmedUrl, challengeToken, runPasskeyAssertion))
    } catch (err) {
      setError(reachMessage(err) ?? getErrorMessage(err, t('v2.login.passkeyFailed')))
    } finally {
      setSubmitting(false)
      setPending(null)
    }
  }

  const handleBack = (): void => {
    setPhase('credentials')
    setFactors([])
    setChallengeToken('')
    setTotpCode('')
    setError('')
  }

  const desktopBridgeNow = findDesktopBridge(typeof window === 'undefined' ? undefined : window)

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <KeyboardAwareScrollView
        contentContainerStyle={{
          flexGrow: 1,
          justifyContent: 'center',
          alignItems: 'center',
          padding: SPACING['2xl'],
          paddingTop: SPACING['2xl'] + insets.top,
          paddingBottom: SPACING['2xl'] + insets.bottom,
        }}
        keyboardShouldPersistTaps="handled"
      >
        <View style={{ width: '100%', maxWidth: 420, gap: SPACING['2xl'] }}>
          <View style={{ alignItems: 'center' }}>
            <BrandLogo width={220} />
          </View>

          {shownHeading !== undefined && (
            <View style={{ gap: SPACING.sm }}>
              <Text style={{ color: colors.foreground, fontSize: 18, fontWeight: '700', textAlign: 'center' }}>
                {shownHeading}
              </Text>
              {subheading !== undefined && (
                <Text style={{ color: colors.foregroundSubtle, fontSize: 13, textAlign: 'center' }}>
                  {subheading}
                </Text>
              )}
            </View>
          )}

          <View
            style={{
              backgroundColor: colors.surface,
              borderColor: colors.border,
              borderWidth: 1,
              borderRadius: RADIUS.lg,
              padding: SPACING['2xl'],
              gap: SPACING.xl,
            }}
          >
            {endedServer !== null && <ErrorAlert colors={colors} message={t('v2.login.signedOutOf', { server: endedServer })} />}
            {disconnectedNotice && <ErrorAlert colors={colors} message={t('v2.device.disconnectedNotice')} />}
            {error.length > 0 && <ErrorAlert colors={colors} message={error} />}
            {resettableOrigin !== null && desktopBridgeNow !== null && (
              <Button
                label={t('v2.login.desktopCert.forget')}
                kind="secondary"
                disabled={submitting}
                onPress={() => void handleForgetCertificate(desktopBridgeNow, resettableOrigin)}
              />
            )}
            {desktopPending && (
              <Button label={t('v2.login.desktopCancel')} kind="secondary" onPress={desktopRunner.cancel} />
            )}
            {slowHost !== null && (
              <Text
                accessibilityLiveRegion="polite"
                style={{ color: colors.foregroundSubtle, fontSize: 13, textAlign: 'center' }}
              >
                {t('v2.login.stillTrying', { host: slowHost })}
              </Text>
            )}

            {phase === 'credentials' && (
              <HubSuggestions
                status={hubSearch.status}
                hubs={[...hubSearch.hubs, ...migratedCandidates.filter((hub) => aliveMigrated.includes(hub.url))]}
                onPick={(hub, url) => {
                  setUrlSeeded(true)
                  const use = (chosenUrl: string): void => {
                    setServerUrl(chosenUrl)
                    setPickedUrl(chosenUrl)
                  }
                  if (url !== null) {
                    use(url)
                    return
                  }
                  // Probes not settled and no chip chosen: the https LAN address first, the
                  // announced http twin when the phone does not trust the hub's CA (hub-reach.ts).
                  void chooseHubUrl(hub, currentPageProtocol(), hubProbeDeps()).then(use)
                }}
                onSelect={(_hub, url) => {
                  setUrlSeeded(true)
                  setServerUrl(url)
                }}
                probeDeps={hubProbeDeps()}
                pageProtocol={currentPageProtocol()}
                onSearchAgain={hubSearch.searchAgain}
              />
            )}

            {phase === 'credentials' ? (
              <CredentialsForm
                colors={colors}
                serverUrl={serverUrl}
                username={username}
                password={password}
                showPassword={showPassword}
                submitting={submitting}
                canSubmit={credentialsReady}
                focusUsernameTick={focusUsernameTick}
                onChangeServerUrl={setServerUrl}
                belowServerUrl={
                  typedHub === null || !typedHubCovers(typedHub, trimmedUrl) ? null : (
                    <TypedHubAddresses
                      name={hubName ?? serverDisplayName(typedHub.forUrl)}
                      answer={typedHub.answer}
                      typedUrl={trimmedUrl}
                      pageProtocol={currentPageProtocol()}
                      probeDeps={hubProbeDeps()}
                      onSelect={setServerUrl}
                    />
                  )
                }
                onChangeUsername={setUsername}
                onChangePassword={setPassword}
                onToggleShowPassword={() => setShowPassword((v) => !v)}
                onSubmit={() => void handleSubmitCredentials()}
                hubSignIn={foreignWeb ? handleWebHubSignIn : undefined}
                methods={loginButtons({
                  views: methods,
                  hasDeviceCert,
                  native: Platform.OS !== 'web',
                  signInWithDevice: t('v2.device.signInWithDevice'),
                  onDevice: () => void handleDeviceSignIn(),
                  onHub: (arm) => void handleHubSignIn(arm),
                })}
              />
            ) : (
              <TotpForm
                colors={colors}
                username={username.trim()}
                totpCode={totpCode}
                submitting={submitting}
                onChangeTotp={(text) => setTotpCode(text.replace(/\D/g, '').slice(0, 6))}
                onSubmit={() => void handleSubmitTotp()}
                showCode={factors.includes('totp')}
                onPasskey={factors.includes('passkey') ? () => void handleSubmitPasskey() : undefined}
                onBack={handleBack}
              />
            )}
          </View>

          {desktopBridgeNow !== null && <DesktopUpdateLine bridge={desktopBridgeNow} submitting={submitting} />}

          {Platform.OS !== 'web' && deviceCertificatesSupported() && (
            <Pressable
              accessibilityRole="button"
              onPress={() => router.push('/enroll')}
              style={{ alignItems: 'center', flexDirection: 'row', justifyContent: 'center', gap: SPACING.md }}
            >
              <Scan size={16} color={colors.foregroundSubtle} />
              <Text style={{ color: colors.foregroundSubtle, fontSize: 14 }}>{t('v2.device.scanEnrollment')}</Text>
            </Pressable>
          )}

          {onCancel !== undefined && (
            <Pressable accessibilityRole="button" onPress={onCancel} style={{ alignItems: 'center' }}>
              <Text style={{ color: colors.foregroundSubtle, fontSize: 14 }}>{t('v2.connect.cancel')}</Text>
            </Pressable>
          )}

          {otherSessions.length > 0 && (
            <SavedServersList colors={colors} servers={otherSessions} onPick={handlePickSaved} />
          )}
        </View>
      </KeyboardAwareScrollView>
    </View>
  )
}

function SavedServersList({
  colors,
  servers,
  onPick,
}: {
  colors: ColorTokens
  servers: readonly SavedServer[]
  onPick: (server: SavedServer) => void
}) {
  const { t } = useTranslation()
  return (
    <View style={{ gap: SPACING.md }}>
      <Text style={fieldLabelStyle(colors)}>{t('v2.servers.savedTitle')}</Text>
      {servers.map((saved) => (
        <Pressable
          key={saved.id}
          accessibilityRole="button"
          onPress={() => onPick(saved)}
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: SPACING.lg,
            borderColor: colors.border,
            borderWidth: 1,
            borderRadius: RADIUS.md,
            paddingVertical: SPACING.lg,
            paddingHorizontal: SPACING.xl,
          }}
        >
          <ServerIcon size={18} color={colors.foregroundMuted} />
          <Text style={{ flex: 1, color: colors.foreground, fontSize: 15 }} numberOfLines={1}>
            {serverLabelOf(saved)}
          </Text>
        </Pressable>
      ))}
    </View>
  )
}

function ErrorAlert({ colors, message }: { colors: ColorTokens; message: string }) {
  return (
    <View
      style={{
        backgroundColor: colors.danger + '1a',
        borderColor: colors.danger + '40',
        borderWidth: 1,
        borderRadius: RADIUS.md,
        paddingVertical: SPACING.lg,
        paddingHorizontal: SPACING.xl,
      }}
    >
      <Text style={{ color: colors.danger, fontSize: 13 }}>{message}</Text>
    </View>
  )
}

function fieldLabelStyle(colors: ColorTokens) {
  return {
    color: colors.foregroundSubtle,
    fontSize: 12,
    fontWeight: '600' as const,
    marginBottom: SPACING.sm,
  }
}

function inputStyle(colors: ColorTokens) {
  return {
    backgroundColor: colors.background,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: RADIUS.md,
    paddingVertical: SPACING.lg,
    paddingHorizontal: SPACING.xl,
    color: colors.foreground,
    fontSize: 15,
  } as const
}

interface CredentialsFormProps {
  /** The typed hub's address chips, under the field; `null` when the hub offers none. */
  belowServerUrl: React.ReactNode
  colors: ColorTokens
  serverUrl: string
  username: string
  password: string
  showPassword: boolean
  submitting: boolean
  canSubmit: boolean
  /** Bumped to move the cursor to the username (a hub was picked from the LAN list). */
  focusUsernameTick: number
  onChangeServerUrl: (text: string) => void
  onChangeUsername: (text: string) => void
  onChangePassword: (text: string) => void
  onToggleShowPassword: () => void
  onSubmit: () => void
  /** Extra ways in, under the "or" divider: this device's certificate and the hub's web methods. */
  methods: readonly LoginButton[]
  /** A page on a foreign origin signs in on the hub's own domain: only the hub URL and one button are shown. */
  hubSignIn?: (() => void) | undefined
}

/** One button under the "or" divider. */
interface LoginButton {
  readonly key: string
  readonly label: string
  readonly onPress: () => void
}

/**
 * The buttons beside the password form. The hub's own list decides: one button
 * per browser arm it offers (OIDC provider, passkey, …), each through its own
 * app flow; an unknown list (an older hub, offline) shows none and the password
 * form stays. A stored device certificate adds its own button, first.
 */
function loginButtons(input: {
  readonly views: readonly LoginMethodView[] | null
  readonly hasDeviceCert: boolean
  readonly native: boolean
  readonly signInWithDevice: string
  readonly onDevice: () => void
  readonly onHub: (arm: BrowserArm) => void
}): readonly LoginButton[] {
  const buttons: LoginButton[] = []
  if (input.hasDeviceCert) buttons.push({ key: 'device', label: input.signInWithDevice, onPress: input.onDevice })
  if (input.native) {
    const arms = input.views === null ? [] : primaryBrowserArms(input.views)
    for (const arm of arms) buttons.push({ key: arm.id, label: arm.label, onPress: () => input.onHub(arm) })
  }
  return buttons
}

function CredentialsForm({
  colors,
  serverUrl,
  username,
  password,
  showPassword,
  submitting,
  canSubmit,
  onChangeServerUrl,
  belowServerUrl,
  onChangeUsername,
  onChangePassword,
  onToggleShowPassword,
  onSubmit,
  methods,
  focusUsernameTick,
  hubSignIn,
}: CredentialsFormProps) {
  const { t } = useTranslation()
  const enter = useEnterProps(hubSignIn ?? onSubmit)
  const usernameRef = useRef<TextInputInstance | null>(null)
  useEffect(() => {
    if (focusUsernameTick > 0) usernameRef.current?.focus()
  }, [focusUsernameTick])
  return (
    <>
      <View>
        <Text style={fieldLabelStyle(colors)}>{t('v2.login.serverUrl')}</Text>
        <TextInput
          {...enter('serverUrl')}
          value={serverUrl}
          onChangeText={onChangeServerUrl}
          // i18n-ok: an example address
          placeholder="https://hub.local:4443"
          placeholderTextColor={colors.foregroundSubtle}
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="url"
          style={inputStyle(colors)}
        />
      </View>
      {belowServerUrl}

      {hubSignIn !== undefined ? (
        <PrimaryButton
          colors={colors}
          // Not disabled while the hub's window is pending: clicking again replaces it.
          disabled={serverUrl.trim().length === 0}
          submitting={submitting}
          label={t('v2.login.signInOnHub')}
          loadingLabel={t('v2.login.signingIn')}
          onPress={hubSignIn}
        />
      ) : (
        <>
      <View>
        <Text style={fieldLabelStyle(colors)}>{t('v2.login.username')}</Text>
        <TextInput
          {...enter('username')}
          ref={(node) => {
            usernameRef.current = node
            enter('username').ref(node)
          }}
          value={username}
          onChangeText={onChangeUsername}
          placeholder={t('v2.login.username')}
          placeholderTextColor={colors.foregroundSubtle}
          autoCapitalize="none"
          autoCorrect={false}
          autoFocus
          style={inputStyle(colors)}
        />
      </View>

      <View>
        <Text style={fieldLabelStyle(colors)}>{t('v2.login.password')}</Text>
        <View style={{ position: 'relative', justifyContent: 'center' }}>
          <TextInput
            {...enter('password')}
            value={password}
            onChangeText={onChangePassword}
            placeholder={t('v2.login.password')}
            placeholderTextColor={colors.foregroundSubtle}
            autoCapitalize="none"
            autoCorrect={false}
            secureTextEntry={!showPassword}
            style={{ ...inputStyle(colors), paddingRight: 48 }}
          />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={showPassword ? t('v2.login.hidePassword') : t('v2.login.showPassword')}
            onPress={onToggleShowPassword}
            hitSlop={8}
            style={{ position: 'absolute', right: SPACING.xl }}
          >
            {showPassword ? (
              <EyeOff color={colors.foregroundSubtle} size={20} />
            ) : (
              <Eye color={colors.foregroundSubtle} size={20} />
            )}
          </Pressable>
        </View>
      </View>

      <PrimaryButton
        colors={colors}
        disabled={!canSubmit || submitting}
        submitting={submitting}
        label={t('v2.login.signIn')}
        loadingLabel={t('v2.login.signingIn')}
        onPress={onSubmit}
      />
        </>
      )}

      {methods.length > 0 && (
        <>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: SPACING.lg }}>
            <View style={{ flex: 1, height: 1, backgroundColor: colors.border }} />
            <Text style={{ color: colors.foregroundSubtle, fontSize: 11, letterSpacing: 1 }}>
              {t('v2.login.or').toUpperCase()}
            </Text>
            <View style={{ flex: 1, height: 1, backgroundColor: colors.border }} />
          </View>
          {methods.map((method) => (
            <Pressable
              key={method.key}
              accessibilityRole="button"
              disabled={serverUrl.trim().length === 0 || submitting}
              onPress={method.onPress}
              style={{
                borderColor: colors.border,
                borderWidth: 1,
                opacity: serverUrl.trim().length === 0 || submitting ? 0.5 : 1,
                borderRadius: RADIUS.md,
                paddingVertical: SPACING.lg,
                alignItems: 'center',
              }}
            >
              <Text style={{ color: colors.foreground, fontSize: 15, fontWeight: '600' }}>{method.label}</Text>
            </Pressable>
          ))}
        </>
      )}
    </>
  )
}

interface TotpFormProps {
  colors: ColorTokens
  username: string
  totpCode: string
  submitting: boolean
  onChangeTotp: (text: string) => void
  onSubmit: () => void
  /** The TOTP code field + button; false when the passkey is the only factor. */
  showCode: boolean
  /** Present when a passkey can complete this sign-in. */
  onPasskey?: () => void
  onBack: () => void
}

function TotpForm({
  colors,
  username,
  totpCode,
  submitting,
  onChangeTotp,
  onSubmit,
  showCode,
  onPasskey,
  onBack,
}: TotpFormProps) {
  const { t } = useTranslation()
  const enter = useEnterProps(onSubmit)
  return (
    <>
      <View style={{ gap: SPACING.sm }}>
        <Text style={{ color: colors.foreground, fontSize: 15, fontWeight: '600' }}>
          {t('v2.login.twoFactor')}
        </Text>
        <Text style={{ color: colors.foregroundSubtle, fontSize: 13 }}>
          {showCode ? t('v2.login.totpHint') : t('v2.login.passkeyHint')}
          <Text style={{ color: colors.foreground }}>{username}</Text>.
        </Text>
      </View>

      {showCode && (
        <>
      <View>
        <Text style={fieldLabelStyle(colors)}>{t('v2.login.verificationCode')}</Text>
        <TextInput
          {...enter('totp')}
          value={totpCode}
          onChangeText={onChangeTotp}
          placeholder="123456"
          placeholderTextColor={colors.foregroundSubtle}
          keyboardType="numeric"
          maxLength={6}
          textContentType="oneTimeCode"
          autoFocus
          style={{
            ...inputStyle(colors),
            textAlign: 'center',
            fontSize: 24,
            letterSpacing: 8,
          }}
        />
      </View>

      <PrimaryButton
        colors={colors}
        disabled={totpCode.length !== 6 || submitting}
        submitting={submitting}
        label={t('v2.login.verifyAndSignIn')}
        loadingLabel={t('v2.login.verifying')}
        onPress={onSubmit}
      />

        </>
      )}

      {onPasskey !== undefined && (
        <PrimaryButton
          colors={colors}
          disabled={submitting}
          submitting={submitting}
          label={t('v2.login.usePasskey')}
          loadingLabel={t('v2.login.verifying')}
          onPress={onPasskey}
        />
      )}

      <Pressable accessibilityRole="button" onPress={onBack} style={{ alignItems: 'center' }}>
        <Text style={{ color: colors.foregroundSubtle, fontSize: 13 }}>{t('v2.login.back')}</Text>
      </Pressable>
    </>
  )
}

interface PrimaryButtonProps {
  colors: ColorTokens
  disabled: boolean
  submitting: boolean
  label: string
  loadingLabel: string
  onPress: () => void
}

function PrimaryButton({
  colors,
  disabled,
  submitting,
  label,
  loadingLabel,
  onPress,
}: PrimaryButtonProps) {
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      style={{
        backgroundColor: colors.primary,
        opacity: disabled ? 0.5 : 1,
        borderRadius: RADIUS.md,
        paddingVertical: SPACING.lg,
        alignItems: 'center',
        flexDirection: 'row',
        justifyContent: 'center',
        gap: SPACING.md,
      }}
    >
      {submitting && <ActivityIndicator size="small" color={colors.primaryForeground} />}
      <Text style={{ color: colors.primaryForeground, fontSize: 16, fontWeight: '600' }}>
        {submitting ? loadingLabel : label}
      </Text>
    </Pressable>
  )
}
