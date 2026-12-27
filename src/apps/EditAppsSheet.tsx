/**
 * EditAppsSheet — order and hide the shell's apps (planning#1238). A vertical list of EVERY app the hub
 * offers: a grip to drag, Move up / Move down for those who cannot drag, the app's icon and name, and a
 * Switch for its visibility (the Viewer's is on and disabled: it can never be hidden). The edits are a
 * DRAFT: Done saves them to the account (`app-prefs-store`), Cancel and the backdrop discard them, and
 * "Reset to default" puts the hub's order back in the draft. The rules are `app-prefs.ts`.
 */
import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import DraggableFlatList, { ScaleDecorator, type RenderItemParams } from 'react-native-draggable-flatlist'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import { ConfirmFooter } from '../components/ui/Button.js'
import { SheetHeader } from '../components/ui/SheetHeader.js'
import { SheetModal } from '../components/ui/SheetModal.js'
import { ToggleRow } from '../components/ui/ToggleRow.js'
import { hapticTap } from '../lib/haptics.js'
import { ChevronDown, ChevronUp, GripVertical } from '../lib/icons.js'
import { useAppPrefsStore } from '../store/app-prefs-store.js'
import { useTheme } from '../theme/theme-provider.js'
import { RADIUS, SPACING, TYPOGRAPHY } from '../theme/tokens.js'
import { AppIconView } from './AppIconView.js'
import {
  APP_PREFS_DEFAULTS,
  applyPrefsDraft,
  draftOf,
  moveInDraft,
  reorderDraft,
  setDraftHidden,
  type AppPrefsDraft,
} from './app-prefs.js'
import { useEditAppsStore } from './edit-apps-store.js'
import type { ShellApp } from './shell-model.js'
import { useShellApps } from './use-shell.js'

const ICON_SIZE = 24

interface RowProps {
  readonly app: ShellApp
  readonly shown: boolean
  readonly canUp: boolean
  readonly canDown: boolean
  readonly drag: () => void
  readonly isActive: boolean
  readonly onMove: (id: string, delta: -1 | 1) => void
  readonly onShown: (id: string, shown: boolean) => void
}

function Mover({ label, disabled, onPress, children, testID }: {
  readonly label: string
  readonly disabled: boolean
  readonly onPress: () => void
  readonly children: React.ReactNode
  readonly testID: string
}): React.JSX.Element {
  return (
    <Pressable
      testID={testID}
      onPress={() => {
        hapticTap()
        onPress()
      }}
      disabled={disabled}
      hitSlop={6}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      style={disabled ? styles.moverOff : null}
    >
      {children}
    </Pressable>
  )
}

const AppRow = React.memo(function AppRow({ app, shown, canUp, canDown, drag, isActive, onMove, onShown }: RowProps): React.JSX.Element {
  const { t } = useTranslation()
  const { colors } = useTheme()
  return (
    <ScaleDecorator>
      <View style={styles.cell}>
        <View
          testID={`edit-apps-row-${app.id}`}
          style={[styles.row, { backgroundColor: isActive ? colors.surfaceHover : colors.surface, borderColor: colors.border }]}
        >
          <Pressable
            testID={`edit-apps-grip-${app.id}`}
            onPressIn={() => {
              hapticTap()
              drag()
            }}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel={t('v2.apps.dragHandle', { name: app.label })}
          >
            <GripVertical size={20} color={colors.foregroundMuted} />
          </Pressable>
          <AppIconView icon={app.icon} addonId={app.addonId} size={ICON_SIZE} color={shown ? colors.foreground : colors.foregroundSubtle} />
          <View style={styles.toggle}>
            <ToggleRow
              label={app.label}
              description={app.hosted ? t('v2.apps.alwaysShown') : undefined}
              value={shown}
              disabled={app.hosted}
              onValueChange={(next) => onShown(app.id, next)}
              switchTestID={`edit-apps-switch-${app.id}`}
              switchAccessibilityLabel={t('v2.apps.showApp', { name: app.label })}
              accessory={
                <View style={styles.movers}>
                  <Mover testID={`edit-apps-up-${app.id}`} label={t('v2.apps.moveUp', { name: app.label })} disabled={!canUp} onPress={() => onMove(app.id, -1)}>
                    <ChevronUp size={18} color={colors.foregroundMuted} />
                  </Mover>
                  <Mover testID={`edit-apps-down-${app.id}`} label={t('v2.apps.moveDown', { name: app.label })} disabled={!canDown} onPress={() => onMove(app.id, 1)}>
                    <ChevronDown size={18} color={colors.foregroundMuted} />
                  </Mover>
                </View>
              }
              last
            />
          </View>
        </View>
      </View>
    </ScaleDecorator>
  )
})

export function EditAppsSheet(): React.JSX.Element | null {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const insets = useSafeAreaInsets()
  const open = useEditAppsStore((s) => s.open)
  const close = useEditAppsStore((s) => s.closeSheet)
  const shell = useShellApps()
  const prefs = useAppPrefsStore((s) => s.prefs)
  const setPrefs = useAppPrefsStore((s) => s.setPrefs)
  const [draft, setDraft] = useState<AppPrefsDraft>({ order: [], hidden: [] })

  // The draft starts from what is saved each time the sheet opens, never from a previous, discarded edit.
  useEffect(() => {
    if (open) setDraft(draftOf(shell.allApps, prefs))
    // Only the opening resets the draft: a hub refresh while editing must not wipe it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  const byId = useMemo(() => new Map(shell.allApps.map((app) => [app.id, app])), [shell.allApps])
  const rows = useMemo(
    () => draft.order.flatMap((id) => {
      const app = byId.get(id)
      return app === undefined ? [] : [app]
    }),
    [draft.order, byId],
  )
  const onMove = useCallback((id: string, delta: -1 | 1) => setDraft((d) => moveInDraft(d, id, delta)), [])
  const onShown = useCallback((id: string, shown: boolean) => setDraft((d) => setDraftHidden(d, id, !shown)), [])
  const onDragEnd = useCallback(({ data }: { data: ShellApp[] }) => setDraft((d) => reorderDraft(d, data.map((app) => app.id))), [])
  const onDone = (): void => {
    setPrefs(applyPrefsDraft(shell.allApps, prefs, draft))
    close()
  }
  const onReset = (): void => setDraft(draftOf(shell.allApps, APP_PREFS_DEFAULTS))

  const renderItem = useCallback(
    ({ item, drag, isActive }: RenderItemParams<ShellApp>) => {
      const index = draft.order.indexOf(item.id)
      return (
        <AppRow
          app={item}
          shown={!draft.hidden.includes(item.id) || item.hosted}
          canUp={index > 0}
          canDown={index >= 0 && index < draft.order.length - 1}
          drag={drag}
          isActive={isActive}
          onMove={onMove}
          onShown={onShown}
        />
      )
    },
    [draft, onMove, onShown],
  )

  return (
    <SheetModal visible={open} onClose={close} testID="edit-apps-sheet" sheetStyle={[styles.sheet, { backgroundColor: colors.backgroundElevated, paddingBottom: insets.bottom + SPACING.xl }]}>
      <SheetHeader title={t('v2.apps.editApps')} onClose={close} />
      <Text style={[styles.hint, { color: colors.foregroundMuted }]}>{t('v2.apps.editAppsHint')}</Text>
      <DraggableFlatList
        data={rows}
        keyExtractor={(app) => app.id}
        renderItem={renderItem}
        onDragEnd={onDragEnd}
        activationDistance={8}
        containerStyle={styles.list}
      />
      <Pressable testID="edit-apps-reset" onPress={onReset} accessibilityRole="button" style={styles.reset}>
        <Text style={[styles.resetText, { color: colors.primary }]}>{t('v2.apps.resetToDefault')}</Text>
      </Pressable>
      <ConfirmFooter
        testID="edit-apps-footer"
        cancelLabel={t('v2.apps.editAppsCancel')}
        onCancel={close}
        confirmLabel={t('v2.apps.editAppsDone')}
        onConfirm={onDone}
      />
    </SheetModal>
  )
}

const styles = StyleSheet.create({
  sheet: { padding: SPACING.xl, gap: SPACING.lg, borderTopLeftRadius: RADIUS.xl, borderTopRightRadius: RADIUS.xl },
  hint: { fontSize: TYPOGRAPHY.size.sm },
  list: { flexShrink: 1 },
  // The space belongs to the row: the list moves rows by their measured height, and a `gap` between them is not in it.
  cell: { paddingBottom: SPACING.sm },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.lg,
    borderWidth: 1,
    borderRadius: RADIUS.md,
    paddingLeft: SPACING.lg,
  },
  toggle: { flex: 1, minWidth: 0 },
  movers: { flexDirection: 'row', alignItems: 'center', gap: SPACING.md },
  moverOff: { opacity: 0.3 },
  reset: { alignSelf: 'center', paddingVertical: SPACING.sm },
  resetText: { fontSize: TYPOGRAPHY.size.md, fontWeight: TYPOGRAPHY.weight.medium },
})
