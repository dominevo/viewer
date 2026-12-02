/**
 * MediaSettingsScreen — the media surface's own settings. Only what works: the
 * next-episode autoplay of the player. A preference lives on this device and
 * applies at once (a display preference, not a hub setting, so there is no
 * Save / Discard).
 */
import React, { useEffect } from 'react'
import { ScrollView, StyleSheet, View } from 'react-native'
import { useRouter } from 'expo-router'
import { useTranslation } from 'react-i18next'
import { ScreenHeader } from '../components/ScreenHeader.js'
import { Section } from '../components/ui/Section.js'
import { ToggleRow } from '../components/ui/ToggleRow.js'
import { useTheme } from '../theme/theme-provider.js'
import { SCREEN_GUTTER, SPACING } from '../theme/tokens.js'
import { useMediaPrefsStore } from './media-prefs-store.js'

export function MediaSettingsScreen(): React.JSX.Element {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const router = useRouter()
  const autoplayNext = useMediaPrefsStore((s) => s.autoplayNext)
  const setAutoplayNext = useMediaPrefsStore((s) => s.setAutoplayNext)
  const hydrate = useMediaPrefsStore((s) => s.hydrate)
  useEffect(() => {
    void hydrate()
  }, [hydrate])
  return (
    <View style={[styles.page, { backgroundColor: colors.background }]}>
      <ScreenHeader title={t('media.settings.title')} onBack={() => router.back()} />
      <ScrollView contentContainerStyle={styles.content}>
        {/* save-discard: a device display preference, applies at once and is not a hub setting */}
        <Section title={t('media.settings.playback')}>
          <ToggleRow
            label={t('media.settings.autoplayNext')}
            description={t('media.settings.autoplayNextHint')}
            value={autoplayNext}
            onValueChange={setAutoplayNext}
            last
          />
        </Section>
      </ScrollView>
    </View>
  )
}

const styles = StyleSheet.create({
  page: { flex: 1 },
  content: { padding: SCREEN_GUTTER, gap: SPACING.xl },
})
