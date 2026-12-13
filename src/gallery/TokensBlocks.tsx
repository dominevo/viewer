// i18n-ok-file: the labels are token names of tokens.ts (identifiers, the same in every language); the sample sentence goes through t()
import React from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { useTheme } from '../theme/theme-provider.js'
import { CONTROL, ICON, RADIUS, SPACING, TYPOGRAPHY, type ColorTokens } from '../theme/tokens.js'
import { GalleryBlock, GalleryGroup } from './GalleryBlock.js'
import type { GalleryEntry } from './gallery-types.js'

const TOKENS_FILE = 'src/theme/tokens.ts'

function Caption({ children }: { readonly children: string }): React.JSX.Element {
  const { colors } = useTheme()
  return <Text selectable style={[styles.caption, { color: colors.foregroundMuted }]}>{children}</Text>
}

function ColorSwatches(): React.JSX.Element {
  const { colors } = useTheme()
  const keys = Object.keys(colors) as (keyof ColorTokens)[]
  return (
    <View style={styles.swatches}>
      {keys.map((key) => (
        <View key={key} style={styles.swatch}>
          <View style={[styles.chip, { backgroundColor: colors[key], borderColor: colors.border }]} />
          <Caption>{`colors.${key}`}</Caption>
        </View>
      ))}
    </View>
  )
}

function SpacingScale(): React.JSX.Element {
  const { colors } = useTheme()
  return (
    <View style={styles.list}>
      {Object.entries(SPACING).map(([key, value]) => (
        <View key={key} style={styles.line}>
          <View style={{ width: value, height: SPACING.lg, backgroundColor: colors.primary }} />
          <Caption>{`SPACING.${key} = ${value}`}</Caption>
        </View>
      ))}
    </View>
  )
}

function RadiusScale(): React.JSX.Element {
  const { colors } = useTheme()
  return (
    <View style={styles.swatches}>
      {Object.entries(RADIUS).map(([key, value]) => (
        <View key={key} style={styles.swatch}>
          <View style={[styles.chip, { borderRadius: value, backgroundColor: colors.surface, borderColor: colors.border }]} />
          <Caption>{`RADIUS.${key} = ${value}`}</Caption>
        </View>
      ))}
    </View>
  )
}

function TypeScale(): React.JSX.Element {
  const { t } = useTranslation()
  const { colors } = useTheme()
  return (
    <View style={styles.list}>
      {Object.entries(TYPOGRAPHY.size).flatMap(([size, px]) =>
        Object.entries(TYPOGRAPHY.weight).map(([weight, value]) => (
          <View key={`${size}-${weight}`} style={styles.line}>
            <Text style={{ color: colors.foreground, fontSize: px, fontWeight: value }}>{t('v2.gallery.typeSample')}</Text>
            <Caption>{`TYPOGRAPHY.size.${size} = ${px}, TYPOGRAPHY.weight.${weight} = ${value}`}</Caption>
          </View>
        )),
      )}
    </View>
  )
}

function ControlScale(): React.JSX.Element {
  const { colors } = useTheme()
  return (
    <View style={styles.list}>
      {[...Object.entries(CONTROL).map(([key, value]) => [`CONTROL.${key}`, value] as const), ...Object.entries(ICON).map(([key, value]) => [`ICON.${key}`, value] as const)].map(([name, value]) => (
        <View key={name} style={styles.line}>
          <View style={{ width: value, height: value, backgroundColor: colors.surfaceHover, borderRadius: RADIUS.sm }} />
          <Caption>{`${name} = ${value}`}</Caption>
        </View>
      ))}
    </View>
  )
}

/** The tokens, each labelled with its `tokens.ts` name. The mode is in the block name: a capture of either theme keeps its own layer. */
export function tokenEntries(mode: 'light' | 'dark'): readonly GalleryEntry[] {
  return [
    { file: TOKENS_FILE, component: 'Tokens', variant: 'colors', state: mode, render: () => <ColorSwatches /> },
    { file: TOKENS_FILE, component: 'Tokens', variant: 'spacing', state: mode, render: () => <SpacingScale /> },
    { file: TOKENS_FILE, component: 'Tokens', variant: 'radius', state: mode, render: () => <RadiusScale /> },
    { file: TOKENS_FILE, component: 'Tokens', variant: 'type-scale', state: mode, render: () => <TypeScale /> },
    { file: TOKENS_FILE, component: 'Tokens', variant: 'control-icon', state: mode, render: () => <ControlScale /> },
  ]
}

export function TokensBlocks({ mode }: { readonly mode: 'light' | 'dark' }): React.JSX.Element {
  return <GalleryGroup component="Tokens">{tokenEntries(mode).map((entry) => <GalleryBlock key={entry.variant} entry={entry} />)}</GalleryGroup>
}

const styles = StyleSheet.create({
  caption: { fontSize: TYPOGRAPHY.size.xs },
  swatches: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.lg },
  swatch: { width: 132, gap: SPACING.sm },
  chip: { height: 40, borderRadius: RADIUS.md, borderWidth: StyleSheet.hairlineWidth },
  list: { gap: SPACING.md },
  line: { gap: SPACING.sm },
})
