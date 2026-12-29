/**
 * DesignGalleryScreen — the viewer's shared components in their variants and states, drawn from static
 * samples (planning#1208). It exists so a designer can capture the component set into a design file: every
 * block carries its `Component / Variant=…, State=…` name as text, `testID` and `nativeID`.
 *
 * It never reaches a hub: it imports no connection, data or auth module and draws every component from the
 * fixtures in `entries/`. A coverage spec keeps that true and keeps every shared component in the page.
 */
import React from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { useTranslation } from 'react-i18next'
import { useTheme } from '../theme/theme-provider.js'
import { SCREEN_GUTTER, SPACING, TYPOGRAPHY } from '../theme/tokens.js'
import { KeyboardAwareScrollView } from '../components/ui/KeyboardInset.js'
import { SectionLabel } from '../components/ui/SectionLabel.js'
import { SegmentedControl } from '../components/ui/SegmentedControl.js'
import { GalleryBlock, GalleryGroup, GalleryNotAvailable } from './GalleryBlock.js'
import { groupByComponent } from './gallery-naming.js'
import { GalleryOpenProvider } from './gallery-open.js'
import { gallerySections } from './gallery-registry.js'
import { useContribution } from '../shell/contributions.js'
import { TokensBlocks } from './TokensBlocks.js'
import type { TFunction } from 'i18next'

function sectionTitle(t: TFunction, id: string): string {
  switch (id) {
    case 'actions': return t('v2.gallery.sectionActions')
    case 'rows': return t('v2.gallery.sectionRows')
    case 'data': return t('v2.gallery.sectionData')
    case 'sheets': return t('v2.gallery.sectionSheets')
    case 'tiles': return t('v2.gallery.sectionTiles')
    default: return t('v2.gallery.sectionPlayer')
  }
}

export function DesignGalleryScreen(): React.JSX.Element {
  const { t } = useTranslation()
  const { colors, mode, setPreference } = useTheme()
  const router = useRouter()
  const params = useLocalSearchParams<{ open?: string }>()
  const open = typeof params.open === 'string' ? params.open : null
  const sections = gallerySections(useContribution('playerSamples'))
  const blocks = sections.reduce((n, s) => n + s.entries.length, 0)

  return (
    <GalleryOpenProvider value={open}>
      <KeyboardAwareScrollView style={{ backgroundColor: colors.background }} contentContainerStyle={styles.page}>
        <View style={styles.header}>
          <Pressable accessibilityRole="button" accessibilityLabel={t('v2.gallery.back')} onPress={() => router.back()}>
            <Text style={[styles.back, { color: colors.primary }]}>{t('v2.gallery.back')}</Text>
          </Pressable>
          <Text accessibilityRole="header" style={[styles.title, { color: colors.foreground }]}>{t('v2.gallery.title')}</Text>
          <Text style={[styles.intro, { color: colors.foregroundMuted }]}>{t('v2.gallery.intro')}</Text>
          <Text style={[styles.intro, { color: colors.foregroundSubtle }]}>{t('v2.gallery.opensWith')}</Text>
          <Text style={[styles.intro, { color: colors.foregroundSubtle }]}>{t('v2.gallery.blockCount', { count: blocks })}</Text>
          <SegmentedControl
            options={[{ value: 'light', label: t('v2.gallery.themeLight') }, { value: 'dark', label: t('v2.gallery.themeDark') }]}
            value={mode}
            onChange={setPreference}
          />
        </View>
        {sections.map((section) => (
          <View key={section.id} style={styles.section}>
            <SectionLabel>{sectionTitle(t, section.id)}</SectionLabel>
            {section.incomplete === true ? <GalleryNotAvailable /> : null}
            {groupByComponent(section.entries).map((group) => (
              <GalleryGroup key={group.component} component={group.component}>
                {group.entries.map((entry) => (
                  <GalleryBlock key={`${entry.component}/${entry.variant}/${entry.state}`} entry={entry} />
                ))}
              </GalleryGroup>
            ))}
          </View>
        ))}
        <View style={styles.section}>
          <SectionLabel>{t('v2.gallery.sectionTokens')}</SectionLabel>
          <TokensBlocks mode={mode} />
        </View>
      </KeyboardAwareScrollView>
    </GalleryOpenProvider>
  )
}

const styles = StyleSheet.create({
  page: { paddingHorizontal: SCREEN_GUTTER, paddingTop: SPACING['2xl'], paddingBottom: SPACING['3xl'], gap: SPACING['2xl'], maxWidth: 960, width: '100%', alignSelf: 'center' },
  header: { gap: SPACING.md },
  back: { fontSize: TYPOGRAPHY.size.md, fontWeight: TYPOGRAPHY.weight.medium },
  title: { fontSize: TYPOGRAPHY.size.lg, fontWeight: TYPOGRAPHY.weight.bold },
  intro: { fontSize: TYPOGRAPHY.size.sm },
  section: { gap: SPACING.lg },
})
