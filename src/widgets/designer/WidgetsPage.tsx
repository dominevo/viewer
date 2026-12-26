/**
 * Settings → Widgets & complications (planning#1353): the designs the Home Screen widgets and the watch face
 * complications draw. A list with Create under it; a row opens the edit form. iOS only (the page is not listed
 * elsewhere).
 */
import React, { useState } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'

import { CatalogIcon } from '../../components/CatalogIcon.js'
import { Button } from '../../components/ui/Button.js'
import { EmptyState } from '../../components/ui/EmptyState.js'
import { KitScreenScroll } from '../../components/ui/KitScreenScroll.js'
import { Row } from '../../components/ui/Row.js'
import { useConfirm } from '../../components/ui/confirm.js'
import { Section } from '../../components/ui/Section.js'
import { useAccountSyncStore } from '../../account/account-sync-store.js'
import { LayoutGrid } from '../../lib/icons.js'
import { useTheme } from '../../theme/theme-provider.js'
import { SCREEN_GUTTER, SPACING, TYPOGRAPHY } from '../../theme/tokens.js'
import { useServerScopeStore } from '../../store/server-scope.js'
import { useWidgetDesignsStore, WIDGET_DESIGNS_MAX } from '../../store/widget-designs-store.js'
import { indexResolved } from '../../components/device-value-picker/device-value-picker-model.js'
import { useResolvedDevices } from '../../components/device-value-picker/use-device-search.js'
import { designIconKey } from './preview-content.js'
import { GridPresetsPage } from '../grid-presets/GridPresetsPage.js'
import { GridPresetsSection } from '../grid-presets/GridPresetsSection.js'
import { LockCalendarPage } from '../lock-calendar/LockCalendarPage.js'
import { LockCalendarSection } from '../lock-calendar/LockCalendarSection.js'
import { CreateFlow } from './create/CreateFlow.js'
import { WatchDesignsRow } from './WatchDesignsRow.js'
import { WIDGET_PLACES, type WidgetPlace } from './create-flow.js'
import {
  copyOf,
  designIdsOf,
  draftFromRaw,
  listWithout,
  refusedOf,
  type RefusedDesign,
  newDesignId,
  newDraft,
  type WidgetDraft,
} from './widget-draft.js'
import { listReadyToWrite, planSave } from './widget-save.js'

interface Entry {
  readonly draft: WidgetDraft
}

/** The entries of the raw list this build can read, in order; the rest stay in the list, untouched, and out of sight. */
function entriesOf(raw: unknown): readonly Entry[] {
  const list: readonly unknown[] = Array.isArray(raw) ? raw : []
  return list.flatMap((item) => {
    const draft = draftFromRaw(item)
    return draft === null ? [] : [{ draft }]
  })
}

interface Editing {
  readonly draft: WidgetDraft
  readonly existing: boolean
  readonly copy?: boolean
}

export function WidgetsPage(): React.JSX.Element {
  const { t } = useTranslation()
  const raw = useWidgetDesignsStore((s) => s.raw)
  const syncStatus = useAccountSyncStore((s) => s.status)
  const { colors } = useTheme()
  const [editing, setEditing] = useState<Editing | null>(null)
  const [lockCalendarOpen, setLockCalendarOpen] = useState(false)
  const [gridPresetsOpen, setGridPresetsOpen] = useState(false)
  const hubKey = useServerScopeStore((s) => s.serverId)
  const ready = listReadyToWrite(raw, syncStatus, hubKey)
  // The hub answered with a failure and nothing is cached: say so instead of loading forever.
  const offline = !ready && syncStatus.state === 'error'
  const entries = entriesOf(raw)
  const refused = refusedOf(raw)
  // The limit counts what the page lists: a design it cannot draw is listed too, so it can be deleted.
  const full = entries.length + refused.length >= WIDGET_DESIGNS_MAX
  const listed = entries.length + refused.length

  if (lockCalendarOpen) return <LockCalendarPage onBack={() => setLockCalendarOpen(false)} />

  if (gridPresetsOpen) return <GridPresetsPage onBack={() => setGridPresetsOpen(false)} />

  if (editing !== null) {
    return (
      <CreateFlow
        key={editing.draft.id}
        initial={editing.draft}
        existing={editing.existing}
        copy={editing.copy === true}
        {...(editing.existing && !full ? { onDuplicate: () => setEditing({ draft: copyOf(editing.draft, newDesignId(designIdsOf(raw)), entries.map((entry) => entry.draft.name)), existing: false, copy: true }) } : {})}
        onSave={(draft) => {
          const store = useWidgetDesignsStore.getState()
          const plan = planSave(store.raw, listReadyToWrite(store.raw, useAccountSyncStore.getState().status, useServerScopeStore.getState().serverId), draft)
          if (plan.kind !== 'ok') return plan.kind
          store.setDesigns(plan.list)
          return 'saved'
        }}
        onDelete={() => {
          useWidgetDesignsStore.getState().setDesigns(listWithout(useWidgetDesignsStore.getState().raw, editing.draft.id))
          setEditing(null)
        }}
        onClose={() => setEditing(null)}
      />
    )
  }

  const create = (): void => setEditing({ draft: newDraft(newDesignId(designIdsOf(raw))), existing: false })

  return (
    <KitScreenScroll contentContainerStyle={styles.content} testID="widgets-page">
      {listed === 0 && !ready ? (
        <EmptyState
          icon={LayoutGrid}
          title={offline ? t('v2.widgets.list.offlineTitle') : t('v2.widgets.list.notReadyTitle')}
          body={offline ? t('v2.widgets.list.offlineBody') : t('v2.widgets.list.notReadyBody')}
          testID="widgets-not-ready"
        />
      ) : listed === 0 ? (
        <EmptyState
          icon={LayoutGrid}
          title={t('v2.widgets.list.emptyTitle')}
          body={t('v2.widgets.list.emptyBody')}
          action={{ label: t('v2.widgets.list.create'), onPress: create, testID: 'widgets-create' }}
          testID="widgets-empty"
        />
      ) : (
        <>
          {WIDGET_PLACES.map((place) => (
            <PlaceSection key={place} place={place} entries={entries.filter((entry) => entry.draft.place === place)} onOpen={(draft) => setEditing({ draft, existing: true })} />
          ))}
          {entries.some((entry) => entry.draft.place === 'watch') ? <WatchDesignsRow /> : null}
          <RefusedSection refused={refused} />
          <View style={styles.create}>
            <Button label={t('v2.widgets.list.create')} onPress={create} disabled={full || !ready} testID="widgets-create" />
            {full ? (
              <Text style={[styles.note, { color: colors.foregroundMuted }]} testID="widgets-full-note">
                {t('v2.widgets.list.full', { max: WIDGET_DESIGNS_MAX })}
              </Text>
            ) : null}
          </View>
        </>
      )}
      <GridPresetsSection onOpen={() => setGridPresetsOpen(true)} />
      <LockCalendarSection onOpen={() => setLockCalendarOpen(true)} />
    </KitScreenScroll>
  )
}

function PlaceSection({
  place,
  entries,
  onOpen,
}: {
  readonly place: WidgetPlace
  readonly entries: readonly Entry[]
  readonly onOpen: (draft: WidgetDraft) => void
}): React.JSX.Element | null {
  const { t } = useTranslation()
  const { colors } = useTheme()
  // The same fallback as the editor: a design with no icon of its own draws its first device's type icon.
  const resolved = useResolvedDevices(
    entries.flatMap(({ draft }) => (draft.bindings[0] === undefined ? [] : [draft.bindings[0].deviceId])),
    undefined,
  )
  const { byId } = indexResolved(resolved.result)
  if (entries.length === 0) return null
  return (
    <Section title={t(`v2.widgets.create.where.${place}.title`)} testID={`widgets-place-${place}`}>
      {entries.map(({ draft }, index) => (
        <Row
          key={draft.id}
          label={draft.name}
          description={`${t(`v2.widgets.create.type.${draft.type}.title`)} · ${draft.families.map((family) => t(`v2.widgets.family.${family}`)).join(', ')}`}
          leading={
            <CatalogIcon
              iconKey={designIconKey(draft.icon, draft.bindings[0] === undefined ? undefined : byId.get(draft.bindings[0].deviceId)?.type)}
              size={20}
              color={colors.foreground}
            />
          }
          onPress={() => onOpen(draft)}
          last={index === entries.length - 1}
          testID={`widget-row-${draft.id}`}
        />
      ))}
    </Section>
  )
}

function RefusedSection({ refused }: { readonly refused: readonly RefusedDesign[] }): React.JSX.Element | null {
  const { t } = useTranslation()
  const confirm = useConfirm()
  if (refused.length === 0) return null
  const remove = async (design: RefusedDesign): Promise<void> => {
    const name = design.name.trim() === '' ? t('v2.widgets.unnamed') : design.name.trim()
    const yes = await confirm({ title: t('v2.widgets.deleteTitle', { name }), message: t('v2.widgets.deleteMessage'), confirmLabel: t('v2.widgets.delete'), destructive: true })
    if (yes) useWidgetDesignsStore.getState().setDesigns(listWithout(useWidgetDesignsStore.getState().raw, design.id))
  }
  return (
    <Section title={t('v2.widgets.create.refused.title')} testID="widgets-refused">
      {refused.map((design, index) => (
        <Row
          key={design.id}
          label={design.name.trim() === '' ? t('v2.widgets.unnamed') : design.name}
          description={t('v2.widgets.create.refused.note')}
          right={<Button kind="danger" label={t('v2.widgets.delete')} onPress={() => void remove(design)} testID={`widget-refused-delete-${design.id}`} />}
          last={index === refused.length - 1}
          testID={`widget-refused-${design.id}`}
        />
      ))}
    </Section>
  )
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: SCREEN_GUTTER, paddingTop: SPACING.xl, paddingBottom: SPACING['3xl'], gap: SPACING['2xl'] },
  create: { alignItems: 'stretch', gap: SPACING.md },
  note: { fontSize: TYPOGRAPHY.size.sm },
})
