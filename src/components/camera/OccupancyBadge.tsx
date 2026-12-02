/**
 * OccupancyBadge — the live "who's in frame right now" overlay for the camera
 * player. Reads the hub's `zoneAnalytics` current occupancy snapshot and renders
 * one compact chip per detection class (taxonomy glyph + count), highest first.
 *
 * A trailing PARKED chip reports `stationaryCount` — every parked object the
 * snapshot reported, which is not the same number the `stationary` overlay layer
 * draws: that layer can only draw the ones whose bbox and frame dimensions
 * survived narrowing. The count was parsed and rendered by nothing, which read
 * as a design that existed; now it is the one place the whole parked set is
 * stated, whether or not it is drawable.
 *
 * Non-interactive; renders nothing until there is occupancy. LIVE only: the
 * snapshot is the current frame, so callers mount it at the live edge (a recorded
 * playhead needs durable per-timestamp history, which is a server follow-up).
 */
import React from 'react'
import { View, Text, StyleSheet } from 'react-native'
import { CircleParking } from '../../lib/icons.js'
import { useTheme } from '../../theme/theme-provider.js'
import { SPACING, RADIUS } from '../../theme/tokens.js'
import { useCurrentOccupancy } from '../../data/use-occupancy.js'
import { occupancyClassCounts, type OccupancyClassCount } from '../../data/occupancy.js'
import { useEventKindResolver } from '../../data/use-event-kind-resolver.js'
import { useKindPaint } from '../../../shared/palette.js'
import { occupancyChips, OCCUPANCY_CHIP_ROLES as ROLE } from '../../../shared/occupancy-chips.js'
import { useScaledPx, useStyleScaler } from './overlay/OverlayFrame.js'

interface OccupancyBadgeProps {
  readonly deviceId: number
  /** Mount + poll only while true (the caller gates this to the live edge). */
  readonly enabled: boolean
  /** Recorded playback: the tracks alive at the playback time. When given, the
   *  live snapshot is not polled and no parked chip is drawn (not stored). */
  readonly playbackCounts?: readonly OccupancyClassCount[]
}

/** Live occupancy strip. Empty (renders nothing) with no occupancy. */
export function OccupancyBadge({ deviceId, enabled, playbackCounts }: OccupancyBadgeProps) {
  const { colors } = useTheme()
  const sx = useStyleScaler()
  const px = useScaledPx()
  const resolver = useEventKindResolver([deviceId])
  const paint = useKindPaint()
  const { data: snapshot = null } = useCurrentOccupancy(deviceId, enabled && playbackCounts === undefined)
  const counts = playbackCounts ?? occupancyClassCounts(snapshot)
  const parked = playbackCounts === undefined ? (snapshot?.stationaryCount ?? 0) : 0
  // Answered = the stored range gave counts, or the hub returned a snapshot;
  // a null snapshot is unanswered / no capability and draws nothing when empty.
  const answered = playbackCounts !== undefined || snapshot !== null
  const chips = occupancyChips(counts, parked, answered)
  if (!enabled || chips.length === 0) return null

  const chipBackground = `${colors[ROLE.background]}CC`

  return (
    <View style={sx(styles.row)} pointerEvents="none">
      {chips.map((chip) => {
        if (chip.kind === 'class') {
          const Glyph = resolver.resolveIcon(chip.className)
          return (
            <View key={chip.className} style={[sx(styles.chip), { backgroundColor: chipBackground }]}>
              <Glyph size={px(13)} color={paint(chip.className)} />
              <Text style={[sx(styles.count), { color: colors[ROLE.count] }]}>{chip.count}</Text>
            </View>
          )
        }
        if (chip.kind === 'extra') {
          return (
            <View key="extra" style={[sx(styles.chip), { backgroundColor: chipBackground }]}>
              <Text style={[sx(styles.count), { color: colors[ROLE.extra] }]}>+{chip.count}</Text>
            </View>
          )
        }
        // The parked set, stated whether or not the overlay can draw it. Muted
        // steel, the same accent the parked boxes use in the embed.
        return (
          <View key="parked" style={[sx(styles.chip), { backgroundColor: chipBackground }]}>
            <CircleParking size={px(13)} color={colors[ROLE.parked]} />
            <Text style={[sx(styles.count), { color: colors[ROLE.parked] }]}>{chip.count}</Text>
          </View>
        )
      })}
    </View>
  )
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
    paddingHorizontal: SPACING.sm,
    paddingVertical: SPACING.xs,
    borderRadius: RADIUS.md,
  },
  count: { fontSize: 12, fontWeight: '700', fontVariant: ['tabular-nums'] },
})
