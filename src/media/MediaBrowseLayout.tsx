/**
 * MediaBrowseLayout — the frame of the three media sections: the page under the shell's top
 * bar (which this DECLARES — title, Search, Settings), the floating capsule over its foot.
 */
import React, { useMemo } from 'react'
import { StyleSheet, View } from 'react-native'
import { Slot, useRouter, usePathname } from 'expo-router'
import { useTranslation } from 'react-i18next'
import { hapticTap } from '../lib/haptics.js'
import { Search, Settings } from '../lib/icons.js'
import { useShellHeader } from '../shell/use-shell-header.js'
import { useTheme } from '../theme/theme-provider.js'
import { MediaCapsule } from './components/MediaCapsule.js'
import { mediaRootActions } from './media-header.js'
import { activeMediaSection, MEDIA_SECTIONS } from './media-routes.js'

export function MediaBrowseLayout(): React.JSX.Element {
  const { colors } = useTheme()
  const { t } = useTranslation()
  const router = useRouter()
  const section = activeMediaSection(usePathname())
  const labelKey = MEDIA_SECTIONS.find((s) => s.id === section)?.labelKey ?? 'media.nav.home'
  const title = t(labelKey)
  const searchLabel = t('media.search.open')
  const settingsLabel = t('media.settings.title')
  const actions = useMemo(
    () =>
      mediaRootActions({
        searchLabel,
        settingsLabel,
        searchIcon: Search,
        settingsIcon: Settings,
        open: (href) => {
          hapticTap()
          router.push(href)
        },
      }),
    [searchLabel, settingsLabel, router],
  )
  useShellHeader({ title, actions })
  return (
    <View style={[styles.page, { backgroundColor: colors.background }]}>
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
