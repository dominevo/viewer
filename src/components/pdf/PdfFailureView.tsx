/** PdfFailureView — why a PDF is not on the screen, and what the person can do about it. */
import React from 'react'
import { useTranslation } from 'react-i18next'

import { formatBytes } from '../../data/export-format.js'
import { FileText, FileX, Lock, TriangleAlert, type LucideIcon } from '../../lib/icons.js'
import { EmptyState } from '../ui/EmptyState.js'
import { mayRetry, type PdfFailure } from './pdf-view-model.js'

export interface PdfAction {
  readonly label: string
  readonly onPress: () => void
}

export interface PdfFailureViewProps {
  readonly failure: PdfFailure
  readonly onRetry: () => void
  readonly actions?: readonly PdfAction[]
  readonly text?: string
  readonly testID?: string
}

const ICONS: Record<PdfFailure['why'], LucideIcon> = {
  damaged: FileX,
  password: Lock,
  tooManyPages: FileText,
  tooLarge: FileText,
  failed: TriangleAlert,
  unreachable: TriangleAlert,
}

/** `25 MB`, not `25.0 MB`. */
function wholeSize(bytes: number | null): string {
  return formatBytes(bytes).replace('.0 ', ' ')
}

export function PdfFailureView({ failure, onRetry, actions = [], text, testID }: PdfFailureViewProps): React.JSX.Element {
  const { t } = useTranslation()
  const sizes =
    failure.why === 'tooLarge' ? { size: wholeSize(failure.size), limit: wholeSize(failure.limit) } : {}
  const key = failure.why === 'tooLarge' && failure.size === null ? 'tooLargeUnknown' : failure.why
  const retry = mayRetry(failure)
  const all = retry ? [{ label: t('common.retry'), onPress: onRetry }, ...actions] : actions
  return (
    <EmptyState
      icon={ICONS[failure.why]}
      tone={retry || failure.why === 'damaged' ? 'danger' : 'neutral'}
      title={t(`v2.kit.pdf.failed.${key}.title`)}
      body={text ?? t(`v2.kit.pdf.failed.${key}.body`, sizes)}
      action={all[0]}
      secondaryAction={all[1]}
      testID={testID}
    />
  )
}
