/**
 * The marks of an unconfirmed (discarded) detection, shared by the timeline
 * card, the Library tile and the detail: the badge ("Unconfirmed", with ×N when
 * the record stands for several) and the one-event summary (Notified tag,
 * reason, "52% of 60%").
 *
 * Both numbers are optional on the wire: a line shows only the ones that
 * exist and never invents the other.
 */
import React from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import type { TFunction } from 'i18next'

import { BellRing } from '../../lib/icons.js'
import { useTheme } from '../../theme/theme-provider.js'
import { RADIUS, SPACING, TYPOGRAPHY, TABULAR } from '../../theme/tokens.js'
import {
  discardNumbers,
  discardReasonKey,
  type DiscardView,
} from '../../../shared/events/events-discard.js'

/** "52% of 60%", "52%", "needs 60%" — or null when neither number exists. */
export function discardScoreText(t: TFunction, discard: DiscardView): string | null {
  const { score, bar } = discardNumbers(discard)
  if (score !== undefined && bar !== undefined) return t('v2.discard.scoreOfBar', { score, bar })
  if (score !== undefined) return t('v2.discard.score', { score })
  if (bar !== undefined) return t('v2.discard.bar', { bar })
  return null
}

/** The score line of a one-event card: the numbers, then " · Seen N times" when
 *  the record stands for several; the seen-times part alone when there is no score. */
export function discardScoreLine(t: TFunction, discard: DiscardView): string | null {
  const parts = [discardScoreText(t, discard)]
  if (discard.collapsedCount > 1) parts.push(t('v2.discard.seenShort', { count: discard.collapsedCount }))
  const shown = parts.filter((p): p is string => p !== null)
  return shown.length > 0 ? shown.join(' · ') : null
}

/** The badge text: "Unconfirmed", plus " ×N" for a record that stands for several. */
export function discardBadgeText(t: TFunction, discard: DiscardView, short = false): string {
  const label = t(short ? 'v2.discard.badgeShort' : 'v2.discard.badge')
  return discard.collapsedCount > 1 ? `${label} ×${discard.collapsedCount}` : label
}

export const UNCONFIRMED_BADGE_TEST_ID = 'unconfirmed-badge'
export const UNCONFIRMED_SIDE_TEST_ID = 'unconfirmed-side'

export function UnconfirmedBadge({
  discard,
  short = false,
}: {
  readonly discard: DiscardView
  readonly short?: boolean
}): React.JSX.Element {
  const { t } = useTranslation()
  const { colors } = useTheme()
  return (
    <View
      testID={UNCONFIRMED_BADGE_TEST_ID}
      style={[styles.badge, { backgroundColor: colors.background + 'E6', borderColor: colors.border }]}
    >
      <Text numberOfLines={1} style={[styles.badgeText, { color: colors.foregroundMuted }]}>
        {discardBadgeText(t, discard, short)}
      </Text>
    </View>
  )
}

/** The block beside a one-event card's thumbnail. */
export function UnconfirmedSide({ discard }: { readonly discard: DiscardView }): React.JSX.Element {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const scoreText = discardScoreLine(t, discard)
  return (
    <View testID={UNCONFIRMED_SIDE_TEST_ID} style={styles.side}>
      {discard.notified ? (
        <View style={[styles.tag, { borderColor: colors.primary }]}>
          <BellRing size={10} color={colors.primary} />
          <Text style={[styles.tagText, { color: colors.primary }]}>{t('v2.discard.notified')}</Text>
        </View>
      ) : null}
      <Text numberOfLines={2} style={[styles.reason, { color: colors.foreground }]}>
        {t(discardReasonKey(discard.reason))}
      </Text>
      {scoreText !== null ? (
        <Text numberOfLines={1} style={[styles.score, TABULAR, { color: colors.foregroundMuted }]}>
          {scoreText}
        </Text>
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  badge: {
    alignSelf: 'flex-start',
    paddingHorizontal: SPACING.xs + 1,
    paddingVertical: 1,
    borderRadius: RADIUS.sm,
    borderWidth: 1,
  },
  badgeText: { fontSize: 9, fontWeight: TYPOGRAPHY.weight.bold },
  side: { flex: 1, minWidth: 0, justifyContent: 'center', gap: SPACING.xs },
  tag: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: SPACING.xs + 2,
    paddingVertical: 1,
    borderRadius: RADIUS.sm,
    borderWidth: 1,
  },
  tagText: { fontSize: TYPOGRAPHY.size.xs, fontWeight: TYPOGRAPHY.weight.bold },
  reason: { fontSize: TYPOGRAPHY.size.sm, fontWeight: TYPOGRAPHY.weight.medium },
  score: { fontSize: TYPOGRAPHY.size.xs },
})
