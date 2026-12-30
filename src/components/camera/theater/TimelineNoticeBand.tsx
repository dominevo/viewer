/**
 * TimelineNoticeBand: one sentence about the picture, in the chrome stack under the playback bar. For what is no
 * failure to load and cannot be tried again by hand: it has no action. Same hairline and scale as the fault band.
 */
import React from 'react'
import { StyleSheet, Text, View } from 'react-native'

import { useTheme } from '../../../theme/theme-provider.js'
import type { ColorTokens } from '../../../theme/tokens.js'
import type { LucideIcon } from '../../../lib/icons.js'
import { useTimelineScale } from './TimelineScaleProvider.js'

export interface TimelineNoticeBandProps {
  readonly icon: LucideIcon
  readonly tone: Extract<keyof ColorTokens, 'danger' | 'warning' | 'foregroundMuted'>
  readonly title: string
  /** More of it, up to three lines. */
  readonly detail?: string
}

export function TimelineNoticeBand({ icon: Icon, tone, title, detail }: TimelineNoticeBandProps): React.JSX.Element {
  const { colors } = useTheme()
  const ui = useTimelineScale()
  return (
    <View
      style={[styles.container, { backgroundColor: colors.background, borderBottomColor: colors.border }]}
      accessibilityRole="alert"
      // One label: a screen reader that announced only the title would leave out what the detail measures.
      accessibilityLabel={detail === undefined ? title : `${title} — ${detail}`}
    >
      <View style={[styles.row, { paddingHorizontal: ui.space.md, paddingVertical: ui.space.sm, gap: ui.space.sm }]}>
        <Icon size={ui.icon.sm} color={colors[tone]} />
        <View style={styles.text}>
          <Text style={[styles.title, { color: colors.foreground, fontSize: ui.font.xs }]}>{title}</Text>
          {detail === undefined ? null : (
            <Text numberOfLines={3} style={[styles.detail, { color: colors.foregroundMuted, fontSize: ui.font.xs }]}>
              {detail}
            </Text>
          )}
        </View>
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  container: {
    borderBottomWidth: 1,
    // Below the fault band (10) and the playback bar's dropdown (15), above the body. The notices are siblings in one
    // column and never cover each other.
    zIndex: 9,
    elevation: 9,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
  },
  text: {
    flex: 1,
  },
  title: {
    fontWeight: '700',
  },
  detail: {
    fontWeight: '500',
  },
})
