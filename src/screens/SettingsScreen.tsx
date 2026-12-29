/**
 * Settings tab — the VIEWER's own settings only (`settings/ViewingSegment.tsx`): stream
 * defaults, the timeline under it, the highlight and the camera list. What every app shares
 * (theme, language, updates, network, diagnostics, data) is the shell's General settings
 * (`GeneralSettingsScreen`), reached from the rail or the avatar sheet.
 *
 * `?show=live-protocol` scrolls to that row, once: a live picture that does not come links there.
 */
import { router, useLocalSearchParams } from 'expo-router'
import type { ScrollViewInstance, ViewInstance } from 'react-native'
import React, { useCallback, useEffect, useRef } from 'react'
import { View } from 'react-native'

import { KeyboardAwareScrollView } from '../components/ui/KeyboardInset.js'
import { LIVE_PROTOCOL_ROW } from '../live/LiveProtocolLink.js'
import { useTabScrollPadding } from '../navigation/bottom-nav-inset.js'
import { useTheme } from '../theme/theme-provider.js'
import { SCREEN_GUTTER, SPACING } from '../theme/tokens.js'
import { ViewingSegment } from './settings/ViewingSegment.js'

export function SettingsScreen() {
  const { colors } = useTheme()
  const bottomPadding = useTabScrollPadding(SPACING['3xl'])
  const { show } = useLocalSearchParams<{ show?: string }>()
  const scrollRef = useRef<ScrollViewInstance>(null)
  const contentRef = useRef<ViewInstance>(null)
  const liveProtocolRef = useRef<ViewInstance>(null)
  /** On a page that is not laid out yet nothing has a place, and its own layout calls again. */
  const showRow = useCallback((): void => {
    const content = contentRef.current
    if (show !== LIVE_PROTOCOL_ROW || content === null) return
    liveProtocolRef.current?.measureLayout(content, (_x, y, _width, height) => {
      if (height === 0) return
      scrollRef.current?.scrollTo({ y, animated: true })
      router.setParams({ show: undefined })
    })
  }, [show])
  useEffect(showRow, [showRow])
  return (
    <View style={{ flex: 1, backgroundColor: colors.background }} testID="settings-viewer">
      <KeyboardAwareScrollView
        ref={scrollRef}
        contentContainerStyle={{
          paddingHorizontal: SCREEN_GUTTER,
          paddingTop: SPACING.xl,
          paddingBottom: bottomPadding,
          gap: SPACING['2xl'],
        }}
      >
        <View ref={contentRef} onLayout={showRow} collapsable={false}>
          <ViewingSegment liveProtocolRef={liveProtocolRef} />
        </View>
      </KeyboardAwareScrollView>
    </View>
  )
}
