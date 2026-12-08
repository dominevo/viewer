/**
 * DesktopAppView — a hub app framed by the desktop shell.
 *
 * The viewer runs inside the shell on its own origin, so the hub refuses an iframe. The shell instead
 * lays a view bound to the hub's session over the window; this component is the layout-sized
 * placeholder that view follows. It measures itself in window coordinates, asks the shell to open the
 * view on mount, moves it on every layout or window resize, and closes it on unmount. The view is a
 * native layer above the page, so a failure closes it and draws the message here instead.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { StyleSheet, View, type ViewInstance } from 'react-native'
import { useTranslation } from 'react-i18next'

import type { ShellAppViewApi, ShellOpenAppViewRequest } from '../auth/desktop-shell.js'
import { ConnectingIndicator } from '../components/ui/ConnectingIndicator.js'
import { EmptyState } from '../components/ui/EmptyState.js'
import { log } from '../lib/logger.js'
import { useTheme } from '../theme/theme-provider.js'
import { boundsFromMeasure, createAppViewSession, createPlacementDriver, OPENING, type AppViewPhase } from './desktop-app-view-model.js'

export interface DesktopAppViewProps {
  readonly api: ShellAppViewApi
  /** Everything but the bounds: the component measures those. */
  readonly request: Omit<ShellOpenAppViewRequest, 'bounds'>
  readonly title: string
  /** A handoff is single-use: retry mints a fresh one and remounts this view. */
  readonly onRetry: () => void
  /** The app page finished loading in the shell's view. */
  readonly onLoaded?: () => void
}

export function DesktopAppView({ api, request, title, onRetry, onLoaded }: DesktopAppViewProps): React.JSX.Element {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const placeholder = useRef<ViewInstance>(null)
  const requestRef = useRef(request)
  requestRef.current = request
  const [phase, setPhase] = useState<AppViewPhase>(OPENING)

  const failed = phase.phase === 'failed'
  const failedRef = useRef(failed)
  failedRef.current = failed

  // One driver per mount; a measurement that answers after unmount reaches a disposed driver and does nothing.
  const driver = useMemo(
    () =>
      createPlacementDriver(
        () => createAppViewSession(api, setPhase, { info: (message, data) => log.info('apps', message, data) }),
        () => requestRef.current,
      ),
    [api],
  )

  const measure = useCallback((): void => {
    const node = placeholder.current
    if (node === null || failedRef.current) return
    node.measureInWindow((x, y, width, height) => {
      const bounds = boundsFromMeasure(x, y, width, height)
      if (bounds !== null) driver.measured(bounds)
    })
  }, [driver])

  // The view follows the window and the page body as well as the placeholder: a sibling resizing can move it
  // without a layout of ours.
  useEffect(() => {
    if (typeof window === 'undefined') return undefined
    window.addEventListener('resize', measure)
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure)
    observer?.observe(document.body)
    return () => {
      window.removeEventListener('resize', measure)
      observer?.disconnect()
    }
  }, [measure])

  useEffect(() => () => driver.dispose(), [driver])

  const onLoadedRef = useRef(onLoaded)
  onLoadedRef.current = onLoaded
  const loadedNow = phase.phase === 'loaded'
  useEffect(() => {
    if (loadedNow) onLoadedRef.current?.()
  }, [loadedNow])

  // A failed view is closed so the message is not hidden under it.
  useEffect(() => {
    if (failed) driver.dispose()
  }, [failed, driver])

  if (phase.phase === 'failed') {
    return (
      <View style={styles.fill} testID="desktop-app-view-failed">
        <EmptyState
          tone="danger"
          title={t('v2.apps.openFailed', { name: title })}
          body={t(phase.messageKey)}
          action={{ label: t('v2.apps.reload'), onPress: onRetry }}
        />
      </View>
    )
  }

  return (
    <View
      ref={placeholder}
      onLayout={measure}
      style={[styles.fill, { backgroundColor: colors.background }]}
      testID="desktop-app-view"
    >
      {phase.phase === 'loaded' ? null : <ConnectingIndicator visible label={t('v2.apps.opening', { name: title })} dotColor={colors.primary} />}
    </View>
  )
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
})
