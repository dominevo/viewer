/**
 * MediaCastRow — the cast of a title under its overview: round photos with the
 * actor and the character underneath, an initials disc when there is no photo.
 * Tapping the row opens the full cast. Drawn only when there is a cast.
 */
import React, { useState } from 'react'
import { Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native'
import { Image } from 'expo-image'
import { useTranslation } from 'react-i18next'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { SheetHeader } from '../../components/ui/SheetHeader.js'
import { SheetModal } from '../../components/ui/SheetModal.js'
import { hapticTap } from '../../lib/haptics.js'
import { useTheme } from '../../theme/theme-provider.js'
import { RADIUS, SCREEN_GUTTER, SPACING, TYPOGRAPHY } from '../../theme/tokens.js'
import { castInitials, castRowVisible } from '../media-watchlist.js'
import type { MediaCastMember, MediaItemDetails } from '../media-model.js'

const PHOTO = 64
const PHOTO_LIST = 48

interface PhotoProps {
  readonly member: MediaCastMember
  readonly size: number
  readonly resolve: (path: string | null) => string | null
  readonly headers: Record<string, string> | undefined
}

function CastPhoto({ member, size, resolve, headers }: PhotoProps): React.JSX.Element {
  const { colors } = useTheme()
  const uri = resolve(member.photoPath)
  const box = { width: size, height: size, borderRadius: size / 2 }
  return (
    <View style={[styles.photo, box, { backgroundColor: colors.surface }]}>
      {uri !== null ? (
        <Image
          source={headers === undefined ? { uri } : { uri, headers }}
          style={box}
          contentFit="cover"
          cachePolicy="memory-disk"
          accessibilityIgnoresInvertColors
        />
      ) : (
        <Text style={[styles.initials, { color: colors.foregroundMuted }]}>{castInitials(member.name)}</Text>
      )}
    </View>
  )
}

export interface MediaCastRowProps {
  readonly details: MediaItemDetails | null | undefined
  readonly resolve: (path: string | null) => string | null
  readonly headers: Record<string, string> | undefined
}

export function MediaCastRow({ details, resolve, headers }: MediaCastRowProps): React.JSX.Element | null {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const [open, setOpen] = useState(false)
  if (details === null || details === undefined || !castRowVisible(details)) return null
  return (
    <View style={styles.block} testID="media-cast-row">
      <Text style={[styles.title, { color: colors.foreground }]} accessibilityRole="header">
        {t('media.cast.title')}
      </Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row}>
        {details.cast.map((member) => (
          <Pressable
            key={member.id}
            accessibilityRole="button"
            accessibilityLabel={t('media.cast.all')}
            style={styles.person}
            onPress={() => {
              hapticTap()
              setOpen(true)
            }}
          >
            <CastPhoto member={member} size={PHOTO} resolve={resolve} headers={headers} />
            <Text style={[styles.name, { color: colors.foreground }]} numberOfLines={1}>
              {member.name}
            </Text>
            {member.character !== null && member.character.length > 0 ? (
              <Text style={[styles.character, { color: colors.foregroundMuted }]} numberOfLines={1}>
                {member.character}
              </Text>
            ) : null}
          </Pressable>
        ))}
      </ScrollView>
      <MediaCastSheet visible={open} details={details} resolve={resolve} headers={headers} onClose={() => setOpen(false)} />
    </View>
  )
}

interface CastSheetProps extends MediaCastRowProps {
  readonly visible: boolean
  readonly details: MediaItemDetails
  readonly onClose: () => void
}

function CastLine({ member, resolve, headers }: Omit<PhotoProps, 'size'>): React.JSX.Element {
  const { colors } = useTheme()
  return (
    <View style={styles.line}>
      <CastPhoto member={member} size={PHOTO_LIST} resolve={resolve} headers={headers} />
      <View style={styles.lineText}>
        <Text style={[styles.lineName, { color: colors.foreground }]} numberOfLines={1}>
          {member.name}
        </Text>
        {member.character !== null && member.character.length > 0 ? (
          <Text style={[styles.character, { color: colors.foregroundMuted }]} numberOfLines={1}>
            {member.character}
          </Text>
        ) : null}
      </View>
    </View>
  )
}

function MediaCastSheet({ visible, details, resolve, headers, onClose }: CastSheetProps): React.JSX.Element {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const insets = useSafeAreaInsets()
  const { height } = useWindowDimensions()
  return (
    <SheetModal
      visible={visible}
      onClose={onClose}
      testID="media-cast-sheet"
      sheetStyle={[
        styles.sheet,
        { backgroundColor: colors.backgroundElevated, height: height - insets.top - SPACING.xl, paddingBottom: insets.bottom + SPACING.lg },
      ]}
    >
      <SheetHeader title={t('media.cast.all')} onClose={onClose} />
      <ScrollView contentContainerStyle={styles.list}>
        {details.cast.map((member) => (
          <CastLine key={member.id} member={member} resolve={resolve} headers={headers} />
        ))}
        {details.guestStars.length > 0 ? (
          <Text style={[styles.title, styles.guests, { color: colors.foreground }]} accessibilityRole="header">
            {t('media.cast.guests')}
          </Text>
        ) : null}
        {details.guestStars.map((member) => (
          <CastLine key={`guest-${member.id}`} member={member} resolve={resolve} headers={headers} />
        ))}
      </ScrollView>
    </SheetModal>
  )
}

const styles = StyleSheet.create({
  block: { gap: SPACING.lg },
  title: { fontSize: 17, fontWeight: TYPOGRAPHY.weight.medium },
  guests: { paddingTop: SPACING.lg },
  row: { gap: SPACING.xl },
  person: { width: PHOTO + SPACING.xl, alignItems: 'center', gap: SPACING.xs },
  photo: { alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  initials: { fontSize: TYPOGRAPHY.size.lg, fontWeight: TYPOGRAPHY.weight.medium },
  name: { fontSize: TYPOGRAPHY.size.sm, fontWeight: TYPOGRAPHY.weight.medium, textAlign: 'center' },
  character: { fontSize: TYPOGRAPHY.size.sm, textAlign: 'center' },
  sheet: {
    borderTopLeftRadius: RADIUS.xl,
    borderTopRightRadius: RADIUS.xl,
    paddingTop: SPACING.md,
    paddingHorizontal: SCREEN_GUTTER,
  },
  list: { gap: SPACING.lg, paddingTop: SPACING.lg },
  line: { flexDirection: 'row', alignItems: 'center', gap: SPACING.lg },
  lineText: { flex: 1, gap: SPACING.xs },
  lineName: { fontSize: TYPOGRAPHY.size.md, fontWeight: TYPOGRAPHY.weight.medium },
})
