/**
 * EventDetailSheet — one event, read first: title in its calendar's colour, the calendar, the day and hours, the place and
 * the notes. Edit and Delete appear only when this session may write AND the calendar lists the operation; otherwise a
 * line says why the event is read-only.
 */
import React from 'react'
import { ScrollView, StyleSheet, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Button } from '../components/ui/Button.js'
import { SheetHeader } from '../components/ui/SheetHeader.js'
import { SheetModal } from '../components/ui/SheetModal.js'
import { AlignLeft, Calendar as CalendarIcon, Clock, Lock, MapPin, type LucideIcon } from '../lib/icons.js'
import { useTheme } from '../theme/theme-provider.js'
import { RADIUS, SPACING, TYPOGRAPHY, ICON } from '../theme/tokens.js'
import { eventDateLine, timeRange } from './calendar-format.js'
import type { CalendarEntry, CalendarEvent } from './calendar-types.js'

/** Why an event cannot be changed, or `null` when it can. */
export type ReadOnlyReason = 'permission' | 'source-read-only' | 'reconnect-required' | 'not-listed'

const READ_ONLY_KEYS: Readonly<Record<ReadOnlyReason, string>> = {
  permission: 'v2.calendarApp.readOnly.permission',
  'source-read-only': 'v2.calendarApp.readOnly.source-read-only',
  'reconnect-required': 'v2.calendarApp.readOnly.reconnect-required',
  'not-listed': 'v2.calendarApp.readOnly.not-listed',
}

export interface EventDetailSheetProps {
  readonly event: CalendarEvent | null
  readonly calendar: CalendarEntry | undefined
  readonly color: string
  readonly locale: string
  readonly canEdit: boolean
  readonly canDelete: boolean
  readonly readOnlyReason: ReadOnlyReason | null
  readonly onEdit: () => void
  readonly onDelete: () => void
  readonly onClose: () => void
  /** A refused or failed delete, already translated; the sheet stays open. */
  readonly error?: string | null
}

export function EventDetailSheet({ event, calendar, color, locale, canEdit, canDelete, readOnlyReason, onEdit, onDelete, onClose, error = null }: EventDetailSheetProps): React.JSX.Element {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const insets = useSafeAreaInsets()
  return (
    <SheetModal
      visible={event !== null}
      onClose={onClose}
      dialogLabel={event?.title ?? t('v2.calendarApp.title')}
      sheetStyle={[styles.sheet, { backgroundColor: colors.backgroundElevated, paddingBottom: insets.bottom + SPACING.xl }]}
    >
      {event === null ? null : (
        <>
          <SheetHeader title={event.title} onClose={onClose} testID="calendar-detail-header" />
          <ScrollView contentContainerStyle={styles.body}>
            <Fact icon={CalendarIcon} color={color} text={calendar?.name ?? t('v2.calendarApp.unknownCalendar')} swatch />
            <Fact icon={Clock} text={[eventDateLine(event, locale), timeRange(event, locale) ?? t('v2.calendarApp.allDay')].join('\n')} />
            {event.location !== undefined && event.location !== '' ? <Fact icon={MapPin} text={event.location} /> : null}
            {event.description !== undefined && event.description !== '' ? <Fact icon={AlignLeft} text={event.description} /> : null}
            {readOnlyReason !== null ? <Fact icon={Lock} text={t(READ_ONLY_KEYS[readOnlyReason])} muted /> : null}
          </ScrollView>
          {error !== null ? (
            <Text style={[styles.error, { color: colors.danger }]} testID="calendar-detail-error">
              {error}
            </Text>
          ) : null}
          {canEdit || canDelete ? (
            <View style={styles.actions}>
              {canDelete ? <Button label={t('v2.common.delete')} kind="danger" grow onPress={onDelete} testID="calendar-detail-delete" /> : null}
              {canEdit ? <Button label={t('v2.calendarApp.edit')} grow onPress={onEdit} testID="calendar-detail-edit" /> : null}
            </View>
          ) : null}
        </>
      )}
    </SheetModal>
  )
}

interface FactProps {
  readonly icon: LucideIcon
  readonly text: string
  readonly color?: string
  readonly swatch?: boolean
  readonly muted?: boolean
}

function Fact({ icon: Icon, text, color, swatch = false, muted = false }: FactProps): React.JSX.Element {
  const { colors } = useTheme()
  return (
    <View style={styles.fact}>
      <Icon size={ICON.lg} color={colors.foregroundMuted} />
      {swatch && color !== undefined ? <View style={[styles.swatch, { backgroundColor: color }]} /> : null}
      <Text style={[styles.factText, { color: muted ? colors.foregroundMuted : colors.foreground }]}>{text}</Text>
    </View>
  )
}

const SWATCH = 10

const styles = StyleSheet.create({
  sheet: { paddingHorizontal: SPACING.xl, paddingTop: SPACING.xl, gap: SPACING.lg },
  body: { gap: SPACING.lg },
  fact: { flexDirection: 'row', alignItems: 'flex-start', gap: SPACING.lg },
  swatch: { width: SWATCH, height: SWATCH, borderRadius: RADIUS.pill, marginTop: SPACING.md },
  factText: { flex: 1, fontSize: TYPOGRAPHY.size.lg, fontWeight: TYPOGRAPHY.weight.regular },
  error: { fontSize: TYPOGRAPHY.size.sm, fontWeight: TYPOGRAPHY.weight.regular },
  actions: { flexDirection: 'row', gap: SPACING.lg },
})
