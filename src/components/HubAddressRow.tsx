/**
 * One hub in the login picker: its name and version, and a chip for each address it answers on
 * (planning#1231). The chip is the choice: the selected one is the address sign-in uses. Every chip
 * carries a dot for what a probe found (grey until checked, green answered, red did not), and the
 * https LAN chip a lock when the certificate was the reason.
 */
import React, { useState } from 'react'
import { Pressable, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'

import { Lock, Server as ServerIcon } from '../lib/icons.js'
import { allChips, type AddressChip, type AddressChips, type AddressKind, type Reach } from '../connection/hub-addresses.js'
import { useTheme } from '../theme/theme-provider.js'
import { RADIUS, SPACING } from '../theme/tokens.js'

const KIND_KEY: Readonly<Record<AddressKind, string>> = {
  lanHttps: 'v2.hubAddress.lanHttps',
  lanHttp: 'v2.hubAddress.lanHttp',
  public: 'v2.hubAddress.public',
}

/** `v1.2.3`: a version label is the same in every language. */
const formatVersion = (version: string): string => ['v', version].join('') // i18n-ok: version prefix

export interface HubAddressRowProps {
  readonly name: string
  readonly version: string | null
  readonly chips: AddressChips
  readonly reach: Readonly<Record<string, Reach>>
  /** The address sign-in will use. */
  readonly selectedUrl: string
  readonly onSelect: (url: string) => void
  /** Tapping the name uses the hub at its selected address. */
  readonly onUse: () => void
  readonly testID?: string
}

export function HubAddressRow({ name, version, chips, reach, selectedUrl, onSelect, onUse, testID }: HubAddressRowProps): React.JSX.Element {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const [open, setOpen] = useState(false)
  // A folded address that is selected stays visible: the chip the operator picked is never hidden.
  const unfolded = open || chips.more.some((c) => c.url === selectedUrl)
  const shown = unfolded ? allChips(chips) : chips.main
  return (
    <View testID={testID} style={{ gap: SPACING.md }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t('v2.hubDiscovery.use', { name })}
        onPress={onUse}
        style={{ flexDirection: 'row', alignItems: 'center', gap: SPACING.md }}
      >
        <ServerIcon size={18} color={colors.foregroundMuted} />
        <Text style={{ color: colors.foreground, fontSize: 16, fontWeight: '600', flexShrink: 1 }} numberOfLines={1}>
          {name}
        </Text>
        {version === null ? null : <Text style={{ color: colors.foregroundSubtle, fontSize: 12 }}>{formatVersion(version)}</Text>}
      </Pressable>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: SPACING.md }}>
        {shown.map((chip) => (
          <Chip key={chip.url} chip={chip} reach={reach[chip.url] ?? 'unknown'} selected={chip.url === selectedUrl} onSelect={onSelect} />
        ))}
        {unfolded || chips.more.length === 0 ? null : (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('v2.hubAddress.moreAddresses', { count: chips.more.length })}
            onPress={() => setOpen(true)}
            style={{ paddingHorizontal: SPACING.md, paddingVertical: SPACING.sm }}
          >
            <Text style={{ color: colors.primary, fontSize: 13, fontWeight: '600' }}>{`+${chips.more.length}`}</Text>
          </Pressable>
        )}
      </View>
    </View>
  )
}

function Chip({ chip, reach, selected, onSelect }: {
  readonly chip: AddressChip
  readonly reach: Reach
  readonly selected: boolean
  readonly onSelect: (url: string) => void
}): React.JSX.Element {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const dot = reach === 'ok' ? colors.success : reach === 'unknown' ? colors.foregroundSubtle : colors.danger
  const ink = selected ? colors.primaryForeground : colors.foreground
  const reachWord = t(reach === 'ok' ? 'v2.hubAddress.reachable' : reach === 'unknown' ? 'v2.hubAddress.notChecked' : 'v2.hubAddress.notReachable')
  const label = t(KIND_KEY[chip.kind])
  return (
    <Pressable
      testID={`hub-address-${chip.kind}`}
      accessibilityRole="button"
      accessibilityLabel={selected ? `${label}, ${reachWord}, ${t('v2.hubAddress.selected')}` : `${label}, ${reachWord}`}
      accessibilityState={{ selected }}
      onPress={() => onSelect(chip.url)}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: SPACING.md,
        paddingHorizontal: SPACING.lg,
        paddingVertical: SPACING.md,
        borderRadius: RADIUS.md,
        borderWidth: 1,
        borderColor: selected ? colors.primary : colors.border,
        backgroundColor: selected ? colors.primary : colors.background,
      }}
    >
      <View style={{ width: 7, height: 7, borderRadius: RADIUS.pill, backgroundColor: dot }} />
      <Text style={{ color: ink, fontSize: 13, fontWeight: '600' }}>{label}</Text>
      {chip.kind === 'lanHttps' && reach === 'tls' ? (
        <Lock size={12} color={selected ? colors.primaryForeground : colors.warning} />
      ) : null}
    </Pressable>
  )
}

/** The legend under the picker: what a dot means. */
export function HubAddressLegend(): React.JSX.Element {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const entries: readonly { readonly color: string; readonly key: string }[] = [
    { color: colors.success, key: 'v2.hubAddress.reachable' },
    { color: colors.danger, key: 'v2.hubAddress.notReachable' },
    { color: colors.foregroundSubtle, key: 'v2.hubAddress.notChecked' },
  ]
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.xl }}>
      {entries.map((e) => (
        <View key={e.key} style={{ flexDirection: 'row', alignItems: 'center', gap: SPACING.md }}>
          <View style={{ width: 7, height: 7, borderRadius: RADIUS.pill, backgroundColor: e.color }} />
          <Text style={{ color: colors.foregroundSubtle, fontSize: 12 }}>{t(e.key)}</Text>
        </View>
      ))}
    </View>
  )
}
