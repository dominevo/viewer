/** What a pad draws while it has no keys: the wait, or why there are none. */
import React from 'react'
import { ActivityIndicator } from 'react-native'
import { useTranslation } from 'react-i18next'
import { useTheme } from '../../theme/theme-provider.js'
import { Button } from '../ui/Button.js'
import { RemoteNote } from './RemotePadView.js'
import type { RemotePadStatus } from './remote-pad-status.js'

export interface RemoteNoticeProps {
  readonly status: Exclude<RemotePadStatus, 'ready'>
  readonly onRetry: () => void
}

const TEXT_KEYS: Readonly<Record<Exclude<RemoteNoticeProps['status'], 'loading'>, string>> = {
  'no-remote': 'v2.remote.failure.no-remote',
  'no-layout': 'v2.remote.noLayout',
  unavailable: 'v2.access.notForYourAccount',
  failed: 'v2.remote.unreadable',
}

export function RemoteNotice({ status, onRetry }: RemoteNoticeProps): React.JSX.Element {
  const { t } = useTranslation()
  const { colors } = useTheme()
  if (status === 'loading') {
    return <ActivityIndicator color={colors.foregroundMuted} testID="kit-remote-pad-loading" accessibilityLabel={t('common.loading')} />
  }
  return (
    <>
      <RemoteNote text={t(TEXT_KEYS[status])} />
      {status === 'failed' ? <Button label={t('common.retry')} kind="secondary" onPress={onRetry} testID="kit-remote-pad-retry" /> : null}
    </>
  )
}
