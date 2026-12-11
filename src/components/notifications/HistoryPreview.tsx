/**
 * HistoryPreview — the leading visual of one History row (planning#1071).
 *
 * The delivery's image when it has one; otherwise the icon of its target, in
 * the same-sized frame. An artifact whose image cannot be drawn ("No image
 * right now") falls back the same way instead of showing a text placeholder.
 * A target that is not known (not the caller's, not loaded) is the Bell.
 */
import React from 'react'
import { View } from 'react-native'
import { Bell } from '../../lib/icons.js'
import { useTheme } from '../../theme/theme-provider.js'
import type { Target, TargetKind } from '../../data/notification-center.js'
import { HistoryThumb, useThumbFrame } from './HistoryThumb.js'
import { NotifierIcon } from './NotifierIcon.js'
import { bucketIconOf, resolveTargetVisual } from './history-target-visual.js'

const ICON_SIZE = 24

export interface HistoryPreviewProps {
  readonly artifactId: string | undefined
  readonly target: Target | undefined
  readonly kinds: readonly TargetKind[]
}

export function HistoryPreview({ artifactId, target, kinds }: HistoryPreviewProps) {
  const icon = <TargetGlyph target={target} kinds={kinds} />
  if (artifactId !== undefined) return <HistoryThumb artifactId={artifactId} fallback={icon} />
  return <IconFrame testID="history-target-icon">{icon}</IconFrame>
}

function IconFrame({ children, testID }: { readonly children: React.ReactNode; readonly testID: string }) {
  const frame = useThumbFrame()
  return (
    <View testID={testID} style={[frame, { alignItems: 'center', justifyContent: 'center' }]}>
      {children}
    </View>
  )
}

function TargetGlyph({ target, kinds }: { readonly target: Target | undefined; readonly kinds: readonly TargetKind[] }) {
  const { colors } = useTheme()
  const visual = resolveTargetVisual(target, kinds, target === undefined ? undefined : bucketIconOf(target))
  // A bucket icon id has no icon-set mapping yet (#1042): it reads as the Bell.
  if (visual.kind === 'brand') return <NotifierIcon kind={visual.targetKind} size={ICON_SIZE} />
  return (
    <View testID="history-target-bell">
      <Bell size={ICON_SIZE} color={colors.foregroundSubtle} />
    </View>
  )
}
