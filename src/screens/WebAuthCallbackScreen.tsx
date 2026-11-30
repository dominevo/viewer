/**
 * `/auth/callback` on a viewer served from a foreign origin. In the popup it
 * only forwards the hub's answer to the opener and closes; in a tab (popup
 * blocked) it finishes the sign-in itself: check the state, redeem the code,
 * save the session like any web login, go home. See src/auth/web-handoff.ts.
 */
import React, { useEffect, useRef, useState } from 'react'
import { ActivityIndicator, Pressable, Text, View } from 'react-native'
import { router } from 'expo-router'
import { useTranslation } from 'react-i18next'
import { useServer } from '../app/ServerProvider.js'
import { exchangeWebCode, parseWebCallback, webHandoffErrorKey, type WebHandoffError } from '../auth/web-handoff.js'
import { forwardToOpener, runsInSigninPopup, stripCallbackQuery, takePendingFor } from '../auth/web-handoff-window.js'
import { useSessionNotice } from '../auth/session-notice-store.js'
import { useDeviceNotice } from '../device-cert/device-notice-store.js'
import { sameHubOrigin } from '../connection/hub-origin.js'
import { log } from '../lib/logger.js'
import { useTheme } from '../theme/theme-provider.js'
import { RADIUS, SPACING } from '../theme/tokens.js'

export function WebAuthCallbackScreen() {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const { loading, servers, save } = useServer()
  const [error, setError] = useState<WebHandoffError | null>(null)
  const started = useRef(false)

  const callbackSearch = useRef<string | null>(null)
  // On mount, before anything reads it, in every mode and for every outcome: the code leaves the address bar.
  useEffect(() => {
    callbackSearch.current = stripCallbackQuery()
    if (runsInSigninPopup()) forwardToOpener(callbackSearch.current)
  }, [])

  useEffect(() => {
    if (loading || started.current || callbackSearch.current === null || runsInSigninPopup()) return
    started.current = true
    const search = callbackSearch.current
    const state = new URLSearchParams(search).get('state')
    const pending = state === null ? null : takePendingFor(state)
    if (pending === null) {
      // Nothing of ours to complete (another browser, an expired run). A refusal the hub sent still says why.
      const refusal = parseWebCallback(search, '')
      setError(refusal.status === 'error' && refusal.error !== 'state-mismatch' ? refusal.error : 'wrong-verifier')
      return
    }
    const callback = parseWebCallback(search, pending.state)
    if (callback.status === 'error') {
      setError(callback.error)
      return
    }
    void exchangeWebCode(pending, { code: callback.code, state: pending.state }).then(
      async (result) => {
        if (result.status === 'error') {
          log.warn('login', 'Web sign-in exchange refused', { error: result.error })
          setError(result.error)
          return
        }
        const known = servers.find((s) => sameHubOrigin(s.serverUrl, pending.hubUrl))
        await save(
          { id: known?.id ?? pending.hubUrl, label: known?.label ?? pending.hubUrl, serverUrl: known?.serverUrl ?? pending.hubUrl },
          { token: result.token, refreshToken: result.refreshToken },
        )
        useDeviceNotice.getState().setDisconnected(false)
        useSessionNotice.getState().clear()
        router.replace('/')
      },
      () => setError('failed'),
    )
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs once, when the server list has loaded
  }, [loading])

  return (
    <View
      style={{ flex: 1, backgroundColor: colors.background, alignItems: 'center', justifyContent: 'center', padding: SPACING['2xl'], gap: SPACING.xl }}
    >
      {error === null ? (
        <ActivityIndicator color={colors.primary} />
      ) : (
        <>
          <Text style={{ color: colors.foreground, fontSize: 15, textAlign: 'center', maxWidth: 420 }}>
            {t(webHandoffErrorKey(error))}
          </Text>
          <Pressable
            accessibilityRole="button"
            onPress={() => router.replace('/')}
            style={{ backgroundColor: colors.primary, borderRadius: RADIUS.md, paddingVertical: SPACING.lg, paddingHorizontal: SPACING['2xl'] }}
          >
            <Text style={{ color: colors.primaryForeground, fontSize: 16, fontWeight: '600' }}>{t('v2.login.webBackToSignIn')}</Text>
          </Pressable>
        </>
      )}
    </View>
  )
}
