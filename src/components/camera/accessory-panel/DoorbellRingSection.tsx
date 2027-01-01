/**
 * DoorbellRingSection — "When the doorbell rings" in the accessory panel: one row per phone of the signed-in person,
 * with the choice in force; a row opens the sheet of choices (`DoorbellRingSheet`).
 *
 * Drawn only for a camera with a doorbell and a hub that answers with phones. A read that FAILED is a line saying so,
 * never "no phones"; rows already read stay under it. While a change is being saved its row shows it and takes no second
 * one; a refusal or failure keeps the old value and is said under the row, or on its own line when the phone has left the
 * list. A sheet whose phone can no longer be vouched for closes and does not come back by itself.
 */
import React, { useState } from 'react'
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import type { TFunction } from 'i18next'

import { ringRefusalKey, ringShortfall, type RingPhone } from '../../../data/doorbell-ring.js'
import { useDoorbellRing, type RingWrite } from '../../../data/use-doorbell-ring.js'
import { commandErrorText } from '../../../lib/command-error-text.js'
import { hapticTap } from '../../../lib/haptics.js'
import { Smartphone } from '../../../lib/icons.js'
import { useTheme } from '../../../theme/theme-provider.js'
import { SPACING, TYPOGRAPHY } from '../../../theme/tokens.js'
import { Row } from '../../ui/Row.js'
import { Section } from '../../ui/Section.js'
import { DoorbellRingSheet } from './DoorbellRingSheet.js'
import { RING_BLOCK_KEYS, RING_CHOICE_KEYS } from './doorbell-ring-keys.js'

export interface DoorbellRingSectionProps {
  readonly deviceId: number
}

export function DoorbellRingSection({ deviceId }: DoorbellRingSectionProps): React.JSX.Element | null {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const ring = useDoorbellRing(deviceId)
  // The sheet stays mounted once opened, so it can slide away; `open` is what shows it.
  const [sheet, setSheet] = useState<{ readonly phoneId: number; readonly open: boolean } | null>(null)
  const [shown, setShown] = useState<RingPhone | null>(null)
  const current = ring.state === 'listed' ? ring.phones.find((phone) => phone.deviceId === sheet?.phoneId) : undefined
  if (current !== undefined && current !== shown) setShown(current)
  const [wasStale, setWasStale] = useState(ring.stale)
  if (ring.stale !== wasStale) setWasStale(ring.stale)

  const drawn = ring.state !== 'hidden' || ring.lost.length > 0
  if (!drawn && shown === null) return null

  const close = (): void => setSheet((before) => (before === null ? null : { ...before, open: false }))
  if (sheet?.open === true && (current === undefined || (ring.stale && !wasStale))) close()

  return (
    <View>
      {drawn ? (
        <View testID="doorbell-ring-section">
          <Text style={[styles.sectionLabel, { color: colors.foregroundMuted }]}>{t('v2.doorbellRing.title')}</Text>
          {ring.state === 'failed' || ring.stale ? (
            <Text style={[styles.note, { color: colors.foregroundMuted }]}>{t('v2.doorbellRing.unreadable')}</Text>
          ) : null}
          {ring.state === 'listed' ? (
            <View style={styles.list}>
              <Section sunken>
                {ring.phones.map((phone, index) => (
                  <PhoneRow
                    key={phone.deviceId}
                    phone={phone}
                    write={ring.writes.get(phone.deviceId)}
                    last={index === ring.phones.length - 1}
                    onOpen={() => {
                      hapticTap()
                      ring.dismiss(phone.deviceId)
                      setSheet({ phoneId: phone.deviceId, open: true })
                    }}
                  />
                ))}
              </Section>
              <Text style={[styles.note, { color: colors.foregroundMuted }]}>{t('v2.doorbellRing.ownOnly')}</Text>
            </View>
          ) : null}
          {ring.lost.map((write) => (
            <Text key={write.phoneId} style={[styles.note, { color: colors.danger }]}>
              {t('v2.doorbellRing.lost', { phone: write.label, problem: problemText(t, write) })}
            </Text>
          ))}
        </View>
      ) : null}
      {shown === null ? null : (
        <DoorbellRingSheet
          visible={sheet?.open === true && current !== undefined}
          phone={shown}
          onChoose={(mode) => ring.choose({ phoneId: shown.deviceId, label: shown.label, mode })}
          onClose={close}
        />
      )}
    </View>
  )
}

/** What is said of a change that did not go through; `undefined` for one that did. */
function problemText(t: TFunction, write: RingWrite): string | undefined {
  if (write.refusal !== null) return t(ringRefusalKey(write.refusal))
  return write.error === null ? undefined : commandErrorText(t, write.error, t('v2.doorbellRing.failed'))
}

interface PhoneRowProps {
  readonly phone: RingPhone
  readonly write: RingWrite | undefined
  readonly last: boolean
  readonly onOpen: () => void
}

function PhoneRow({ phone, write, last, onOpen }: PhoneRowProps): React.JSX.Element {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const pending = write?.pending === true
  const value = t(RING_CHOICE_KEYS[phone.mode].label)
  const shortfall = ringShortfall(phone)
  const problem = write === undefined || pending ? undefined : problemText(t, write)
  return (
    <Row
      label={phone.label}
      icon={Smartphone}
      value={value}
      onPress={pending ? undefined : onOpen}
      right={
        pending ? (
          <View
            style={styles.saving}
            accessible
            accessibilityLabel={t('v2.doorbellRing.saving', { phone: phone.label, choice: value })}
            accessibilityState={{ busy: true }}
            aria-busy
            accessibilityLiveRegion="polite"
            testID={`doorbell-ring-saving-${phone.deviceId}`}
          >
            <Text style={[styles.savingValue, { color: colors.foregroundMuted }]}>{value}</Text>
            <ActivityIndicator size="small" color={colors.foregroundMuted} />
          </View>
        ) : undefined
      }
      footnote={shortfall === null ? undefined : t(RING_BLOCK_KEYS[shortfall])}
      error={problem}
      last={last}
      testID={`doorbell-ring-phone-${phone.deviceId}`}
    />
  )
}

const styles = StyleSheet.create({
  // The panel's own section labels.
  sectionLabel: { fontSize: TYPOGRAPHY.size.sm, fontWeight: '600', paddingTop: SPACING.sm, paddingBottom: SPACING.xs },
  list: { gap: SPACING.md, paddingTop: SPACING.xs },
  note: { fontSize: TYPOGRAPHY.size.sm, lineHeight: 16, paddingHorizontal: SPACING.xs },
  saving: { flexDirection: 'row', alignItems: 'center', gap: SPACING.md },
  savingValue: { fontSize: TYPOGRAPHY.size.md },
})
