/**
 * The "App shortcuts" section of Settings -> Widgets (planning#1824): what the two gallery widgets look like with the
 * apps of this server, "Shortcut" with the first app and "My apps" with the first four, in the tones the widget gives
 * them. A preview only: the app is chosen on the widget itself (Edit Widget), so nothing here is pressed.
 */
import React from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'

import { AppIconView } from '../../apps/AppIconView.js'
import { appShortcutTone } from '../../apps/app-shortcut-tones.js'
import type { ShellApp } from '../../apps/shell-model.js'
import { useShellApps } from '../../apps/use-shell.js'
import { Section } from '../../components/ui/Section.js'
import { Star } from '../../lib/icons.js'
import { useTheme } from '../../theme/theme-provider.js'
import { RADIUS, SPACING, TYPOGRAPHY, type ColorTokens } from '../../theme/tokens.js'

const SMALL_TILE = 56
const ROW_TILE = 52
/** An app's own image stands on a neutral tile, at the share the app menu gives it (`ShellAppTile`). */
const IMAGE_SHARE = 24 / 34
const GLYPH_SHARE = 0.48
/** The places of "My apps". */
const PLACES = 4

function tonePair(colors: ColorTokens, appId: string): { readonly fill: string; readonly on: string } {
  const tone = appShortcutTone(appId)
  return { fill: colors[`${tone}Fill`], on: colors[`${tone}On`] }
}

function Tile({ app, side }: { readonly app: ShellApp; readonly side: number }): React.JSX.Element {
  const { colors } = useTheme()
  const pair = tonePair(colors, app.id)
  const image = app.icon.kind === 'image'
  return (
    <View style={[styles.tile, { width: side, height: side, backgroundColor: image ? colors.surfaceHover : pair.fill }]}>
      <AppIconView icon={app.icon} addonId={app.addonId} size={Math.round(side * (image ? IMAGE_SHARE : GLYPH_SHARE))} color={pair.on} />
    </View>
  )
}

export function AppShortcutSection(): React.JSX.Element {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const shell = useShellApps()
  const apps = shell.allApps.slice(0, PLACES)
  const first = apps[0]
  return (
    <>
      <Section title={t('v2.widgets.shortcut.section')} testID="widgets-app-shortcuts">
        {first === undefined ? (
          // An unanswered list is unknown, not "no apps": nothing is claimed about what the widget would show.
          <Text style={[styles.unknown, { color: colors.foregroundMuted }]} testID="app-shortcut-unknown">
            {t('v2.widgets.shortcut.unknown')}
          </Text>
        ) : (
          <View style={styles.stage}>
            <View style={[styles.small, { backgroundColor: colors.surface, borderColor: colors.borderSubtle }]} testID="app-shortcut-preview-small">
              <Tile app={first} side={SMALL_TILE} />
              <View>
                <Text style={[styles.name, { color: colors.foreground }]} numberOfLines={1}>
                  {first.label}
                </Text>
                <Text style={[styles.line, { color: colors.foregroundMuted }]} numberOfLines={1}>
                  {t('v2.widgets.shortcut.open')}
                </Text>
              </View>
            </View>
            <View style={[styles.medium, { backgroundColor: colors.surface, borderColor: colors.borderSubtle }]} testID="app-shortcut-preview-medium">
              <View style={styles.header}>
                <Star size={TYPOGRAPHY.size.sm} color={colors.foregroundMuted} />
                <Text style={[styles.mine, { color: colors.foreground }]} numberOfLines={1}>
                  {t('v2.widgets.shortcut.mine')}
                </Text>
              </View>
              <View style={styles.row}>
                {apps.map((app) => (
                  <View key={app.id} style={styles.cell}>
                    <Tile app={app} side={ROW_TILE} />
                    <Text style={[styles.cellName, { color: colors.foreground }]} numberOfLines={1}>
                      {app.label}
                    </Text>
                  </View>
                ))}
              </View>
            </View>
          </View>
        )}
      </Section>
      <Text style={[styles.note, { color: colors.foregroundMuted }]} testID="app-shortcut-note">
        {t('v2.widgets.shortcut.note')}
      </Text>
    </>
  )
}

const styles = StyleSheet.create({
  stage: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.lg, padding: SPACING.lg },
  small: { width: 158, height: 158, borderRadius: RADIUS.tile, borderWidth: StyleSheet.hairlineWidth, padding: SPACING.xl, justifyContent: 'space-between' },
  medium: { flexGrow: 1, minWidth: 280, maxWidth: 338, height: 158, borderRadius: RADIUS.tile, borderWidth: StyleSheet.hairlineWidth, padding: SPACING.xl, justifyContent: 'space-between' },
  tile: { borderRadius: RADIUS.xl, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  name: { fontSize: TYPOGRAPHY.size.lg, fontWeight: '700' },
  line: { fontSize: TYPOGRAPHY.size.sm },
  header: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm },
  mine: { fontSize: TYPOGRAPHY.size.sm, fontWeight: '600' },
  row: { flexDirection: 'row' },
  cell: { flex: 1, alignItems: 'center', gap: SPACING.sm },
  cellName: { fontSize: TYPOGRAPHY.size.sm, fontWeight: '600' },
  unknown: { fontSize: TYPOGRAPHY.size.sm, padding: SPACING.lg },
  note: { fontSize: TYPOGRAPHY.size.sm, marginTop: -SPACING.lg },
})
