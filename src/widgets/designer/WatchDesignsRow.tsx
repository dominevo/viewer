/** Whether the designs of the watch faces reached the watch, with "Send again" (planning#1617). */
import React from 'react'
import { useTranslation } from 'react-i18next'

import { Button } from '../../components/ui/Button.js'
import { Row } from '../../components/ui/Row.js'
import { Section } from '../../components/ui/Section.js'
import { Watch } from '../../lib/icons.js'
import { useWatchDesignsSend } from '../../watch-probe/use-watch-designs-send.js'
import type { WatchDesignsSend } from '../../watch-probe/watch-designs-state.js'

/** Mounted only while a design is placed on the watch. */
export function WatchDesignsRow(): React.JSX.Element | null {
  const control = useWatchDesignsSend()
  if (!control.available) return null
  return <WatchDesignsRowView last={control.last} sending={control.sending} onSendAgain={control.sendAgain} />
}

export interface WatchDesignsRowViewProps {
  readonly last: WatchDesignsSend | null
  readonly sending: boolean
  readonly onSendAgain: () => void
}

export function WatchDesignsRowView({ last, sending, onSendAgain }: WatchDesignsRowViewProps): React.JSX.Element {
  const { t } = useTranslation()
  const description =
    last === null ? t('v2.widgets.watchSync.never') : t(`v2.widgets.watchSync.${last.status}`, { when: new Date(last.sentAt).toLocaleString() })
  return (
    <Section>
      <Row
        icon={Watch}
        label={t('v2.widgets.watchSync.title')}
        description={description}
        wrap
        right={<Button kind="secondary" label={t('v2.widgets.watchSync.sendAgain')} onPress={onSendAgain} busy={sending} testID="watch-designs-send" />}
        last
        testID="watch-designs-row"
      />
    </Section>
  )
}
