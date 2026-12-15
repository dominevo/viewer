/**
 * ShareSheet — "Send to…": the hub apps that take the files the person just shared to Dominevo (planning#1264).
 *
 * The files are only READ here (names and sizes); the app a person picks adopts them (`useKitSharedFiles`) and owns
 * their lifetime. Closing the sheet without a pick deletes the inbox: nothing else would.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react'
import { ScrollView, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'

import { useAppStore } from '../apps/app-store.js'
import { AppIconView } from '../apps/AppIconView.js'
import { PickerSheet } from '../components/ui/PickerSheet.js'
import { Row } from '../components/ui/Row.js'
import { SheetIconButton } from '../components/ui/SheetHeader.js'
import { useAppCatalog } from '../data/use-apps.js'
import { X } from '../lib/icons.js'
import { useTheme } from '../theme/theme-provider.js'
import { SPACING } from '../theme/tokens.js'
import { deleteInbox, readInbox, type InboxFile } from './share-inbox.js'
import { formatLimit } from './format-limit.js'
import { shareEntryPath, shareTargets, soleTarget, type ShareTarget } from './share-targets.js'

export interface ShareSheetProps {
  readonly inboxId: string
  /** Leave the sheet (the route replaces itself with the Viewer home). */
  readonly onDone: () => void
}

/** `undefined` while reading, `null` when the inbox is gone. */
function useInboxFiles(inboxId: string): readonly InboxFile[] | null | undefined {
  const [read, setRead] = useState<{ readonly inboxId: string; readonly files: readonly InboxFile[] | null } | undefined>(undefined)
  useEffect(() => {
    let cancelled = false
    void readInbox(inboxId).then((files) => {
      if (!cancelled) setRead({ inboxId, files })
    })
    return () => {
      cancelled = true
    }
  }, [inboxId])
  return read?.inboxId === inboxId ? read.files : undefined
}

export function ShareSheet({ inboxId, onDone }: ShareSheetProps): React.JSX.Element {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const { catalog } = useAppCatalog()
  const files = useInboxFiles(inboxId)
  const targets = useMemo(
    () => (files === undefined || files === null || catalog.status !== 'answered' ? [] : shareTargets(catalog.apps, files)),
    [files, catalog],
  )

  const sole = soleTarget(targets)
  const opened = useRef(false)

  const close = (): void => {
    void deleteInbox(inboxId)
    onDone()
  }
  const send = (target: ShareTarget): void => {
    useAppStore.getState().open({ appId: target.appId }, shareEntryPath(target.route, inboxId))
    onDone()
  }

  // One app takes everything: no choice to offer, open it (the app adopts the inbox).
  useEffect(() => {
    if (sole === undefined || opened.current) return
    opened.current = true
    send(sole)
  })
  if (sole !== undefined) return <></>

  return (
    <PickerSheet
      title={t('v2.share.title')}
      subtitle={files === undefined || files === null ? undefined : t('v2.share.subtitle', { count: files.length })}
      onClose={close}
      headerRight={<SheetIconButton icon={X} label={t('v2.common.close')} onPress={close} testID="share-close" />}
      testID="share-sheet"
    >
      <ScrollView keyboardShouldPersistTaps="handled">
        {files === undefined || catalog.status === 'pending' ? (
          <Note text={t('v2.share.loading')} color={colors.foregroundMuted} />
        ) : files === null ? (
          <Note text={t('v2.share.gone')} color={colors.foregroundMuted} testID="share-gone" />
        ) : catalog.status === 'unknown' ? (
          <Note text={t('v2.share.noCatalog')} color={colors.foregroundMuted} />
        ) : targets.length === 0 ? (
          <Note text={t('v2.share.noApps')} color={colors.foregroundMuted} testID="share-no-apps" />
        ) : (
          targets.map((target, index) => (
            <Row
              key={target.appId}
              testID={`share-target-${target.appId}`}
              label={t(target.app.label.key, { defaultValue: target.app.label.fallback })}
              description={
                target.tooBig.length === 0
                  ? undefined
                  : t('v2.share.tooBig', { max: formatLimit(target.maxBytes), names: target.tooBig.join(', ') })
              }
              leading={<AppIconView icon={target.app.icon} addonId={target.addonId} size={22} color={colors.foregroundMuted} />}
              disabled={target.tooBig.length > 0}
              onPress={() => send(target)}
              last={index === targets.length - 1}
            />
          ))
        )}
      </ScrollView>
    </PickerSheet>
  )
}

function Note({ text, color, testID }: { readonly text: string; readonly color: string; readonly testID?: string }): React.JSX.Element {
  return (
    <View style={{ padding: SPACING.xl }}>
      <Text testID={testID} style={{ color, fontSize: 14, textAlign: 'center' }}>
        {text}
      </Text>
    </View>
  )
}
