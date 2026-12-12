/**
 * JobProgress — one long-running operation: queued, running (a bar when the size is known,
 * a sweep when it is not), succeeded, or failed with the error by name and a retry. The state
 * machine is `job-progress-model.ts`; this only draws it.
 */
import React, { useState } from 'react'
import { StyleSheet, Text, View, type LayoutChangeEvent } from 'react-native'
import { useTranslation } from 'react-i18next'
import { Check, Clock, RefreshCw, XCircle } from '../../lib/icons.js'
import { useTheme } from '../../theme/theme-provider.js'
import { RADIUS, SPACING, TABULAR, TYPOGRAPHY } from '../../theme/tokens.js'
import { Button } from './Button.js'
import { jobPercent, type JobState } from './job-progress-model.js'
import { ProgressStrip } from './ProgressStrip.js'

export interface JobProgressProps {
  /** What the job does (`Update addon-pipeline`). */
  readonly title: string
  readonly state: JobState
  /** Offered on a failed job. */
  readonly onRetry?: () => void
  readonly testID?: string
}

const BAR_HEIGHT = 6

export function JobProgress({ title, state, onRetry, testID }: JobProgressProps): React.JSX.Element {
  const { colors } = useTheme()
  const { t } = useTranslation()
  const [width, setWidth] = useState(0)
  const percent = jobPercent(state)
  const word = t(`v2.kit.job.${state.kind}`, { defaultValue: state.kind })
  const spoken = percent !== null && state.kind === 'running' ? `${word} ${String(percent)}%` : word
  const iconColor = state.kind === 'succeeded' ? colors.success : state.kind === 'failed' ? colors.danger : colors.foregroundMuted
  const Icon = state.kind === 'succeeded' ? Check : state.kind === 'failed' ? XCircle : state.kind === 'running' ? RefreshCw : Clock
  return (
    <View
      testID={testID}
      accessible
      accessibilityLabel={`${title}: ${spoken}${state.kind === 'failed' ? `, ${state.error.name}` : ''}`}
      style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}
    >
      <View style={styles.head}>
        <Icon size={16} color={iconColor} />
        <Text numberOfLines={1} style={[styles.title, { color: colors.foreground }]}>{title}</Text>
        <Text style={[styles.state, TABULAR, { color: iconColor }]}>{percent !== null && state.kind === 'running' ? `${String(percent)}%` : word}</Text>
      </View>
      {state.kind === 'running' ? (
        <View onLayout={(e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width)}>
          <ProgressStrip progress={state.progress} width={width} color={colors.primary} trackColor={colors.border} height={BAR_HEIGHT} />
        </View>
      ) : null}
      {state.kind === 'failed' ? (
        <View style={styles.error}>
          <Text selectable style={[styles.errorName, { color: colors.danger }]}>{state.error.name}</Text>
          {state.error.message !== undefined ? <Text selectable style={[styles.errorMessage, { color: colors.foregroundMuted }]}>{state.error.message}</Text> : null}
          {onRetry !== undefined ? <Button label={t('common.retry')} kind="secondary" onPress={onRetry} /> : null}
        </View>
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  card: { padding: SPACING.lg, gap: SPACING.lg, borderRadius: RADIUS.xl, borderWidth: StyleSheet.hairlineWidth },
  head: { flexDirection: 'row', alignItems: 'center', gap: SPACING.md },
  title: { flex: 1, minWidth: 0, fontSize: TYPOGRAPHY.size.md, fontWeight: TYPOGRAPHY.weight.medium },
  state: { fontSize: TYPOGRAPHY.size.sm, fontWeight: TYPOGRAPHY.weight.bold },
  error: { gap: SPACING.md },
  errorName: { fontSize: TYPOGRAPHY.size.md, fontWeight: TYPOGRAPHY.weight.bold },
  errorMessage: { fontSize: TYPOGRAPHY.size.sm },
})
