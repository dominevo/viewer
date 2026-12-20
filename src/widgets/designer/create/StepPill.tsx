import React from 'react'
import { View } from 'react-native'
import { useTranslation } from 'react-i18next'

import { Badge } from '../../../components/ui/Badge.js'
import { stepPill, type CreateStep } from '../create-flow.js'

export interface StepPillProps {
  readonly step: CreateStep
  readonly testID?: string
}

/** The "n / 4" pill of the create flow's header: the kit's neutral fill `Badge` (`neutralFill` + its paired `neutralOn`, AA in both themes). */
export function StepPill({ step, testID }: StepPillProps): React.JSX.Element {
  const { t } = useTranslation()
  const { index, total } = stepPill(step)
  return (
    <View testID={testID}>
      <Badge label={t('v2.widgets.create.step', { index, total })} tone="neutral" look="fill" />
    </View>
  )
}
