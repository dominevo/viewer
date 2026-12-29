/**
 * The place of the answered doorbell call (planning#972, planning#909). The Shell owns the route and the system's side of
 * the call; the screen, with the camera's picture and the talk, is filled in by the app that has the cameras.
 *
 * Without that screen a call is still open in the system, so what stands in for it says so and hangs up.
 */
import { router } from 'expo-router'
import React, { Suspense } from 'react'
import { useTranslation } from 'react-i18next'
import { ActivityIndicator, StyleSheet, View } from 'react-native'

import { EmptyState } from '../components/ui/EmptyState.js'
import { RenderErrorBoundary } from '../components/ui/RenderErrorBoundary.js'
import { log } from '../lib/logger.js'
import { useContribution, type CallScreenProps } from '../shell/contributions.js'
import { useTheme } from '../theme/theme-provider.js'
import { endCall } from './end-call.js'

function CallNotAvailable({ deviceId, callId }: CallScreenProps): React.JSX.Element {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const hangUp = (): void => {
    log.info('ring', 'call closing: its screen is not available', { tags: { deviceId } })
    void endCall({ deviceId, callId, endSystemCall: true })
    if (router.canGoBack()) router.back()
    else router.replace('/')
  }
  return (
    <View style={[styles.root, { backgroundColor: colors.background }]}>
      <EmptyState tone="danger" title={t('v2.call.notOpenedTitle')} body={t('v2.call.notAvailable')} action={{ label: t('v2.call.hangUp'), onPress: hangUp, testID: 'call-hangup' }} />
    </View>
  )
}

export function CallPlace({ deviceId, callId }: CallScreenProps): React.JSX.Element {
  const { colors } = useTheme()
  const callScreen = useContribution('callScreen')
  const notAvailable = <CallNotAvailable deviceId={deviceId} callId={callId} />
  if (callScreen === null) return notAvailable
  const loading = (
    <View style={[styles.root, styles.loading, { backgroundColor: colors.background }]}>
      <ActivityIndicator color={colors.primary} />
    </View>
  )
  return (
    <RenderErrorBoundary fallback={notAvailable} onError={(error) => log.warn('ring', 'the call screen could not be drawn', { tags: { deviceId }, error: error.message })}>
      <Suspense fallback={loading}>
        {React.createElement(callScreen, { deviceId, callId })}
      </Suspense>
    </RenderErrorBoundary>
  )
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  loading: { alignItems: 'center', justifyContent: 'center' },
})
