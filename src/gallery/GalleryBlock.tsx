// i18n-ok-file: the block name is a layer name of the design file (`Component / Variant=…, State=…`), an identifier, not copy
import React, { Suspense } from 'react'
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { RenderErrorBoundary } from '../components/ui/RenderErrorBoundary.js'
import { useNewTry } from '../lib/lazy-block.js'
import { log } from '../lib/logger.js'
import { useTheme } from '../theme/theme-provider.js'
import { RADIUS, SPACING, TYPOGRAPHY } from '../theme/tokens.js'
import { figmaProps, galleryId, galleryName } from './gallery-naming.js'
import type { GalleryEntry } from './gallery-types.js'

/** In place of blocks that cannot be drawn: their app did not register them, or its code did not load. */
export function GalleryNotAvailable(): React.JSX.Element {
  const { t } = useTranslation()
  const { colors } = useTheme()
  return <Text style={[styles.name, { color: colors.foregroundMuted }]}>{t('v2.gallery.notAvailable')}</Text>
}

/**
 * One block: its name as visible text, the same name as `testID` / `nativeID`, then the component.
 * A block of another app loads its code when it is first drawn; one that fails takes only itself down.
 */
export function GalleryBlock({ entry }: { readonly entry: GalleryEntry }): React.JSX.Element {
  const { colors } = useTheme()
  const name = galleryName(entry.component, entry.variant, entry.state)
  const id = galleryId(name)
  useNewTry(entry.renew)
  return (
    <View testID={id} nativeID={id} {...figmaProps(name)} style={[styles.block, { borderColor: colors.borderSubtle, backgroundColor: colors.backgroundElevated }]}>
      <Text selectable style={[styles.name, { color: colors.foregroundMuted }]}>{name}</Text>
      <View style={styles.stage}>
        <RenderErrorBoundary fallback={<GalleryNotAvailable />} onError={(error) => log.warn('gallery', 'a block could not be drawn', { block: name, error: error.message })}>
          <Suspense fallback={<ActivityIndicator color={colors.primary} />}>{entry.render()}</Suspense>
        </RenderErrorBoundary>
      </View>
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
