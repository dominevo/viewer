/**
 * MediaBrowseLayout — the frame of the three media sections: the top bar over
 * the page, the floating capsule over its foot.
 */
import React from 'react'
import { StyleSheet, View } from 'react-native'
import { Slot, usePathname } from 'expo-router'
import { useTranslation } from 'react-i18next'
import { useTheme } from '../theme/theme-provider.js'
import { MediaCapsule } from './components/MediaCapsule.js'
import { MediaTopBar } from './components/MediaTopBar.js'
import { activeMediaSection, MEDIA_SECTIONS } from './media-routes.js'

export function MediaBrowseLayout(): React.JSX.Element {
  const { colors } = useTheme()
  const { t } = useTranslation()
  const section = activeMediaSection(usePathname())
  const labelKey = MEDIA_SECTIONS.find((s) => s.id === section)?.labelKey ?? 'media.nav.home'
  return (
    <View style={[styles.page, { backgroundColor: colors.background }]}>
      <MediaTopBar title={t(labelKey)} />
      <View style={styles.body}>
        <Slot />
      </View>
      <MediaCapsule />
    </View>
  )
}

const styles = StyleSheet.create({
  page: { flex: 1 },
  body: { flex: 1 },
})
