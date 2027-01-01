/**
 * viewer-kit — `@dominevo/viewer-kit` v2, the viewer's own pieces a plugin bundle may use. Every
 * export wraps existing viewer code; the contract (names and signatures) is `docs/plugin-host-api.md`.
 * A change here that is not backwards compatible raises `HOST_API`.
 */
import { useCallback } from 'react'
import { Platform } from 'react-native'
import { keepPreviousData, useMutation, useQuery, type UseMutationResult, type UseQueryResult } from '@tanstack/react-query'
import { optionalModule } from '../device-cert/optional-module.js'
import { useTranslation } from 'react-i18next'

import { CatalogIcon } from '../components/CatalogIcon.js'
import { appIconFor } from '../apps/app-icons.js'
import { EmptyState as ViewerEmptyState } from '../components/ui/EmptyState.js'
import { MenuRow as ViewerMenuRow } from '../components/ui/MenuRow.js'
import { Row as ViewerRow, type RowProps as ViewerRowProps } from '../components/ui/Row.js'
import { useIsAdmin } from '../data/use-me.js'
import { useWideDetailLayout } from '../hooks/use-responsive.js'
import { useConnection } from '../connection/ConnectionProvider.js'
import { useRoleOrigin } from '../connection/use-role-origin.js'
import { MEDIA_ROLE_ID } from '../media/media-origin.js'
import { resolveLanguage, useLanguage } from '../data/use-language.js'
import { isCapClient } from '../data/cap-query.js'
import { hapticAction, hapticDetent, hapticResult, hapticTap } from '../lib/haptics.js'
import { log } from '../lib/logger.js'
import { pluginCapMutate, pluginCapQuery } from './kit-cap-client.js'
import { kitText, type KitTextVars } from './kit-text.js'
import { useTheme } from '../theme/theme-provider.js'
import { RADIUS, SKY, SPACING, TYPOGRAPHY, type ColorTokens, type ThemeMode } from '../theme/tokens.js'
import React from 'react'

export { PickerSheet } from '../components/ui/PickerSheet.js'
export { SheetHeader } from '../components/ui/SheetHeader.js'
export { SheetModal } from '../components/ui/SheetModal.js'
export { SkeletonBox } from '../components/ui/SkeletonBox.js'
export { useConfirm, useNotice } from '../components/ui/confirm.js'
/** @deprecated Kept so a deployed bundle that imports it still gets a component; a plugin draws `ScreenToolbar`. */
export { ScreenHeader } from '../components/ScreenHeader.js'
export { ScreenToolbar, type KitToolbarProps } from './kit-toolbar.js'
export { GlassSurface } from '../components/ui/GlassSurface.js'
export { Section } from '../components/ui/Section.js'
export { ReorderList, type ReorderListProps, type ReorderRow } from '../components/ui/ReorderList.js'
// Host API 40: tiles a person arranges, carried after a held press and stretched from a corner (planning#1695).
export { EditGrid as KitEditGrid, EDIT_GRID_HOLD_MS as KIT_EDIT_GRID_HOLD_MS, type EditGridProps as KitEditGridProps, type EditGridItem as KitEditGridItem, type EditGridBox as KitEditGridBox, type EditGridOffset as KitEditGridOffset, type EditGridStep as KitEditGridStep } from '../components/ui/EditGrid.js'
export { ToggleRow } from '../components/ui/ToggleRow.js'
export { DataList, type DataListProps } from '../components/ui/DataList.js'
export { DataListRow, type DataListRowProps, type DataListThumbnail, type DataListStatusTone, type DataListRowControl, type DataListRowBadge, type DataListRowSelection } from '../components/ui/DataListRow.js'
export type { DataListMenuItem } from '../components/ui/DataListRowMenu.js'
export type { KitColumn, KitColumnRole, KitGroupBy } from '../components/ui/data-list-table-model.js'
export { AppSections, useAppSectionsHidden, useAppSectionsSettingsAction, useAppSectionsSettingsPlacement, type AppSectionsProps, type KitAppSection, type KitAppSettings, type KitAppSettingsPlacement } from './AppSections.js'
export type { KitTableController, KitTableFilter, KitTableFilterOption, KitTableSort, KitTableSortColumn } from '../components/ui/data-list-model.js'
export { SelectRow } from '../components/ui/SelectRow.js'
export { DeviceControls, DeviceEvents, type DeviceControlsProps, type DeviceEventsProps } from './kit-device.js'
export { SettingsSchemaForm, type SettingsSchemaFormProps, type SettingsScope } from './kit-settings-form.js'
// Host API 39: the frame of a settings screen, and the hand-over of a form's unsaved state to it (planning#1801).
export { SettingsFrame, useSettingsDraft, type SettingsDraft, type SettingsFrameProps, type SettingsFrameTab } from './settings-frame.js'
// Host API 5 (unshipped, with the webview module): the shared building blocks of an admin-style plugin (planning#1178).
export { StatusPill, type StatusPillProps } from '../components/ui/StatusPill.js'
export { STATUS_KINDS, toStatusKind, type StatusKind } from '../components/ui/status-pill-model.js'
export { StatTile, type StatTileProps } from '../components/ui/StatTile.js'
export { KeyValueCard, type KeyValueCardProps, type KeyValueItem } from '../components/ui/KeyValueCard.js'
export type { StatTrend, StatValue } from '../components/ui/stat-model.js'
export { Sparkline, type SparklineProps, type SparklineTone } from '../components/ui/Sparkline.js'
export { SegmentedTabs, type SegmentedTabsProps } from '../components/ui/SegmentedTabs.js'
export type { TabOption } from '../components/ui/segmented-tabs-model.js'
export { SearchField, type SearchFieldProps } from '../components/ui/SearchField.js'
export { FilterChips, type FilterChipsProps, type FilterChipOption } from '../components/ui/FilterChips.js'
export { matchesQuery, toggleChip, type ChipSelectMode } from '../components/ui/search-filter-model.js'
// Host API 31: `mode: 'plain'`, a text without levels, and the functions that read it in pieces (planning#1577).
export { LogView, type LogViewNote, type LogViewPlainProps, type LogViewProps } from '../components/ui/LogView.js'
export { LOG_LEVELS, filterLogLines, type LogLevel, type LogViewLine } from '../components/ui/log-view-model.js'
export { appendLogText, plainLogLines, prependLogText, type PlainLogLine } from '../components/ui/log-plain-model.js'
export { JobProgress, type JobProgressProps } from '../components/ui/JobProgress.js'
export { QUEUED as JOB_QUEUED, advanceJob, type JobError, type JobEvent, type JobState } from '../components/ui/job-progress-model.js'
export { FormSheet, type FormSheetProps } from '../components/ui/FormSheet.js'
export type { FormFieldSpec, FormFieldKind, FormFieldOption } from '../components/ui/form-sheet-model.js'
export { SecretField, type SecretFieldProps } from '../components/ui/SecretField.js'
export { KEEP_SECRET, secretPayload, type SecretChange } from '../components/ui/secret-field-model.js'
export { CodeBlock, type CodeBlockProps } from '../components/ui/CodeBlock.js'
// Host API 7: the timeline core and the media hand-over (planning#1198).
export { Timeline, type TimelineProps, type TimelineWindow, type TimelineThumbArgs, type TimelineFilters } from '../timeline/Timeline.js'
export type { TimelineItem, TimelineItemThumbnail } from '../timeline/timeline-item.js'
export { useMediaDownload, type MediaDownloadRequest, type MediaDownloader } from '../components/media/use-media-download.js'
export { MediaViewerModal as MediaViewer, type MediaViewerModalProps as MediaViewerProps, type ViewerMedia, type ViewerMetaRow } from '../components/media/MediaViewerModal.js'
export type { MediaImageCache } from '../components/media/MediaStageImage.js'
// Host API 8: the inset a scroller adds to clear the bottom bar (planning#1241).
export { useBottomNavInset as useKitBottomInset, scrollBottomPadding as kitScrollBottomPadding } from '../navigation/bottom-nav-inset.js'
// Host API 13: a screen scroller that clears the bottom bar by itself (planning#1268).
// Host API 14: the standard sheet / popover selector, with Select all and a windowed list (planning#1093 S3).
export { Selector, type SelectorProps } from '../components/ui/selector/index.js'
export { KitScreenScroll, type KitScreenScrollProps } from '../components/ui/KitScreenScroll.js'
export { useKitShellHeader, useKitShellImmersive, useKitShellTopInset, type KitHeaderAction, type KitHeaderSpec, type KitIconName } from './kit-shell.js'

export interface KitTheme {
  readonly mode: ThemeMode
  readonly colors: ColorTokens
  readonly spacing: typeof SPACING
  readonly radius: typeof RADIUS
  /** Host API 37: a clear sky, the same in both themes. */
  readonly sky: Pick<typeof SKY, 'clearTop' | 'clearBottom'>
  readonly typography: typeof TYPOGRAPHY
}

const KIT_SKY: KitTheme['sky'] = { clearTop: SKY.clearTop, clearBottom: SKY.clearBottom }

export function useKitTheme(): KitTheme {
  const { mode, colors } = useTheme()
  return { mode, colors, spacing: SPACING, radius: RADIUS, sky: KIT_SKY, typography: TYPOGRAPHY }
}

export interface CapQueryOpts {
  readonly enabled?: boolean
  readonly staleTimeMs?: number
  readonly refetchIntervalMs?: number
  /** Give up on a call the hub never answers after this long (the query errors instead of hanging). */
  readonly deadlineMs?: number
  /** Keep the previous answer on screen while the next input loads. */
  readonly keepPrevious?: boolean
  /** Retries after a failure; `false` shows the error at once (the hub's own default otherwise). */
  readonly retry?: boolean | number
}

/** A cap read over the hub client. Data is `null` when the hub has no such cap/method; a failed call is the query's error. */
export function useCapQuery<TOutput = unknown>(cap: string, method: string, input?: object, opts?: CapQueryOpts): UseQueryResult<TOutput> {
  const { controller, state } = useConnection()
  return useQuery<TOutput>({
    queryKey: ['plugin', 'cap', cap, method, input ?? null],
    enabled: state === 'connected' && opts?.enabled !== false,
    ...(opts?.staleTimeMs !== undefined ? { staleTime: opts.staleTimeMs } : {}),
    ...(opts?.refetchIntervalMs !== undefined ? { refetchInterval: opts.refetchIntervalMs } : {}),
    ...(opts?.keepPrevious === true ? { placeholderData: keepPreviousData } : {}),
    ...(opts?.retry !== undefined ? { retry: opts.retry } : {}),
    queryFn: async () => {
      const client = controller.getSystem()?.trpcClient
      if (!isCapClient(client)) throw new Error('not connected')
      // The answer's shape is the plugin's contract with its own addon (`PluginCaps`); the host cannot see it.
      return (await pluginCapQuery(client, cap, method, input, opts?.deadlineMs)) as TOutput // plugin-boundary: the cap's output type is declared by the plugin
    },
  })
}

/** A cap write; rejects with the hub's message. */
export function useCapMutation<TInput extends object = Record<string, unknown>, TOutput = unknown>(cap: string, method: string): UseMutationResult<TOutput, Error, TInput> {
  const { controller } = useConnection()
  return useMutation<TOutput, Error, TInput>({
    mutationFn: async (input) => {
      const client = controller.getSystem()?.trpcClient
      if (!isCapClient(client)) throw new Error('not connected')
      return (await pluginCapMutate(client, cap, method, input)) as TOutput // plugin-boundary: the cap's input/output types are declared by the plugin
    },
  })
}

export { useCapClient, type KitCapClient, type KitCommandError, type KitCommandFailure, type KitCommandOptions } from './kit-cap-client.js'

export { useHubUrl, useAuthHeaders } from './kit-hub-url.js'

export interface IconProps {
  /** A key of the icon catalog (lucide names, e.g. `film`). An unknown name draws nothing. */
  readonly name: string
  readonly size?: number
  /** Defaults to the theme's foreground. */
  readonly color?: string
}

export function Icon({ name, size = 18, color }: IconProps): React.JSX.Element {
  const { colors } = useTheme()
  return React.createElement(CatalogIcon, { iconKey: name, size, color: color ?? colors.foreground })
}

export const haptics = { tap: hapticTap, action: hapticAction, detent: hapticDetent, result: hapticResult } as const

export interface KitEmptyStateProps {
  readonly title: string
  readonly body?: string
  /** A catalog icon name (`film`, `camera`, …); absent = the tray. */
  readonly icon?: string
  readonly action?: { readonly label: string; readonly onPress: () => void; readonly testID?: string }
  readonly tone?: 'neutral' | 'danger'
  /** Centre in the parent's whole box (default) or sit inline. */
  readonly fill?: boolean
  readonly testID?: string
}

export function EmptyState({ icon, ...rest }: KitEmptyStateProps): React.JSX.Element {
  return React.createElement(ViewerEmptyState, { ...rest, ...(icon !== undefined ? { icon: appIconFor(icon) } : {}) })
}

export interface KitMenuRowProps {
  readonly label: string
  readonly onPress: () => void
  /** A catalog icon name. */
  readonly icon?: string
  readonly destructive?: boolean
  readonly selected?: boolean
  readonly disabled?: boolean
  /** Drawn in place of `icon` (the caller sizes it). */
  readonly leading?: React.ReactNode
  /** After the label: a value, a check, a chevron. */
  readonly trailing?: React.ReactNode
  readonly testID?: string
}

export function MenuRow({ icon, ...rest }: KitMenuRowProps): React.JSX.Element {
  return React.createElement(ViewerMenuRow, { ...rest, ...(icon !== undefined ? { icon: appIconFor(icon) } : {}) })
}

/** The viewer Row's props; `icon` is a catalog icon name (an unknown name draws the neutral Layers glyph). */
export type KitRowProps = Omit<ViewerRowProps, 'icon'> & { readonly icon?: string }

/** The settings row of a `Section` card; `icon` is a catalog icon name, like on `MenuRow`. */
export function Row({ icon, ...rest }: KitRowProps): React.JSX.Element {
  return React.createElement(ViewerRow, { ...rest, ...(icon !== undefined ? { icon: appIconFor(icon) } : {}) })
}

export type { KitTextVars } from './kit-text.js'

/**
 * `(key, fallback, vars?) => string`: the viewer's catalog first, the plugin's own text when the key is unknown.
 * `vars` fill `{{name}}` slots in either (the fallback too); a `count` selects the key's plural form.
 */
export function useT(): (key: string, fallback: string, vars?: KitTextVars) => string {
  const { t } = useTranslation()
  return useCallback((key: string, fallback: string, vars?: KitTextVars): string => kitText(t, key, fallback, vars), [t])
}

export const logger = log

export { useHostBack } from './kit-host-back.js'
// Host API 9: plugin storage, the tab strip, a kept frame, the toolbar title (planning#1247).
export { useKitStorage } from './kit-storage.js'
export { useKitFrameActive, useKitKeepFrame } from './kit-frame.js'
export type { KitStorage } from './kit-storage-model.js'
/** The window width from which a kit table shows real columns and a page may use a side-by-side layout (720). */
export { WIDE_TABLE_MIN_WIDTH as KIT_WIDE_BREAKPOINT } from '../components/ui/data-list-table-model.js'
export { useNonRestorableRoute } from './remembering-navigation.js'
// Host API 10: this phone's push status, a test push to it, and the place an app was opened at (planning#1252).
export { useKitPushStatus, useKitSendTestPush, KIT_TEST_PUSH_MEDIA, type KitPushState, type KitPushStatus, type KitTestPushMedia, type KitTestPushInput, type KitTestPushResult, type KitSendTestPush } from './kit-push.js'
export { useKitTestTargets, type KitTestTarget } from './kit-test-targets.js'
export { useKitSendTestCall, type KitTestCallInput, type KitTestCallResult, type KitTestCallRefusal, type KitTestCallEndKind, type KitSendTestCall } from './kit-test-call.js'
export { useKitLaunchParams } from './kit-launch.js'
// Added to host API 10 without a bump (planning#1198): an app detects each by presence (`typeof kit.KitRichText === 'function'`).
export { KitRichText, type KitRichTextProps } from './KitRichText.js'
export { useKitClipboard, type KitClipboard } from './kit-clipboard.js'
export { useKitShareFile, type KitShareFile, type KitShareFileRequest, type KitShareFileResult } from './kit-share-file.js'
// Host API 16: an image / media by URL through the share sheet, and a hold on a Timeline entry (planning#1288).
export { useKitShareMedia, type KitShareMedia, type KitShareMediaRequest } from './kit-share-media.js'
// Host API 31: the types of `shareTemporary` and `canShare` (planning#1577).
export type { KitShareCandidate, KitShareProgress, KitShareTemporaryOptions, KitShareTemporaryResult } from './kit-share-temporary.js'
export { useKitFileUpload, type KitFileUpload, type KitPickKind, type KitPickOptions, type KitPickedFile, type KitUploadRequest, type KitUploadProgress, type KitUploadOptions, type KitUploadFailure, type KitUploadResult } from './kit-file-upload.js'
// Host API 15: the files a person sent to an app from the system share sheet (planning#1264).
export { useKitSharedFiles, type KitSharedFiles, type KitSharedFilesStatus } from './kit-shared-files.js'
export { KitDropZone, type KitDropZoneProps } from './KitDropZone.js'
// Host API 19: the media gallery of one notification, with the tile and the action button it is built from (planning#1289).
export { MediaGallery, type MediaGalleryProps, type GalleryItem, type GalleryKind, type GalleryLoad, type GalleryCropOf, type GalleryMissing } from '../components/media/MediaGallery.js'
export { orderGalleryItems, defaultSelectionId, galleryActions, type GalleryActionId, type GalleryActionState } from '../components/media/media-gallery-model.js'
export { ActionButton, type ActionButtonProps } from '../components/ui/ActionButton.js'
export { FileTile, type FileTileProps } from '../components/ui/FileTile.js'
// Host API 21: the generic pieces of a shell app (planning#1468).
export { Button, type ButtonProps, type ButtonKind, type ButtonSize } from '../components/ui/Button.js'
export { ProgressStrip, type ProgressStripProps } from '../components/ui/ProgressStrip.js'
export type { Progress } from '../lib/progress.js'
export { SaveDiscardBar, type SaveDiscardBarProps } from '../components/ui/SaveDiscardBar.js'
export { ProgressRing, type ProgressRingProps } from '../components/ui/ProgressRing.js'
export { OptionRow, type OptionRowProps, type OptionState } from '../components/ui/OptionRow.js'
export { useKitNetwork, type KitNetwork } from './kit-network.js'
// Host API 23: a voice and ears for an app. No speech package is loaded here; each is read on first use (planning#1466).
export { useSpeechOutput, useSpeechInput, type KitSpeechOutput, type KitSpeechInput, type SpeakInput, type RecognizeInput, type RecognizeResult, type SpeakStatus, type SpeechAvailability, type SpeechOutputAvailability, type SpeechInputAvailability, type SpeechInputReadiness, type SpeechInputReason, type SpeechVoice } from './kit-speech.js'

/** The viewer's language setting: the stored preference (`system` | `en` | `it`) and what it resolves to now. Re-renders on change. */
export function useKitLanguage(): { preference: string; resolved: string } {
  const { preference } = useLanguage()
  return { preference, resolved: resolveLanguage(preference) }
}

/**
 * Whether the hub has confirmed the signed-in user is an admin (`auth.me`, the role the hub enforces
 * itself). `false` while unanswered or on a hub that cannot say: an admin-only surface stays hidden.
 */
export function useKitIsAdmin(): boolean {
  return useIsAdmin()
}

/**
 * The hub address media bytes should be fetched from: the viewer races the addresses the hub
 * declares for the media role (and applies the web mixed-content rules), falling back to the
 * connected hub. `ready` turns true once that election answered; `origin` is `null` until a hub is known.
 */
export interface KitMediaOrigin {
  readonly origin: string | null
  readonly ready: boolean
  /** The elected origin failed to serve (a stream or image would not load): fall back to the connected hub and re-elect on the next connection. */
  readonly reportFailure: () => void
}

export function useKitMediaOrigin(): KitMediaOrigin {
  const { origin, settled, reportFailure } = useRoleOrigin(MEDIA_ROLE_ID)
  return { origin, ready: settled && origin !== null, reportFailure }
}

type OrientationModule = typeof import('expo-screen-orientation')

/** Screen orientation, guarded: a no-op where the platform cannot lock it (web) or the native side is missing from the binary. */
export const kitOrientation = {
  async unlock(): Promise<void> {
    if (Platform.OS === 'web') return
    try {
      await optionalModule<OrientationModule>(() => require('expo-screen-orientation'))?.unlockAsync()
    } catch {
      // not lockable on this device: the page stays as it is
    }
  },
  async lockPortrait(): Promise<void> {
    if (Platform.OS === 'web') return
    try {
      const orientation = optionalModule<OrientationModule>(() => require('expo-screen-orientation'))
      await orientation?.lockAsync(orientation.OrientationLock.PORTRAIT_UP)
    } catch {
      // not lockable on this device: the page stays as it is
    }
  },
} as const
// Host API 24: what the Calendar and Intercom apps need to leave the viewer unchanged (planning#1475).
export { TimeGrid, TIME_GRID_GUTTER, TIME_GRID_HOUR_HEIGHT, type TimeGridProps, type TimeGridColumn, type TimeGridBlock, type TimeGridStripItem } from '../components/ui/TimeGrid.js'
export { SwatchGrid, type SwatchGridProps, type Swatch } from '../components/ui/SwatchGrid.js'
export { TextField, type TextFieldProps } from '../components/ui/TextField.js'
export { SegmentedControl, type SegmentOption } from '../components/ui/SegmentedControl.js'
export { ActionSheet, type ActionSheetProps, type ActionSheetAction } from '../components/ui/ActionSheet.js'
export { ErrorState, type ErrorStateProps } from '../components/ui/EmptyState.js'
export { FilterChip, SheetIconButton, type KitFilterChipProps, type KitSheetIconButtonProps } from './kit-controls.js'
export { SHEET_ICON_BUTTON_SIZE } from '../components/ui/SheetHeader.js'
export { SCREEN_GUTTER, CONTROL, ICON, TABULAR, withAlpha } from '../theme/tokens.js'
export { useDateLocale, weekdayInitials } from '../lib/date-locale.js'
export { remainingDismissMs, waitMs, MODAL_DISMISS_SETTLE_MS } from '../activity/present-after-dismiss.js'
export { useKitFeature } from './kit-feature.js'
export type { KitFeatureState } from './kit-feature-model.js'
// Host API 25: an app's own texts, a retry for the feature read, and the palette of both themes (planning#1475).
export { useKitFeatureRetry } from './kit-feature.js'
export { useKitCatalog, type KitCatalog, type KitCatalogs, type KitCatalogText } from './kit-catalog.js'
export { THEME as KIT_THEME } from '../theme/tokens.js'
// Host API 26: `AppSections` takes five sections (six from host API 32); an older host has no such export and keeps the first four (planning#1518).
export { MAX_APP_SECTIONS as KIT_MAX_APP_SECTIONS } from './app-sections-model.js'
export { useKitHubStorage } from './kit-hub-storage.js'
export { useKitOpenHostScreen, type KitHostScreen } from './kit-host-screen.js'
// Host API 34: the page of a device, by id (planning#1691).
export { useKitOpenDevice, type KitOpenDevice, type KitOpenDeviceOptions, type KitOpenDeviceResult } from './kit-open-device.js'
// Host API 35: the page of an app that has no `NavigationContainer`, reopened where the person left it (planning#1685).
export { useKitPlace, type KitPlace, type KitPlaceValue } from './kit-place.js'
export { useKitWalkie } from './kit-walkie.js'
export type { KitWalkie, KitWalkieSupport, KitWalkieUnsupportedWhy, KitWalkieTarget, KitWalkieTargetState, KitWalkieTargets, KitWalkieRegistration, KitWalkieTalk } from './kit-walkie-model.js'

/** Whether the window is tablet-proportioned: a detail screen may sit beside its list instead of replacing it. */
export function useKitWideDetailLayout(): boolean {
  return useWideDetailLayout()
}

// Host API 22: a file store for text, per app, hub and user (planning#1468).
export { useKitFiles } from './kit-files.js'
export { useKitImages, type KitImages, type KitImage, type KitImageFound, type KitImageProblem, type KitImagesAdded, type KitImageSource } from './kit-images.js'
export {
  KIT_FILE_MAX_BYTES,
  KIT_FILES_MAX_TOTAL_BYTES,
  KIT_FILE_NAME_MAX_BYTES,
  KIT_FILES_MAX_COUNT,
  KIT_FILES_END_WITH_PERSON,
  type KitFiles,
  type KitFilesAvailability,
  type KitFilesUnavailableWhy,
  type KitFileInvalidNameWhy,
  type KitFileFailure,
  type KitFileNotFound,
  type KitFileWriteResult,
  type KitFileReadResult,
  type KitFileRemoveResult,
  type KitFileEntry,
  type KitFileListResult,
  type KitFilesUsageResult,
} from './kit-files-model.js'

// Host API 27: the shell's assistant, one for every app; an older host has no such export (planning#1520).
export { useKitAi } from './kit-ai.js'
export type { KitAiSchema } from './kit-ai-hub.js'
export type {
  KitAi,
  AiAvailability,
  AiCapabilities,
  // Host API 36: who answers a conversation, and what passes through it unread (planning#1665).
  AiAbility,
  AiAbilityChoices,
  AiAbilityPicks,
  AiAnsweredBy,
  AiChatChoice,
  AiChatInput,
  AiChatLine,
  AiChatProgress,
  AiChatRequirement,
  AiChatResult,
  AiChatTurn,
  AiConsentAnswer,
  AiDone,
  AiEngineChoice,
  AiFailure,
  AiGenerateInput,
  AiHomeLeftOut,
  AiImageAbility,
  AiJsonObject,
  AiOwner,
  AiPersonLimit,
  AiJsonValue,
  AiLimits,
  AiReach,
  AiReachLimit,
  AiRequirement,
  AiRun,
  AiStreamInput,
  AiStructuredInput,
  AiTextResult,
  AiTranslateInput,
  AiTranslateResult,
  AiUnavailableReason,
  AiValueResult,
} from './kit-ai-types.js'

// Host API 28: a surface that has the keyboard keeps keys the desktop window's menu would take (planning#1522).
export { useKitKeepKeys, type KitKeptKeys } from './kit-keep-keys.js'
export { KIT_KEEPABLE_KEYS, type KitKeepableKey } from './kit-keep-keys-model.js'

// Host API 29: the notification rules of the apps, as a page, a form and the calls behind them (planning#1504).
// Host API 30: what the hub knows of a rule's destinations (`knownTargets`), and a last parameter for it in `RuleTargetsText`.
export { AppRulesPage, type AppRulesPageProps } from './kit-rules-page.js'
export { RuleForm, type RuleFormProps, type RuleFormWords, type RuleFieldHint, type RuleDraft } from './kit-rule-form.js'
export { useAppRules, useRuleTargetsText, type AppRules, type AppRulesOptions, type AppRulesState, type AppRulesData, type SaveAppRule, type TestAppRule, type RuleTargetsText } from './kit-app-rules.js'
export {
  changeOutcome,
  type AppRule,
  type AppRuleKind,
  type AppRuleKnownTarget,
  type AppRuleSourceView,
  type AppRuleStatus,
  type AppRuleTargetOption,
  type AppRuleTargets,
  type RuleConfig,
  type RuleOutcome,
  type RuleRefusalReason,
  type SourceRule,
  type TargetsText,
} from './app-rules-model.js'

// Host API 31: a PDF on the screen (planning#1577).
export { PdfView as KitPdfView, type PdfViewProps as KitPdfViewProps } from '../components/pdf/PdfView.js'
export type { PdfAction as KitPdfAction } from '../components/pdf/PdfFailureView.js'
export type { PdfSource as KitPdfSource } from '../components/pdf/pdf-source.js'
export type { PdfFailure as KitPdfFailure } from '../components/pdf/pdf-view-model.js'

// Host API 33: a forgiving search, the bar of a choice and a row that is swiped; `DataListRow` gains `selection` and `swipeActions` (planning#1602).
export { fuzzyScore, fuzzySearch } from '../components/ui/fuzzy-search-model.js'
export { SelectionBar, type SelectionBarAction, type SelectionBarLook, type SelectionBarProps } from '../components/ui/SelectionBar.js'
export { SwipeRow, type SwipeRowProps } from '../components/ui/SwipeRow.js'
export { swipeAccessibility, type SwipeAccessibilityEvent, type SwipeAccessibilityProps } from '../components/ui/swipe-row-model.js'

// Host API 37: a value dragged on a box the app draws, and the climate dial; `Sparkline` gains `fill`, the theme `radius.tile` and `sky` (planning#1696).
export { useValueDrag as useKitValueDrag, type ValueDrag as KitValueDrag, type ValueDragOptions as KitValueDragOptions } from '../components/ui/use-value-drag.js'
export { ClimateDial, type ClimateDialActivity, type ClimateDialBand, type ClimateDialProps, type ClimateDialValue } from '../components/ui/ClimateDial.js'
// Host API 37: an app is told that its devices changed.
export { useKitDeviceChanges } from './kit-device-changes.js'
// Host API 37: whether the hub is there, and since when.
export { useKitHubConnection, type KitHubConnection, type KitHubConnectionStatus } from './kit-hub-connection.js'
// Host API 37: the picture of a camera tile, a still that can turn live.
export { KitCameraPicture, type KitCameraLive, type KitCameraPictureProps, type KitCameraPictureState, type KitCameraPictureStatus } from './KitCameraPicture.js'
export { KIT_MAX_LIVE_PICTURES } from './kit-live-slots.js'
// Host API 37: the TV remote of a device, with no sheet of its own.
export { KitRemotePad, type KitRemotePadProps, type KitRemotePadStatus } from './KitRemotePad.js'
