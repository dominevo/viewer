/**
 * The device's tile as the hub draws it now (planning#1420): icon in the tile's tone, name, state line, the big button
 * and the other controls the tile carries. Drawn, never pressable: it says what the widgets, the Watch, a notification
 * and Control Center will show. Until the hub answers it is a placeholder, never an empty tile.
 */
import React from 'react'
import { StyleSheet, Text, View } from 'react-native'
import type { DeviceTile } from '@dominevo/types/client'

import { CatalogIcon } from '../components/CatalogIcon.js'
import { SkeletonBox } from '../components/ui/SkeletonBox.js'
import { toneColor } from '../hero/hero-view.js'
import { useTheme } from '../theme/theme-provider.js'
import { RADIUS, SPACING, TYPOGRAPHY } from '../theme/tokens.js'

const ICON_SIZE = 28
const BUTTON_HEIGHT = 34
const SKELETON_HEIGHT = 96
const BORDER = 1

export interface TilePreviewProps {
  /** `undefined`: the hub has not answered yet. */
  readonly tile: DeviceTile | null | undefined
  /** The name the page already has, used until the tile's own arrives. */
  readonly name: string
  /** The names of the other controls the tile shows, in order. */
  readonly others: readonly string[]
}

export function TilePreview({ tile, name, others }: TilePreviewProps): React.JSX.Element {
  const { colors } = useTheme()
  if (tile === undefined) {
    return (
      <View testID="tile-preview-pending">
        <SkeletonBox style={styles.skeleton} />
      </View>
    )
  }
  const buttonStyle = [styles.button, { backgroundColor: colors.surfaceHover }]
  const labelStyle = [styles.buttonLabel, { color: colors.foreground }]
  return (
    <View style={[styles.tile, { backgroundColor: colors.surface, borderColor: colors.border }]} pointerEvents="none" testID="tile-preview">
      <View style={styles.head}>
        <CatalogIcon iconKey={tile?.icon} size={ICON_SIZE} color={tile === null ? colors.foregroundMuted : toneColor(tile.tone, colors)} />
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
  buttons: { flexDirection: 'row', gap: SPACING.md },
  button: { flex: 1, height: BUTTON_HEIGHT, borderRadius: RADIUS.lg, alignItems: 'center', justifyContent: 'center', paddingHorizontal: SPACING.md },
  buttonLabel: { fontSize: TYPOGRAPHY.size.sm, fontWeight: TYPOGRAPHY.weight.medium },
})
