/**
 * MediaSettingsScreen — the media surface's own settings. Only what works: the
 * next-episode autoplay of the player, "Still watching?" and the languages. A preference lives on this device and
 * applies at once (a display preference, not a hub setting, so there is no
 * Save / Discard).
 */
import React, { useEffect, useMemo } from 'react'
import { ScrollView, StyleSheet, View } from 'react-native'
import { useRouter } from 'expo-router'
import { useTranslation } from 'react-i18next'
import { ScreenHeader } from '../components/ScreenHeader.js'
import { Section } from '../components/ui/Section.js'
import { SelectRow, type SelectOption } from '../components/ui/SelectRow.js'
import { ToggleRow } from '../components/ui/ToggleRow.js'
import { useTheme } from '../theme/theme-provider.js'
import { SCREEN_GUTTER, SPACING } from '../theme/tokens.js'
import { useMediaPrefsStore } from './media-prefs-store.js'
import { STILL_WATCHING_OPTIONS } from './media-next-episode.js'
import { languageName, PREFERRED_LANGUAGES } from './media-tracks.js'

export function MediaSettingsScreen(): React.JSX.Element {
  const { t, i18n } = useTranslation()
  const { colors } = useTheme()
  const router = useRouter()
  const autoplayNext = useMediaPrefsStore((s) => s.autoplayNext)
  const setAutoplayNext = useMediaPrefsStore((s) => s.setAutoplayNext)
  const audioLanguage = useMediaPrefsStore((s) => s.audioLanguage)
  const subtitleLanguage = useMediaPrefsStore((s) => s.subtitleLanguage)
  const setAudioLanguage = useMediaPrefsStore((s) => s.setAudioLanguage)
  const setSubtitleLanguage = useMediaPrefsStore((s) => s.setSubtitleLanguage)
  const stillWatching = useMediaPrefsStore((s) => s.stillWatching)
  const stillWatchingAfter = useMediaPrefsStore((s) => s.stillWatchingAfter)
  const setStillWatching = useMediaPrefsStore((s) => s.setStillWatching)
  const setStillWatchingAfter = useMediaPrefsStore((s) => s.setStillWatchingAfter)
  const hydrate = useMediaPrefsStore((s) => s.hydrate)
  const afterOptions = useMemo<readonly SelectOption<number>[]>(
    () => STILL_WATCHING_OPTIONS.map((count) => ({ value: count, label: t('media.settings.afterEpisodes', { count }) })),
    [t],
  )
  const languageOptions = useMemo<readonly SelectOption<string>[]>(
    () => [
      { value: '', label: t('media.settings.noPreference') },
      ...PREFERRED_LANGUAGES.map((code) => ({ value: code, label: languageName(code, i18n.language) ?? code })),
    ],
    [t, i18n.language],
  )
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
          />
          <ToggleRow
            label={t('media.settings.stillWatching')}
            description={t('media.settings.stillWatchingHint')}
            value={stillWatching}
            onValueChange={setStillWatching}
          />
          {stillWatching ? (
            <SelectRow label={t('media.settings.stillWatchingAfter')} options={afterOptions} value={stillWatchingAfter} onChange={setStillWatchingAfter} />
          ) : null}
          <SelectRow label={t('media.settings.audioLanguage')} options={languageOptions} value={audioLanguage} onChange={setAudioLanguage} />
          <SelectRow
            label={t('media.settings.subtitleLanguage')}
            options={languageOptions}
            value={subtitleLanguage}
            onChange={setSubtitleLanguage}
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
