/**
 * Settings → Account → Apple Watch (planning#1242): where the watch stands (paired, pairing, waiting, or why it
 * failed) and "Pair again". The watch pairs by itself (`use-watch-auto-pair.ts`); this row is only the state and the
 * way out of a failure. iOS only, and only once a watch with the app is known.
 */
import React from 'react'
import { Platform } from 'react-native'
import { useTranslation } from 'react-i18next'
import { Row } from '../../components/ui/Row.js'
import { Section } from '../../components/ui/Section.js'
import { Watch } from '../../lib/icons.js'
import type { WatchRowState } from '../../watch-probe/watch-auto-pair-policy.js'
import type { PairingFailure } from '../../watch-probe/watch-pairing.js'
import { useWatchPairingStore } from '../../watch-probe/watch-pairing-store.js'

const FAILURE_KEY: Record<PairingFailure, string> = {
  'no-hub': 'v2.settings.watchProbe.noHub',
  'not-registered': 'v2.settings.watchProbe.notRegistered',
  'not-a-session': 'v2.settings.watchProbe.notASession',
  'too-many': 'v2.settings.watchProbe.tooMany',
  'no-watch': 'v2.settings.watchProbe.noWatchApp',
  undelivered: 'v2.settings.watchProbe.undelivered',
  invalid: 'v2.settings.watchProbe.expired',
  expired: 'v2.settings.watchProbe.expired',
  unreachable: 'v2.settings.watchProbe.unreachable',
  failed: 'v2.settings.watchProbe.pairFailed',
}

/** The key of the sentence the row shows for a state; `hidden` has none. */
export function watchRowTextKey(row: WatchRowState): string | null {
  switch (row.kind) {
    case 'hidden':
      return null
    case 'waiting':
      return 'v2.settings.watchPair.waiting'
    case 'working':
      return 'v2.settings.watchProbe.pairing'
    case 'paired':
      return 'v2.settings.watchProbe.paired'
    case 'failed':
      return FAILURE_KEY[row.reason]
  }
}

export function WatchPairingSection(): React.JSX.Element | null {
  const { t } = useTranslation()
  const row = useWatchPairingStore((s) => s.row)
  const pairAgain = useWatchPairingStore((s) => s.pairAgain)
  const textKey = watchRowTextKey(row)
  if (Platform.OS !== 'ios' || textKey === null) return null
  return (
    <Section title={t('v2.settings.watchPair.title')} testID="watch-pairing-section">
      <Row
        icon={Watch}
        label={t('v2.settings.watchPair.title')}
        description={t(textKey)}
        testID="watch-pairing-state"
        last={row.kind === 'working'}
      />
      {row.kind === 'working' ? null : (
        <Row label={t('v2.settings.watchPair.pairAgain')} onPress={pairAgain} testID="watch-pairing-again" last />
      )}
    </Section>
  )
}
