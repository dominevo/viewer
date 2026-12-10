/**
 * FolderSheet — choose a folder on a node (planning#1111): a sheet with the current folder as a
 * tappable breadcrumb, its sub-folders as rows ("..": up, a row: enter) and one "Choose this folder"
 * action. A "Type a path" row under the breadcrumb opens a text field that jumps to the typed (or
 * pasted) folder — the way to a place the rows do not lead to, such as another drive of a Windows
 * node. It knows no transport: the disk arrives as a `PathSource` (the ui-library's headless path
 * model). Read-only — it creates nothing, and reports a folder only when the action is pressed.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react'
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import type { PathListing, PathSource } from '@dominevo/ui-library/headless'

import { ArrowUp, ChevronRight, FolderOpen, Pencil } from '../../lib/icons.js'
import { log } from '../../lib/logger.js'
import { useTheme } from '../../theme/theme-provider.js'
import { CONTROL, ICON, RADIUS, SPACING, TYPOGRAPHY } from '../../theme/tokens.js'
import { Button } from './Button.js'
import { canChoose, folderCrumbs, startLocation, typedLocation, upLocation, type FolderLocation } from './folder-sheet-model.js'
import { MenuRow } from './MenuRow.js'
import { SheetHeader } from './SheetHeader.js'
import { SheetModal } from './SheetModal.js'

export interface FolderSheetProps {
  readonly visible: boolean
  readonly onClose: () => void
  readonly source: PathSource
  /** The folder the sheet opens on; empty opens at the top. */
  readonly value: string
  /** The chosen folder's absolute path. The sheet does not close itself. */
  readonly onChoose: (path: string) => void
  /** Another message for a source that cannot be browsed at all (its error's `name`). */
  readonly unavailableErrorName?: string
  readonly testID?: string
}

type Failure = 'unavailable' | 'failed'

interface Shown {
  readonly location: FolderLocation
  /** The folder's listing; `null` on the list of roots. */
  readonly listing: PathListing | null
}

export function FolderSheet({ visible, onClose, source, value, onChoose, unavailableErrorName, testID = 'folder-sheet' }: FolderSheetProps): React.JSX.Element {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const [roots, setRoots] = useState<readonly string[]>([])
  const [shown, setShown] = useState<Shown | null>(null)
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<Failure | null>(null)
  /** The path being typed; `null` while the "Type a path" row is closed. */
  const [typed, setTyped] = useState<string | null>(null)
  /** Only the latest navigation may land: a slow listing must not replace a newer one. */
  const turn = useRef(0)

  const fail = useCallback(
    (error: unknown): void => {
      const known = error instanceof Error
      log.warn('folder-sheet', 'browse failed', { message: known ? error.message : String(error) })
      setFailure(known && unavailableErrorName !== undefined && error.name === unavailableErrorName ? 'unavailable' : 'failed')
    },
    [unavailableErrorName],
  )

  const go = useCallback(
    async (location: FolderLocation): Promise<boolean> => {
      const mine = ++turn.current
      setFailure(null)
      if (location.kind === 'roots') {
        setShown({ location, listing: null })
        setBusy(false)
        return true
      }
      setBusy(true)
      try {
        const listing = await source.browse(location.path)
        if (mine !== turn.current) return false
        setShown({ location: { kind: 'folder', path: listing.path }, listing })
        return true
      } catch (error: unknown) {
        if (mine === turn.current) fail(error)
        return false
      } finally {
        if (mine === turn.current) setBusy(false)
      }
    },
    [source, fail],
  )

  // Opening reads the roots, then the stored folder; a stored folder that no longer opens falls back to the top.
  useEffect(() => {
    if (!visible) return
    const mine = ++turn.current
    setShown(null)
    setFailure(null)
    setTyped(null)
    setBusy(true)
    void (async () => {
      try {
        const found = await source.roots()
        if (mine !== turn.current) return
        setRoots(found)
        const start = startLocation(value, found)
        const opened = await go(start)
        if (!opened && start.kind === 'folder' && value.trim() !== '') await go(startLocation('', found))
      } catch (error: unknown) {
        if (mine !== turn.current) return
        fail(error)
        setBusy(false)
      }
    })()
    // `value` seeds only the opening; the sheet is re-read when it opens or its source changes.
  }, [visible, source]) // eslint-disable-line react-hooks/exhaustive-deps

  // A typed path that opens closes the field; one that does not keeps it, with the reason below it.
  const jump = (): void => {
    const target = typedLocation(typed ?? '')
    if (target === null) return
    void go(target).then((opened) => (opened ? setTyped(null) : undefined))
  }

  const folder = shown?.location.kind === 'folder' ? shown.location.path : null
  const up = folder === null ? null : upLocation(folder, roots)
  const crumbs = folder === null ? [] : folderCrumbs(folder, roots)
  const entries = shown === null ? [] : shown.listing === null ? roots.map((root) => ({ name: root, path: root })) : shown.listing.entries
  const chevron = <ChevronRight size={ICON.md} color={colors.foregroundSubtle} />

  return (
    <SheetModal visible={visible} onClose={onClose} testID={testID} sheetStyle={[styles.sheet, { backgroundColor: colors.backgroundElevated }]}>
      <SheetHeader title={t('v2.folderSheet.title')} onClose={onClose} />
      {crumbs.length > 0 ? (
        <View style={styles.crumbs} accessibilityLabel={t('v2.folderSheet.current')} testID={`${testID}-crumbs`}>
          {crumbs.map((crumb, index) => {
            const here = index === crumbs.length - 1
            return (
              <React.Fragment key={crumb.path}>
                {index > 0 ? <ChevronRight size={ICON.sm} color={colors.foregroundSubtle} /> : null}
                <Pressable accessibilityRole="button" accessibilityState={{ selected: here }} disabled={here} onPress={() => void go({ kind: 'folder', path: crumb.path })} style={styles.crumb}>
                  <Text numberOfLines={1} style={[styles.crumbText, { color: here ? colors.foreground : colors.primary }]}>{crumb.label}</Text>
                </Pressable>
              </React.Fragment>
            )
          })}
        </View>
      ) : shown !== null ? (
        <Text style={[styles.note, { color: colors.foregroundSubtle }]}>{t('v2.folderSheet.roots')}</Text>
      ) : null}
      {shown !== null || failure !== null ? (
        typed === null ? (
          <MenuRow icon={Pencil} label={t('v2.folderSheet.typePath')} onPress={() => setTyped(folder ?? '')} testID={`${testID}-type`} />
        ) : (
          <View style={styles.typeRow}>
            <TextInput
              value={typed}
              onChangeText={setTyped}
              onSubmitEditing={jump}
              autoFocus
              autoCapitalize="none"
              autoCorrect={false}
              returnKeyType="go"
              accessibilityLabel={t('v2.folderSheet.typePath')}
              testID={`${testID}-path`}
              style={[styles.typeInput, { color: colors.foreground, backgroundColor: colors.surface, borderColor: colors.border }]}
            />
            <Button label={t('v2.folderSheet.go')} kind="secondary" disabled={typedLocation(typed) === null} busy={busy} onPress={jump} testID={`${testID}-go`} />
          </View>
        )
      ) : null}
      {failure !== null ? <Text style={[styles.note, { color: colors.danger }]} testID={`${testID}-error`}>{t(failure === 'unavailable' ? 'v2.folderSheet.unavailable' : 'v2.folderSheet.failed')}</Text> : null}
      <ScrollView style={styles.list} contentContainerStyle={styles.rows} keyboardShouldPersistTaps="handled">
        {up !== null ? <MenuRow icon={ArrowUp} label={t('v2.folderSheet.parent')} onPress={() => void go(up)} testID={`${testID}-up`} /> : null}
        {entries.map((entry) => (
          <MenuRow key={entry.path} icon={FolderOpen} label={entry.name} trailing={chevron} onPress={() => void go({ kind: 'folder', path: entry.path })} />
        ))}
        {busy ? <ActivityIndicator color={colors.foregroundMuted} style={styles.busy} /> : null}
        {!busy && shown !== null && failure === null && entries.length === 0 ? <Text style={[styles.note, { color: colors.foregroundSubtle }]}>{t('v2.folderSheet.empty')}</Text> : null}
      </ScrollView>
      <View style={[styles.footer, { borderTopColor: colors.borderSubtle }]}>
        <Button label={t('v2.folderSheet.choose')} grow disabled={!canChoose(folder, typed, busy)} onPress={() => (folder === null ? undefined : onChoose(folder))} testID={`${testID}-choose`} />
      </View>
    </SheetModal>
  )
}

const styles = StyleSheet.create({
  sheet: { maxHeight: '85%', borderTopLeftRadius: RADIUS.xl, borderTopRightRadius: RADIUS.xl, paddingHorizontal: SPACING.md, paddingTop: SPACING.md },
  crumbs: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: SPACING.xs, paddingHorizontal: SPACING.xl, paddingVertical: SPACING.sm },
  crumb: { minHeight: CONTROL.sm, justifyContent: 'center', flexShrink: 1 },
  crumbText: { fontSize: TYPOGRAPHY.size.md, fontWeight: TYPOGRAPHY.weight.medium },
  typeRow: { flexDirection: 'row', alignItems: 'center', gap: SPACING.md, paddingHorizontal: SPACING.xl, paddingVertical: SPACING.sm },
  typeInput: { flex: 1, minWidth: 0, borderWidth: 1, borderRadius: RADIUS.md, paddingHorizontal: SPACING.md, paddingVertical: SPACING.md, fontSize: TYPOGRAPHY.size.lg },
  note: { fontSize: TYPOGRAPHY.size.md, paddingHorizontal: SPACING.xl, paddingVertical: SPACING.sm },
  list: { flexGrow: 0, minHeight: CONTROL.lg * 4 },
  rows: { paddingVertical: SPACING.sm },
  busy: { paddingVertical: SPACING.md },
  footer: { flexDirection: 'row', paddingHorizontal: SPACING.xl, paddingVertical: SPACING.lg, borderTopWidth: 1 },
})
