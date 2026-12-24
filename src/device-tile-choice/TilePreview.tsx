/**
 * The device's tile as the hub draws it now (planning#1420): icon in the tile's tone, name, state line, the big button
 * and the other controls the tile carries. Drawn, never pressable: it says what the widgets, the Watch, a notification
 * and Control Center will show. Until the hub answers it is a placeholder, never an empty tile; a read that failed
 * says so in a quiet line, never a placeholder that does not end.
 */
import React from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'

import { CatalogIcon } from '../components/CatalogIcon.js'
import { SkeletonBox } from '../components/ui/SkeletonBox.js'
import { tileTone } from '../hero/device-tone.js'
import { toneColor } from '../hero/hero-view.js'
import { useTheme } from '../theme/theme-provider.js'
import { RADIUS, SPACING, TYPOGRAPHY } from '../theme/tokens.js'
import type { TilePreviewRead } from './use-tile-choice.js'

const ICON_SIZE = 28
const BUTTON_HEIGHT = 34
const SKELETON_HEIGHT = 96
const BORDER = 1

export interface TilePreviewProps {
  readonly read: TilePreviewRead
  /** The name the page already has, used until the tile's own arrives. */
  readonly name: string
  /** The names of the other controls the tile shows, in order. */
  readonly others: readonly string[]
}

export function TilePreview({ read, name, others }: TilePreviewProps): React.JSX.Element {
  const { colors } = useTheme()
  const { t } = useTranslation()
  if (read.status === 'pending') {
    return (
      <View testID="tile-preview-pending">
        <SkeletonBox style={styles.skeleton} />
      </View>
    )
  }
  if (read.status === 'failed') {
    return (
      <Text style={[styles.failed, { color: colors.foregroundMuted }]} testID="tile-preview-failed">
        {t('v2.common.loadError')}
      </Text>
    )
  }
  const tile = read.tile
  const buttonStyle = [styles.button, { backgroundColor: colors.surfaceHover }]
  const labelStyle = [styles.buttonLabel, { color: colors.foreground }]
  return (
    <View style={[styles.tile, { backgroundColor: colors.surface, borderColor: colors.border }]} pointerEvents="none" testID="tile-preview">
      <View style={styles.head}>
        <CatalogIcon iconKey={tile?.icon} size={ICON_SIZE} color={tile === null ? colors.foregroundMuted : toneColor(tileTone(tile), colors)} />
        <View style={styles.texts}>
          <Text numberOfLines={1} style={[styles.name, { color: colors.foreground }]}>
            {tile?.name ?? name}
          </Text>
          {tile === null ? null : (
            <Text numberOfLines={1} style={[styles.state, { color: colors.foregroundMuted }]} testID="tile-preview-state">
              {tile.stateText.text}
            </Text>
          )}
        </View>
      </View>
      {tile !== null && tile.primary !== null ? (
        <View style={styles.buttons} testID="tile-preview-primary">
          <View style={buttonStyle}>
            <Text numberOfLines={1} style={labelStyle}>
              {tile.primary.label.text}
            </Text>
          </View>
        </View>
      ) : null}
      {others.length > 0 ? (
        <View style={styles.buttons} testID="tile-preview-others">
          {others.map((other) => (
            <View key={other} style={buttonStyle}>
              <Text numberOfLines={1} style={labelStyle}>
                {other}
              </Text>
            </View>
          ))}
        </View>
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  skeleton: { height: SKELETON_HEIGHT },
  tile: { borderWidth: BORDER, borderRadius: RADIUS.xl, padding: SPACING.lg, gap: SPACING.md },
  head: { flexDirection: 'row', alignItems: 'center', gap: SPACING.md },
  texts: { flex: 1, minWidth: 0 },
  name: { fontSize: TYPOGRAPHY.size.lg, fontWeight: TYPOGRAPHY.weight.bold },
  state: { fontSize: TYPOGRAPHY.size.sm },
  failed: { fontSize: TYPOGRAPHY.size.sm, lineHeight: 16, paddingHorizontal: SPACING.sm },
  buttons: { flexDirection: 'row', gap: SPACING.md },
  button: { flex: 1, height: BUTTON_HEIGHT, borderRadius: RADIUS.lg, alignItems: 'center', justifyContent: 'center', paddingHorizontal: SPACING.md },
  buttonLabel: { fontSize: TYPOGRAPHY.size.sm, fontWeight: TYPOGRAPHY.weight.medium },
})
