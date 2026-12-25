/**
 * GlassActionBar — the viewer's ONE tonal action bar (planning#1197, planning#1219).
 *
 * One glass capsule, bare glyphs, even 44 pt segments, no disc per button: the bar of a camera
 * card in the Cameras list and the bar above the stream in the camera detail are this component.
 * An action that carries a `caption` (the quality tier word) is drawn as text inside its segment.
 * `trailing` is non-button content at the end of the pill (the status badges).
 *
 * Nested in a pressable card the caller's `onPress` receives the event and stops it there.
 */
import React from 'react'
import { StyleSheet, Text, View, type GestureResponderEvent, type ViewInstance } from 'react-native'

import type { LucideIcon } from '../../lib/icons.js'
import { useTheme } from '../../theme/theme-provider.js'
import { accentInk, GLASS_BAR, GLASS_BAR_COMPACT, glassBarSegment, RADIUS, SPACING, TYPOGRAPHY, withAlpha } from '../../theme/tokens.js'
import { GlassPressable } from './GlassButton.js'
import { GlassSurface } from './GlassSurface.js'

/** The dot on a narrowed glyph. */
const DOT_SIZE = 8
/** The word on a captioned segment. */
const CAPTION_FONT = GLASS_BAR.caption.font
/** Opacity of the wash behind an accent member (the live word): the group's own glass shows through. */
export const GLASS_ACCENT_ALPHA = 0.3

/**
 * How ONE member of a glass group wears its own colour (the LIVE word among the chip and the
 * transport): a translucent wash of the accent behind the accent as ink, never a solid disc, so
 * the member reads as part of the same glass instead of a sticker laid over it.
 */
export function glassAccentPaint(accent: string): { readonly wash: string; readonly ink: string } {
  return { wash: withAlpha(accent, GLASS_ACCENT_ALPHA), ink: accent }
}

export interface GlassActionBarItem {
  readonly id: string
  /** The glyph; absent on a word-only segment (`appearance: 'badge'`). */
  readonly icon?: LucideIcon
  /** Accessible name. */
  readonly label: string
  readonly onPress: (event: GestureResponderEvent) => void
  readonly active?: boolean
  /** The accent tone without the selected state: a text action that is a call to act (Retry). */
  readonly accent?: boolean
  readonly disabled?: boolean
  /** Spoken after the label (why a control is disabled). */
  readonly hint?: string
  /** Fill of the segment while `active` (default: the primary wash). */
  readonly activeTint?: string
  /** Glyph tone on that fill (default: the accent tone). */
  readonly activeInk?: string
  /** A control that opens a menu: the open state is announced. */
  readonly expanded?: boolean
  readonly testID?: string
  /** Receives the segment's box, for a menu that anchors to it. */
  readonly anchorRef?: React.Ref<ViewInstance>
  /** A dot on the glyph (a narrowed state). */
  readonly badge?: boolean
  readonly badgeTestID?: string
  /** A word drawn in the segment; with `appearance: 'badge'` it replaces the glyph. */
  readonly caption?: string
  readonly appearance?: 'icon' | 'pill' | 'badge'
  /** Replaces the glyph (a filled heart); the segment keeps its size and press. */
  readonly glyph?: React.ReactNode
}

/** A hairline between two sub-groups of one bar (`GLASS_BAR.divider`); never between neighbours of a kind. */
export interface GlassActionBarDivider {
  readonly id: string
  readonly divider: true
}

/** A word that is not a control (the range a zoom pair steps through): drawn as a caption between segments. */
export interface GlassActionBarReadout {
  readonly id: string
  readonly readout: string
  /** Accessible name. */
  readonly label: string
}

export type GlassActionBarEntry = GlassActionBarItem | GlassActionBarDivider | GlassActionBarReadout

function isDivider(entry: GlassActionBarEntry): entry is GlassActionBarDivider {
  return 'divider' in entry
}

function isReadout(entry: GlassActionBarEntry): entry is GlassActionBarReadout {
  return 'readout' in entry
}

/** How far a lit segment's wash reaches past the segment, per side. */
export interface SegmentWashReach {
  readonly left: number
  readonly right: number
}

/**
 * The wash of a lit segment fills the capsule up to its end: the row's side padding belongs to the end segment, or a lit
 * `⋯` reads as a disc inside a wider capsule. Zero between neighbours, beside `leading` / `trailing`, and in a flush bar.
 */
export function segmentWashReach(
  index: number,
  count: number,
  bar: { readonly leading: boolean; readonly trailing: boolean; readonly flush: boolean },
): SegmentWashReach {
  const pad = bar.flush ? 0 : GLASS_BAR.padX
  return {
    left: index === 0 && !bar.leading ? pad : 0,
    right: index === count - 1 && !bar.trailing ? pad : 0,
  }
}

export interface GlassActionBarProps {
  readonly items: readonly GlassActionBarEntry[]
  /** Non-button content before the segments (a status), inside the same pill. */
  readonly leading?: React.ReactNode
  /** Non-button content after the segments (status badges), inside the same pill. */
  readonly trailing?: React.ReactNode
  /** The side padding around `trailing`; default `SPACING.sm`. The camera header asks for `GLASS_BAR_BADGES.inset`. */
  readonly trailingInset?: number
  readonly testID?: string
  /**
   * `dense`: the segments are `height - 4` wide (36), the timeline's rows; the 44 pt hit stays
   * through slop. `compact`: the camera header's left pill (`GLASS_BAR_COMPACT`). Default: the 44 pt segment.
   */
  readonly segment?: 'default' | 'dense' | 'compact'
  /** The bar's height; default `GLASS_BAR.height`. Only a row that compacts to fit passes another. */
  readonly height?: number
  /** `bar` = the darker wash (a pill over video), `dense` = the wash under native glass (a pill under a fade). */
  readonly variant?: 'floating' | 'bar'
  readonly dense?: boolean
  /** No side padding: the end segments touch the pill's curve (icon-only header actions, no wider than the discs they replace). */
  readonly flush?: boolean
  /** The soft drop shadow under the group: only for a group over a flat page (the timeline's), never over video. */
  readonly shadow?: boolean
}

export function GlassActionBar({
  items,
  leading,
  trailing,
  trailingInset,
  testID,
  segment = 'default',
  height = GLASS_BAR.height,
  variant,
  dense,
  flush = false,
  shadow = false,
}: GlassActionBarProps): React.JSX.Element {
  const { colors, mode } = useTheme()
  const compact = segment === 'compact'
  const segmentWidth = compact ? GLASS_BAR_COMPACT.segment : glassBarSegment(height, segment === 'dense')
  const captionPad = compact ? { paddingHorizontal: GLASS_BAR_COMPACT.captionPadX } : null
  // A compact segment is 12 pt short of the 44 pt hit: slop reclaims 4 per side (the neighbour's reaches the rest).
  const slop = Math.max(compact ? 4 : 0, Math.ceil((GLASS_BAR.segment - height) / 2))
  // The pill's own box is the bar's height, stated on the OUTER box. Left to the content, the native
  // glass view (`flexGrow: 1`) grows to whatever height its parent offers: in the camera header that
  // was the 52 pt bar row, so the pill drew ~52 pt with its segments stuck to the top (planning#1294).
  const box = { height }
  const hasLeading = leading !== undefined && leading !== null
  const hasTrailing = trailing !== undefined && trailing !== null
  return (
    <GlassSurface shadow={shadow} variant={variant} dense={dense} style={box} contentStyle={[styles.row, box, flush ? styles.flush : null]} testID={testID}>
      {hasLeading ? <View style={styles.leading}>{leading}</View> : null}
      {items.map((item, index) => {
        if (isDivider(item)) {
          return <View key={item.id} style={[styles.divider, { backgroundColor: colors.border }]} />
        }
        if (isReadout(item)) {
          return (
            <Text
              key={item.id}
              accessibilityLabel={item.label}
              numberOfLines={1}
              style={[styles.caption, styles.readout, { color: colors.foreground }]}
            >
              {item.readout}
            </Text>
          )
        }
        const active = item.active === true
        const tone = active && item.activeInk !== undefined ? item.activeInk : active || item.accent === true ? accentInk(mode) : colors.foreground
        const wordOnly = item.appearance === 'badge' && item.caption !== undefined
        const Icon = item.icon
        const reach = segmentWashReach(index, items.length, { leading: hasLeading, trailing: hasTrailing, flush })
        return (
          <View key={item.id} ref={item.anchorRef} collapsable={false}>
            <GlassPressable
              label={item.label}
              selected={active}
              expanded={item.expanded}
              disabled={item.disabled === true}
              testID={item.testID}
              hitSlop={slop}
              hint={item.hint}
              style={[item.caption === undefined ? styles.segment : styles.captioned, { height }, item.caption === undefined ? { width: segmentWidth } : [{ minWidth: segmentWidth }, captionPad], item.disabled === true ? styles.disabled : null]}
              onPress={item.onPress}
            >
              {active ? (
                <View
                  testID={`segment-wash-${item.id}`}
                  pointerEvents="none"
                  style={[
                    styles.wash,
                    { left: -reach.left, right: -reach.right, backgroundColor: item.activeTint ?? withAlpha(colors.primary, 0.3) },
                  ]}
                />
              ) : null}
              {wordOnly ? null : (item.glyph ?? (Icon === undefined ? null : <Icon size={GLASS_BAR.glyph} color={tone} />))}
              {item.caption === undefined ? null : (
                <Text style={[styles.caption, { color: tone }]} numberOfLines={1}>
                  {item.caption}
                </Text>
              )}
              {item.badge === true ? (
                <View
                  testID={item.badgeTestID}
                  pointerEvents="none"
                  style={[styles.dot, { backgroundColor: accentInk(mode) }]}
                />
              ) : null}
            </GlassPressable>
          </View>
        )
      })}
      {hasTrailing ? (
        <View style={[styles.trailing, trailingInset === undefined ? null : { paddingHorizontal: trailingInset }]}>{trailing}</View>
      ) : null}
    </GlassSurface>
  )
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: GLASS_BAR.padX,
  },
  flush: { paddingHorizontal: 0 },
  wash: { position: 'absolute', top: 0, bottom: 0, borderRadius: RADIUS.pill },
  segment: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  captioned: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: GLASS_BAR.caption.gap,
    paddingHorizontal: GLASS_BAR.caption.padX,
  },
  disabled: { opacity: 0.4 },
  readout: { paddingHorizontal: GLASS_BAR.caption.padX, fontVariant: ['tabular-nums'] },
  caption: { fontSize: CAPTION_FONT, fontWeight: TYPOGRAPHY.weight.bold },
  divider: { width: StyleSheet.hairlineWidth, height: GLASS_BAR.divider.height, marginHorizontal: GLASS_BAR.divider.marginX },
  leading: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: GLASS_BAR.caption.padX },
  trailing: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: SPACING.sm },
  dot: { position: 'absolute', top: SPACING.sm, right: SPACING.sm, width: DOT_SIZE, height: DOT_SIZE, borderRadius: RADIUS.pill },
})
