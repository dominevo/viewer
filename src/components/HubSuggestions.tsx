/**
 * The hubs found on the LAN, above the manual address field: one row per hub, with a chip for each
 * address it answers on (planning#1231). The selected chip is the address the screen signs in at;
 * a tap on the hub's name uses it, a tap on another chip selects that address and uses it. Every
 * state is spoken: searching is not "none found", and a search that could not run is not an empty
 * one.
 */
import React, { useMemo, useState } from 'react'
import { ActivityIndicator, Pressable, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { RefreshCw } from '../lib/icons.js'
import type { CandidateProbeDeps } from '../connection/candidate-probe.js'
import { addressChips, addressesOfDiscovered, allChips, selectedChipUrl } from '../connection/hub-addresses.js'
import { useAddressReach } from '../connection/use-address-reach.js'
import type { DiscoveredHub, HubSearchStatus } from '../connection/hub-discovery-model.js'
import { HubAddressLegend, HubAddressRow } from './HubAddressRow.js'
import { useTheme } from '../theme/theme-provider.js'
import { SPACING } from '../theme/tokens.js'

export interface HubSuggestionsProps {
  readonly status: HubSearchStatus
  readonly hubs: readonly DiscoveredHub[]
  /** `url` is the address to use; `null` when the probes have not settled and the choice is not the operator's (the screen races them). */
  readonly onPick: (hub: DiscoveredHub, url: string | null) => void
  /** A chip chosen: the address fills the field, the operator carries on from there. */
  readonly onSelect: (hub: DiscoveredHub, url: string) => void
  readonly onSearchAgain: () => void
  readonly probeDeps: CandidateProbeDeps
  readonly pageProtocol: string | null
}

export function HubSuggestions({ status, hubs, onPick, onSelect, onSearchAgain, probeDeps, pageProtocol }: HubSuggestionsProps) {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const [chosen, setChosen] = useState<Readonly<Record<string, string>>>({})
  const rows = useMemo(() => hubs.map((hub) => ({ hub, chips: addressChips(addressesOfDiscovered(hub), pageProtocol) })), [hubs, pageProtocol])
  const reach = useAddressReach(rows.flatMap((r) => allChips(r.chips).map((c) => c.url)), probeDeps)
  if (status === 'unsupported') return null
  const searching = status === 'searching'
  return (
    <View style={{ gap: SPACING.md }}>
      <Text style={{ color: colors.foregroundMuted, fontSize: 13, fontWeight: '600' }}>{t('v2.hubDiscovery.title')}</Text>
      {rows.map(({ hub, chips }) => {
        const urls = allChips(chips).map((c) => c.url)
        const selected = selectedChipUrl(chips, reach, chosen[hub.key], hub.url)
        const settled = urls.every((u) => reach[u] !== undefined)
        return (
          <HubAddressRow
            key={hub.key}
            testID={`hub-suggestion-${hub.key}`}
            name={hub.name}
            version={hub.version}
            chips={chips}
            reach={reach}
            selectedUrl={selected}
            onSelect={(url) => {
              setChosen((prev) => ({ ...prev, [hub.key]: url }))
              onSelect(hub, url)
            }}
            onUse={() => onPick(hub, chosen[hub.key] ?? (settled || urls.length <= 1 ? selected : null))}
          />
        )
      })}
      {rows.length > 0 ? <HubAddressLegend /> : null}
      {searching && (
        <View accessibilityLiveRegion="polite" style={{ flexDirection: 'row', alignItems: 'center', gap: SPACING.md }}>
          <ActivityIndicator size="small" color={colors.primary} />
          <Text style={{ color: colors.foregroundSubtle, fontSize: 13 }}>{t('v2.hubDiscovery.searching')}</Text>
        </View>
      )}
      {status === 'done' && hubs.length === 0 && (
        <Text style={{ color: colors.foregroundSubtle, fontSize: 13 }}>{t('v2.hubDiscovery.none')}</Text>
      )}
      {status === 'failed' && (
        <Text style={{ color: colors.warning, fontSize: 13 }}>{t('v2.hubDiscovery.failed')}</Text>
      )}
      {!searching && (
        <Pressable
          accessibilityRole="button"
          onPress={onSearchAgain}
          style={{ flexDirection: 'row', alignItems: 'center', gap: SPACING.md, alignSelf: 'flex-start' }}
        >
          <RefreshCw size={14} color={colors.foregroundSubtle} />
          <Text style={{ color: colors.foregroundSubtle, fontSize: 14 }}>{t('v2.hubDiscovery.searchAgain')}</Text>
        </Pressable>
      )}
    </View>
  )
}
