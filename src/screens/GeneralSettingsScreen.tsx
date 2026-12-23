/**
 * The shell's Settings (`/general-settings`, planning#1118) — ONE list:
 *
 *   App      — General, Viewing, Diagnostics and data, About: what every server shares.
 *   Servers  — one row per saved server (the page of that server: account, notifications, personal device, network,
 *              sign out, remove), then "Add server".
 *
 * A wide window shows the list on the left and the chosen page on the right; a phone pushes the page, so the back
 * button returns to the list. The open page is the `page` route parameter (`settings-pages.ts`).
 *
 * Reached from the shell rail (tablet, desktop) or the app tile's sheet (phone); a sheet row that opened it gets the sheet
 * back when this screen is popped (`useShellReturn`).
 * The Viewer's own Settings tab keeps only the viewer's settings.
 */
import React, { useState } from 'react'
import { View, type LayoutChangeEvent } from 'react-native'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { useTranslation } from 'react-i18next'

import { useServer } from '../app/ServerProvider.js'
import { useShellReturn } from '../apps/use-shell-return.js'
import { serverTitle } from '../apps/use-switch-to-server.js'
import { ScreenHeader } from '../components/ScreenHeader.js'
import { useConfirm } from '../components/ui/confirm.js'
import { hasUnsavedChanges } from '../hooks/unsaved-changes-guard.js'
import { KeyboardAwareScrollView } from '../components/ui/KeyboardInset.js'
import { useTheme } from '../theme/theme-provider.js'
import { SCREEN_GUTTER, SPACING } from '../theme/tokens.js'
import { DataSection, DiagnosticsSection } from './settings/AdvancedSegment.js'
import { AboutSection, GeneralSection, SettingsFooterNote } from './settings/AppSegment.js'
import { LaunchPreferenceRow } from './settings/LaunchPreferenceRow.js'
import { ServerPage } from './settings/ServerPage.js'
import { SettingsGrid } from './settings/SettingsGrid.js'
import { SettingsList } from './settings/SettingsList.js'
import { WatchPage } from './settings/WatchPage.js'
import { WidgetsPage } from '../widgets/designer/WidgetsPage.js'
import { SETTINGS_TWO_COL_MIN } from './settings/settings-grid.js'
import {
  APP_PAGE_LABEL_KEYS,
  DEFAULT_WIDE_PAGE,
  PAGE_PARAM,
  pageHref,
  pageOwnsScroll,
  pageParam,
  resolvePage,
  type SettingsPage,
} from './settings/settings-pages.js'

/** The list is a fixed-width column beside the page; the page takes the rest. */
const LIST_PANE_WIDTH = 340

export function GeneralSettingsScreen(): React.JSX.Element {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const router = useRouter()
  const confirm = useConfirm()
  // Popped from a sheet row: give the sheet back (planning#1223).
  useShellReturn()
  const params = useLocalSearchParams<{ page?: string }>()
  const { servers } = useServer()
  const [width, setWidth] = useState(0)
  const onLayout = (e: LayoutChangeEvent): void => {
    const next = e.nativeEvent.layout.width
    if (next > 0) setWidth(next)
  }
  const wide = width >= SETTINGS_TWO_COL_MIN
  const chosen = resolvePage(params[PAGE_PARAM], servers.map((s) => s.id))
  // A wide window never leaves the right pane empty; a phone shows the list until a page is chosen.
  const page = chosen ?? (wide ? DEFAULT_WIDE_PAGE : null)

  // Wide: the page replaces in place (the list stays). Phone: the page is pushed, back returns to the list.
  const open = (next: SettingsPage): void => {
    if (wide) {
      const go = (): void => router.setParams({ [PAGE_PARAM]: pageParam(next) })
      if (!hasUnsavedChanges()) return go()
      // An open editor would be replaced in place: ask first, as a route removal does.
      void confirm({
        title: t('v2.settingsHome.leaveTitle'),
        message: t('v2.settingsHome.leaveMessage'),
        confirmLabel: t('v2.settingsHome.leaveConfirm'),
        destructive: true,
      }).then((leave) => {
        if (leave) go()
      })
      return
    }
    router.push(pageHref(next))
  }

  const openServer = page?.kind === 'server' ? servers.find((s) => s.id === page.serverId) : undefined
  const title =
    page === null || wide
      ? t('v2.apps.generalSettings')
      : page.kind === 'app'
        ? t(APP_PAGE_LABEL_KEYS[page.id])
        : openServer === undefined
          ? t('v2.apps.generalSettings')
          : serverTitle(openServer)
  const contentStyle = {
    paddingHorizontal: SCREEN_GUTTER,
    paddingTop: SPACING.xl,
    paddingBottom: SPACING['3xl'],
    gap: SPACING['2xl'],
  } as const

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }} onLayout={onLayout} testID="settings-screen">
      <ScreenHeader title={title} />
      {wide ? (
        <View style={{ flex: 1, flexDirection: 'row' }}>
          <View style={{ width: LIST_PANE_WIDTH, borderRightWidth: 1, borderRightColor: colors.borderSubtle }}>
            <KeyboardAwareScrollView contentContainerStyle={contentStyle}>
              <SettingsList selected={page} onOpen={open} />
            </KeyboardAwareScrollView>
          </View>
          <View style={{ flex: 1 }}>
            {pageOwnsScroll(page) ? (
              <WidgetsPage />
            ) : (
              <KeyboardAwareScrollView contentContainerStyle={contentStyle} keyboardShouldPersistTaps="handled">
                {page === null ? null : <SettingsPageBody page={page} />}
              </KeyboardAwareScrollView>
            )}
          </View>
        </View>
      ) : pageOwnsScroll(page) ? (
        <WidgetsPage />
      ) : (
        <KeyboardAwareScrollView contentContainerStyle={contentStyle} keyboardShouldPersistTaps="handled">
          {page === null ? <SettingsList selected={null} onOpen={open} /> : <SettingsPageBody page={page} />}
        </KeyboardAwareScrollView>
      )}
    </View>
  )
}

/** What a page holds: the existing sections, unchanged, or the page of one server. */
function SettingsPageBody({ page }: { readonly page: SettingsPage }): React.JSX.Element {
  if (page.kind === 'server') return <ServerPage key={page.serverId} serverId={page.serverId} />
  switch (page.id) {
    case 'general':
      return (
        <SettingsGrid>
          <GeneralSection />
          <LaunchPreferenceRow />
        </SettingsGrid>
      )
    case 'assistant':
      // Never reached while `ASSISTANT_PAGE_LISTED` is off (no route resolves to it). `AssistantPage` is mounted here
      // once the assistant's hook exists to feed it.
      return <></>
    case 'watch':
      return <WatchPage />
    case 'widgets':
      // Never reached: the screen renders this page itself (`pageOwnsScroll`); the case keeps the switch exhaustive.
      return <></>
    case 'diagnostics':
      return (
        <SettingsGrid>
          <DiagnosticsSection />
          <DataSection />
        </SettingsGrid>
      )
    case 'about':
      return (
        <>
          <AboutSection />
          <SettingsFooterNote />
        </>
      )
  }
}
