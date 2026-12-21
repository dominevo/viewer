/**
 * CalendarsList — the hub's calendars, each with a switch (shown on this device) and a colour. Both choices live on
 * this device: the hub's own preference call is for administrators, so nothing here is written to the hub. Shared by the
 * phone's Calendars page and the wide layout's side panel.
 */
import React, { useState } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Section } from '../components/ui/Section.js'
import { SheetHeader } from '../components/ui/SheetHeader.js'
import { SheetModal } from '../components/ui/SheetModal.js'
import { SwatchGrid } from '../components/ui/SwatchGrid.js'
import { ToggleRow } from '../components/ui/ToggleRow.js'
import { useTheme } from '../theme/theme-provider.js'
import { CONTROL, RADIUS, SPACING, TYPOGRAPHY } from '../theme/tokens.js'
import { PALETTE_LABEL_KEYS } from './calendar-messages.js'
import { CALENDAR_PALETTE, slotColor, slotFor, type CalendarPaletteSlot } from './calendar-palette.js'
import { isHidden } from './calendar-prefs.js'
import { useCalendarPrefsStore } from './calendar-prefs-store.js'
import type { CalendarEntry } from './calendar-types.js'
import { SOURCE_KEYS } from './EventFormSheet.js'
import { useCalendarPrefs } from './use-calendar-data.js'

export function CalendarsList({ calendars }: { readonly calendars: readonly CalendarEntry[] }): React.JSX.Element {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const insets = useSafeAreaInsets()
  const prefs = useCalendarPrefs()
  const setHidden = useCalendarPrefsStore((s) => s.setHidden)
  const setSlot = useCalendarPrefsStore((s) => s.setSlot)
  const [coloring, setColoring] = useState<CalendarEntry | null>(null)
  const swatches = CALENDAR_PALETTE.map((slot) => ({ id: slot, color: slotColor(slot, colors), label: t(PALETTE_LABEL_KEYS[slot]) }))
  return (
    <>
      {/* save-discard: a device display preference (which calendars this phone shows, in which colour), applies at once */}
      <Section bare>
        {calendars.map((calendar, index) => {
          const color = slotColor(slotFor(calendar.color, prefs.calendars[calendar.id]?.slot), colors)
          const writable = calendar.writes.length > 0
          const reconnect = calendar.writesBlocked?.reason === 'reconnect-required'
          return (
            <ToggleRow
              key={calendar.id}
              label={calendar.name}
              description={[t(SOURCE_KEYS[calendar.source]), writable ? null : t('v2.calendarApp.readOnly.badge')].filter((part) => part !== null).join(' · ')}
              value={!isHidden(prefs, calendar.id)}
              onValueChange={(shown) => setHidden(calendar.id, !shown)}
              last={index === calendars.length - 1}
              detail={reconnect ? <Text style={[styles.reconnect, { color: colors.warning }]}>{t('v2.calendarApp.readOnly.reconnect-required')}</Text> : undefined}
              accessory={
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={t('v2.calendarApp.colourOf', { name: calendar.name })}
                  onPress={() => setColoring(calendar)}
                  testID={`calendar-colour-${calendar.id}`}
                  style={[styles.swatch, { backgroundColor: color }]}
                />
              }
            />
          )
        })}
      </Section>
      <Text style={[styles.caption, { color: colors.foregroundMuted }]}>{t('v2.calendarApp.onThisDevice')}</Text>
      <SheetModal
        visible={coloring !== null}
        onClose={() => setColoring(null)}
        dialogLabel={t('v2.calendarApp.colour')}
        sheetStyle={[styles.sheet, { backgroundColor: colors.backgroundElevated, paddingBottom: insets.bottom + SPACING.xl }]}
      >
        <SheetHeader title={coloring?.name ?? t('v2.calendarApp.colour')} onClose={() => setColoring(null)} />
        <SwatchGrid<CalendarPaletteSlot>
          swatches={swatches}
          selected={coloring === null ? undefined : slotFor(coloring.color, prefs.calendars[coloring.id]?.slot)}
          onSelect={(slot) => {
            if (coloring !== null) setSlot(coloring.id, slot)
            setColoring(null)
          }}
        />
      </SheetModal>
    </>
  )
}

const styles = StyleSheet.create({
  caption: { fontSize: TYPOGRAPHY.size.sm, fontWeight: TYPOGRAPHY.weight.regular },
  reconnect: { fontSize: TYPOGRAPHY.size.sm, fontWeight: TYPOGRAPHY.weight.medium },
  swatch: { width: CONTROL.sm, height: CONTROL.sm, borderRadius: RADIUS.pill },
  sheet: { paddingHorizontal: SPACING.xl, paddingTop: SPACING.xl, gap: SPACING.lg },
})
