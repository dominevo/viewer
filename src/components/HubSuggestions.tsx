/**
 * The hubs found on the LAN, above the manual address field. A tap hands the
 * hub's address to the screen, which fills the field like a typed one. Every
 * state is spoken: searching is not "none found", and a search that could not
 * run is not an empty one.
 */
import React from 'react'
import { ActivityIndicator, Pressable, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { RefreshCw, Server as ServerIcon } from '../lib/icons.js'
import { hubSuggestionDetail, type DiscoveredHub, type HubSearchStatus } from '../connection/hub-discovery-model.js'
import { useTheme } from '../theme/theme-provider.js'
import { RADIUS, SPACING } from '../theme/tokens.js'

export interface HubSuggestionsProps {
  readonly status: HubSearchStatus
  readonly hubs: readonly DiscoveredHub[]
  readonly onPick: (hub: DiscoveredHub) => void
  readonly onSearchAgain: () => void
}

export function HubSuggestions({ status, hubs, onPick, onSearchAgain }: HubSuggestionsProps) {
  const { t } = useTranslation()
  const { colors } = useTheme()
  if (status === 'unsupported') return null
  const searching = status === 'searching'
  return (
    <View style={{ gap: SPACING.md }}>
      <Text style={{ color: colors.foregroundMuted, fontSize: 13, fontWeight: '600' }}>{t('v2.hubDiscovery.title')}</Text>
      {hubs.map((hub) => (
        <Pressable
          key={hub.key}
          accessibilityRole="button"
          accessibilityLabel={t('v2.hubDiscovery.use', { name: hub.name })}
          onPress={() => onPick(hub)}
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: SPACING.lg,
            borderColor: colors.border,
            borderWidth: 1,
            borderRadius: RADIUS.md,
            paddingVertical: SPACING.lg,
            paddingHorizontal: SPACING.xl,
          }}
        >
          <ServerIcon size={18} color={colors.foregroundMuted} />
          <View style={{ flex: 1 }}>
            <Text style={{ color: colors.foreground, fontSize: 15 }} numberOfLines={1}>
              {hub.name}
            </Text>
            <Text style={{ color: colors.foregroundSubtle, fontSize: 12 }} numberOfLines={1}>
              {hubSuggestionDetail(hub)}
            </Text>
          </View>
        </Pressable>
      ))}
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
