/**
 * DataListRow — one compact row of a {@link DataList}: a fixed-size thumbnail (raster or SVG image, fitted whole, or glyph, with a
 * placeholder when there is none or it fails), a title and subtitle, trailing values and a status
 * dot or glyph. Presentational: the plugin decides what each slot says.
 */
import React, { memo, useState } from 'react'
// ui-check-ok: the row's one instant control is the bare switch beside the title (ToggleRow is a whole row); the 44 px hit area is the wrapping Pressable (minWidth and height ROW_CONTROL_HIT), not the 31 px native switch
import { Platform, Pressable, StyleSheet, Switch, Text, View, useWindowDimensions } from 'react-native'

import { CatalogIcon } from '../CatalogIcon.js'
import { ImageOff } from '../../lib/icons.js'
import { hapticAction, hapticTap } from '../../lib/haptics.js'
import { kitIconFor } from '../../plugins/kit-shell.js'
import { useTheme } from '../../theme/theme-provider.js'
import { RADIUS, SPACING, TABULAR, TYPOGRAPHY, type ColorTokens } from '../../theme/tokens.js'
import { rowBadges } from './data-list-table-model.js'
import { switchWebPaint } from './switch-paint.js'
import { ThumbnailImage } from './ThumbnailImage.js'
import { SwipeRow } from './SwipeRow.js'
import { swipeAccessibility, swipeOffered } from './swipe-row-model.js'
import { TickBox } from './TickBox.js'
import { DataListRowMenu, ROW_CONTROL_HIT, type DataListMenuItem } from './DataListRowMenu.js'

export type DataListStatusTone = 'success' | 'warning' | 'danger' | 'info' | 'neutral'

export interface DataListThumbnail {
  /** An image address; a failed load falls back to the glyph, then the placeholder. */
  readonly uri?: string
  /** Request headers for `uri` (the hub credential, see `useAuthHeaders`). */
  readonly headers?: Record<string, string>
  /**
   * Host API 6: `image/svg+xml` when the address has no `.svg` extension. An SVG (addon logos mostly are)
   * is drawn on iOS / Android too, with `headers`; raster and SVG are both fitted whole, never cropped.
   */
  readonly mediaType?: string
  /** An icon-catalog key drawn when there is no image. */
  readonly glyph?: string
}

export interface DataListRowControl {
  readonly kind: 'switch'
  readonly value: boolean
  /** Spoken name of the switch ("Rule on"). */
  readonly label: string
  readonly disabled?: boolean
  readonly onChange: (next: boolean) => void
}

export interface DataListRowBadge {
  readonly label: string
  readonly tone?: DataListStatusTone
  /** A `KitIconName`. */
  readonly icon?: string
  /** Drawn quieter (a target the caller opted out of). */
  readonly muted?: boolean
}

/**
 * The row in a list that is choosing (host API 33).
 *
 * - `shown`: the leading box is drawn and a press on the row calls `onToggle`, never `onPress`; with `disabled` it does nothing.
 * - not `shown` but `disabled`: the list is choosing and this row takes no part: no box, inert.
 * - not `shown`: as without the prop.
 *
 * In the first two `menu`, `control`, `trailing` and the swipe are not offered; `values` and `badges` stay.
 */
export interface DataListRowSelection {
  readonly shown: boolean
  readonly checked: boolean
  readonly disabled?: boolean
  readonly onToggle: () => void
}

export interface DataListRowProps {
  readonly title: string
  readonly subtitle?: string
  readonly thumbnail?: DataListThumbnail
  /** Trailing values, stacked: the first reads strongest. */
  readonly values?: readonly string[]
  /** Anything else after the values (a chip, a chevron). */
  readonly trailing?: React.ReactNode
  readonly status?: DataListStatusTone
  /** An icon-catalog key drawn in the status colour instead of a dot. */
  readonly statusGlyph?: string
  /** Spoken for the status, which has no text of its own. */
  readonly statusLabel?: string
  readonly onPress?: () => void
  readonly testID?: string
  /** Lines the title may take (a name wraps to two on the phone); default 1. */
  readonly titleLines?: 1 | 2
  /** One instant control; its press never reaches `onPress`. */
  readonly control?: DataListRowControl
  /** Small chips on the second line, at most three, then "+N". */
  readonly badges?: readonly DataListRowBadge[]
  /** The `⋯` menu; absent = no trigger. */
  readonly menu?: readonly DataListMenuItem[]
  /** Drawn at reduced emphasis (a rule that is off). */
  readonly dimmed?: boolean
  /** Host API 33: the row in a list that is choosing. */
  readonly selection?: DataListRowSelection
  /** Host API 33: one or two actions a swipe to the left reveals, and a screen reader offers; in a menu where there is no swipe and no `menu`. Give the row the item's id as `key`. */
  readonly swipeActions?: readonly DataListMenuItem[]
}

export const DATA_LIST_THUMB_SIZE = 44

export function statusColor(colors: ColorTokens, tone: DataListStatusTone): string {
  return tone === 'neutral' ? colors.foregroundSubtle : colors[tone]
}

export const DataListRow = memo(function DataListRow({
  title,
  subtitle,
  thumbnail,
  values,
  trailing,
  status,
  statusGlyph,
  statusLabel,
  onPress,
  testID,
  titleLines = 1,
  control,
  badges,
  menu,
  dimmed = false,
  selection,
  swipeActions,
}: DataListRowProps): React.JSX.Element {
  const { colors } = useTheme()
  const { width: windowWidth } = useWindowDimensions()
  const [failedUri, setFailedUri] = useState<string | null>(null)
  const showImage = thumbnail?.uri !== undefined && thumbnail.uri !== failedUri
  const tone = status === undefined ? null : statusColor(colors, status)
  const a11y = [title, subtitle, ...(values ?? []), statusLabel].filter((s): s is string => s !== undefined && s !== '').join(', ')
  const box = selection?.shown === true ? selection : null
  const inert = selection?.disabled === true
  const choosing = box !== null || inert
  const press = !choosing ? onPress : box === null || inert ? undefined : () => {
    hapticTap()
    box.onToggle()
  }
  const swiped = swipeActions !== undefined && swipeActions.length > 0 ? swipeActions : undefined
  const rowMenu = menu ?? (swiped !== undefined && !swipeOffered(Platform.OS, windowWidth) ? swiped : undefined)
  const look = [styles.row, dimmed || inert ? styles.dimmed : null]
  const spoken = { accessibilityLabel: a11y, ...(swiped === undefined || choosing ? {} : swipeAccessibility(swiped)) }
  const content = (
    <>
      {box === null ? null : <TickBox checked={box.checked} {...(testID === undefined ? {} : { testID: `${testID}-box` })} />}
      {thumbnail !== undefined ? (
        <View style={[styles.thumb, { backgroundColor: colors.backgroundElevated }]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          {showImage ? (
            <ThumbnailImage
              uri={thumbnail.uri}
              {...(thumbnail.headers !== undefined ? { headers: thumbnail.headers } : {})}
              {...(thumbnail.mediaType !== undefined ? { mediaType: thumbnail.mediaType } : {})}
              size={DATA_LIST_THUMB_SIZE}
              style={styles.thumbImage}
              onError={() => {
                setFailedUri(thumbnail.uri ?? null)
              }}
            />
          ) : thumbnail.glyph !== undefined ? (
            <CatalogIcon iconKey={thumbnail.glyph} size={22} color={colors.foregroundMuted} />
          ) : (
            <ImageOff size={18} color={colors.foregroundDisabled} />
          )}
        </View>
      ) : null}
      <View style={styles.texts}>
        <Text numberOfLines={titleLines} style={[styles.title, { color: colors.foreground }]}>
          {title}
        </Text>
        {subtitle !== undefined && subtitle !== '' ? (
          <Text numberOfLines={1} style={[styles.subtitle, { color: colors.foregroundMuted }]}>
            {subtitle}
          </Text>
        ) : null}
        {badges !== undefined && badges.length > 0 ? <BadgeLine badges={badges} /> : null}
      </View>
      {values !== undefined && values.length > 0 ? (
        <View style={styles.values}>
          {values.map((value, index) => (
            <Text
              key={`${String(index)}:${value}`}
              numberOfLines={1}
              style={[index === 0 ? styles.valueMain : styles.valueExtra, TABULAR, { color: index === 0 ? colors.foreground : colors.foregroundMuted }]}
            >
              {value}
            </Text>
          ))}
        </View>
      ) : null}
      {choosing ? null : trailing}
      {choosing || control === undefined ? null : <RowSwitch control={control} />}
      {choosing || rowMenu === undefined || rowMenu.length === 0 ? null : <DataListRowMenu items={rowMenu} testID={testID === undefined ? undefined : `${testID}-menu`} />}
      {tone !== null ? (
        statusGlyph !== undefined ? (
          <CatalogIcon iconKey={statusGlyph} size={16} color={tone} />
        ) : (
          <View style={[styles.dot, { backgroundColor: tone }]} />
        )
      ) : null}
    </>
  )
  // A row with nothing to press is not a disabled button: on the web `disabled` would count for every control inside it.
  const row = press === undefined && !choosing ? (
    <View testID={testID} accessible accessibilityRole="text" {...spoken} style={[look, { backgroundColor: colors.surface }]}>
      {content}
    </View>
  ) : (
    <Pressable
      testID={testID}
      onPress={press}
      disabled={press === undefined}
      accessibilityRole={box !== null ? 'checkbox' : press === undefined ? 'text' : 'button'}
      {...spoken}
      {...(choosing ? { accessibilityState: { disabled: inert, ...(box === null ? {} : { checked: box.checked }) }, 'aria-disabled': inert } : {})}
      {...(box === null ? {} : { 'aria-checked': box.checked })}
      style={({ pressed }) => [look, { backgroundColor: pressed ? colors.surfaceHover : colors.surface }]}
    >
      {content}
    </Pressable>
  )
  if (swiped === undefined) return row
  return (
    <SwipeRow actions={swiped} enabled={!choosing} {...(testID === undefined ? {} : { testID: `${testID}-swipe` })}>
      {row}
    </SwipeRow>
  )
})

function BadgeLine({ badges }: { readonly badges: readonly DataListRowBadge[] }): React.JSX.Element {
  const { colors } = useTheme()
  const { shown, more } = rowBadges(badges)
  return (
    <View style={styles.badges}>
      {shown.map((badge, i) => {
        const ink = badge.tone === undefined ? colors.foregroundMuted : statusColor(colors, badge.tone)
        const Glyph = badge.icon === undefined ? null : kitIconFor(badge.icon)
        return (
          <View key={`${String(i)}:${badge.label}`} style={[styles.badge, { backgroundColor: colors.backgroundElevated }, badge.muted === true ? styles.dimmed : null]}>
            {Glyph === null ? null : <Glyph size={12} color={ink} />}
            <Text numberOfLines={1} style={[styles.badgeText, { color: ink }]}>
              {badge.label}
            </Text>
          </View>
        )
      })}
      {more > 0 ? <Text style={[styles.badgeText, { color: colors.foregroundMuted }]}>{`+${String(more)}`}</Text> : null}
    </View>
  )
}

/** The row's one instant control. A Pressable of its own: the press stops here and never reaches the row. */
function RowSwitch({ control }: { readonly control: DataListRowControl }): React.JSX.Element {
  const { colors } = useTheme()
  return (
    <Pressable
      accessibilityRole="switch"
      accessibilityLabel={control.label}
      accessibilityState={{ checked: control.value, disabled: control.disabled === true }}
      disabled={control.disabled === true}
      onPress={() => {
        hapticAction()
        control.onChange(!control.value)
      }}
      style={styles.control}
    >
      <Switch
        value={control.value}
        disabled={control.disabled === true}
        pointerEvents="none"
        trackColor={{ false: colors.border, true: colors.primary }}
        accessible={false}
        {...switchWebPaint(colors, Platform.OS, control.disabled === true)}
      />
    </Pressable>
  )
}

const styles = StyleSheet.create({
  dimmed: { opacity: 0.55 },
  control: { minWidth: ROW_CONTROL_HIT, height: ROW_CONTROL_HIT, alignItems: 'center', justifyContent: 'center' },
  badges: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm, flexWrap: 'wrap' },
  badge: { flexDirection: 'row', alignItems: 'center', gap: SPACING.xs, paddingHorizontal: SPACING.sm, paddingVertical: SPACING.xs, borderRadius: RADIUS.pill, maxWidth: '100%' },
  badgeText: { fontSize: TYPOGRAPHY.size.sm },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.lg,
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.md,
    borderRadius: RADIUS.lg,
    minHeight: 52,
  },
  thumb: {
    width: DATA_LIST_THUMB_SIZE,
    height: DATA_LIST_THUMB_SIZE,
    borderRadius: RADIUS.md,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  thumbImage: { width: DATA_LIST_THUMB_SIZE, height: DATA_LIST_THUMB_SIZE },
  texts: { flex: 1, minWidth: 0, gap: SPACING.xs },
  title: { fontSize: TYPOGRAPHY.size.md, fontWeight: TYPOGRAPHY.weight.medium },
  subtitle: { fontSize: TYPOGRAPHY.size.sm, fontWeight: TYPOGRAPHY.weight.regular },
  values: { alignItems: 'flex-end', gap: SPACING.xs, flexShrink: 0 },
  valueMain: { fontSize: TYPOGRAPHY.size.md, fontWeight: TYPOGRAPHY.weight.medium },
  valueExtra: { fontSize: TYPOGRAPHY.size.sm, fontWeight: TYPOGRAPHY.weight.regular },
  dot: { width: 10, height: 10, borderRadius: RADIUS.pill },
})
