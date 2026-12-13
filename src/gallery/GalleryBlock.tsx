// i18n-ok-file: the block name is a layer name of the design file (`Component / Variant=…, State=…`), an identifier, not copy
import React from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { useTheme } from '../theme/theme-provider.js'
import { RADIUS, SPACING, TYPOGRAPHY } from '../theme/tokens.js'
import { figmaProps, galleryId, galleryName } from './gallery-naming.js'
import type { GalleryEntry } from './gallery-types.js'

/** One block: its name as visible text, the same name as `testID` / `nativeID`, then the component. */
export function GalleryBlock({ entry }: { readonly entry: GalleryEntry }): React.JSX.Element {
  const { colors } = useTheme()
  const name = galleryName(entry.component, entry.variant, entry.state)
  const id = galleryId(name)
  return (
    <View testID={id} nativeID={id} {...figmaProps(name)} style={[styles.block, { borderColor: colors.borderSubtle, backgroundColor: colors.backgroundElevated }]}>
      <Text selectable style={[styles.name, { color: colors.foregroundMuted }]}>{name}</Text>
      <View style={styles.stage}>{entry.render()}</View>
    </View>
  )
}

/** The frame of one component: its variants together, named for the design file by the component alone. */
export function GalleryGroup({ component, children }: { readonly component: string; readonly children: React.ReactNode }): React.JSX.Element {
  return <View {...figmaProps(component)} style={styles.group}>{children}</View>
}

const styles = StyleSheet.create({
  block: { borderWidth: StyleSheet.hairlineWidth, borderRadius: RADIUS.lg, padding: SPACING.lg, gap: SPACING.md },
  name: { fontSize: TYPOGRAPHY.size.xs, fontWeight: TYPOGRAPHY.weight.medium },
  group: { gap: SPACING.lg },
  stage: { gap: SPACING.md },
})
