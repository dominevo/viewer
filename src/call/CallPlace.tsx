/**
 * The place of the answered doorbell call (planning#972, planning#909). The Shell owns the route and the system's side of
 * the call (`use-system-call.ts`), also while the screen loads; the screen, with the camera's picture and the talk, is
 * filled in by the app that has the cameras.
 *
 * With no screen yet, the page says so and hangs up. A screen that cannot be drawn ends the call by itself: the phone
 * may be locked, with nobody to press anything.
 */
import React, { Suspense, useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ActivityIndicator, Platform, StyleSheet, View } from 'react-native'

import { EmptyState, type EmptyStateProps } from '../components/ui/EmptyState.js'
import { RenderErrorBoundary } from '../components/ui/RenderErrorBoundary.js'
import { useNewTry } from '../lib/lazy-block.js'
import { log } from '../lib/logger.js'
import { useContribution } from '../shell/contributions.js'
import { useTheme } from '../theme/theme-provider.js'
import { leaveCallPage, useSystemCall, type SystemCallInput } from './use-system-call.js'

function CallMessage({ body, action }: Pick<EmptyStateProps, 'body' | 'action'>): React.JSX.Element {
  const { t } = useTranslation()
  const { colors } = useTheme()
  return (
    <View style={[styles.root, { backgroundColor: colors.background }]}>
      <EmptyState tone="danger" title={t('v2.call.notOpenedTitle')} body={body} action={action} />
    </View>
  )
}

/** Beside the screen, so it mounts with it and not before its code is there. */
function ScreenDrawn({ onDrawn }: { readonly onDrawn: () => void }): null {
  useEffect(onDrawn, [onDrawn])
  return null
}

function OneCall({ deviceId, callId }: SystemCallInput): React.JSX.Element {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const call = useSystemCall({ deviceId, callId })
  const [drawn, setDrawn] = useState(false)
  const { served } = call
  const onDrawn = useCallback(() => {
    setDrawn(true)
    served()
  }, [served])
  const callScreen = useContribution('callScreen')
  useNewTry(callScreen?.renew)
  if (callScreen === null) {
    return <CallMessage body={t('v2.call.notAvailable')} action={{ label: t('v2.call.hangUp'), onPress: () => call.close('hangup'), testID: 'call-hangup' }} />
  }
  const loading = (
    <View style={[styles.root, styles.loading, { backgroundColor: colors.background }]}>
      <ActivityIndicator color={colors.primary} />
    </View>
  )
  const failed = (
    <CallMessage
      body={t(Platform.OS === 'web' ? 'v2.call.notDrawnWeb' : 'v2.call.notDrawn')}
      action={{ label: t('v2.common.close'), onPress: leaveCallPage, testID: 'call-close' }}
    />
  )
  // A call whose sound is native goes on without its screen.
  const isHeardElsewhere = call.hearing.sound === 'native'
  const goesOn = (
    <CallMessage body={t('v2.call.notDrawnGoesOn')} action={{ label: t('v2.call.hangUp'), onPress: () => call.close('hangup'), testID: 'call-hangup' }} />
  )
  const onError = (error: Error): void => {
    log.warn('ring', 'the call screen could not be drawn', { tags: { deviceId }, error: error.message })
    if (!isHeardElsewhere) call.end('not-drawn')
  }
  return (
    <RenderErrorBoundary fallback={isHeardElsewhere ? goesOn : failed} onError={onError}>
      <Suspense fallback={loading}>
        {call.over && !drawn && !(call.hearing.sound === 'native' && call.hearing.status?.state === 'ended') ? loading : (
          <>
            {React.createElement(callScreen, { deviceId, callId, close: call.close, openCamera: call.openCamera, hearing: call.hearing })}
            <ScreenDrawn onDrawn={onDrawn} />
          </>
        )}
      </Suspense>
    </RenderErrorBoundary>
  )
}

export function CallPlace({ deviceId, callId }: SystemCallInput): React.JSX.Element {
  return <OneCall key={`${deviceId}/${callId ?? ''}`} deviceId={deviceId} callId={callId} />
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  loading: { alignItems: 'center', justifyContent: 'center' },
})
