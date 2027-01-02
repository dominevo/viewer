export interface PushKitPluginProps {
  /** Defaults to the team in `ios.appleTeamId`. */
  teamId?: string
  extensionName?: string
  extensionBundleSuffix?: string
  contentExtensionName?: string
  contentExtensionBundleSuffix?: string
  /** Defaults to `group.<bundle id>`. */
  appGroup?: string
  /** Without the team prefix, never a wildcard. Defaults to `<bundle id>.pushkit`. */
  keychainGroup?: string
  servicePrefix?: string
  /** The app's URL scheme a design widget opens; defaults to `scheme` in the expo config. */
  scheme?: string
  /** Relative to the app group container. */
  databasePath?: string
  darwinNotificationName?: string
  categoryId?: string
  /** Category of a push with media and no buttons. Defaults to `<categoryId>-media`; must differ from `categoryId`. */
  mediaCategoryId?: string
  /** Communication-notification style (entitlement + intent type). Default true. */
  communication?: boolean
  deploymentTarget?: string
  /** `com.apple.developer.devicecheck.appattest-environment`. Default `production`; `none` leaves it out. */
  appAttestEnvironment?: 'production' | 'development' | 'none'
  /** Doorbell ring as an incoming call: call-push registration + the `voip` background mode. Default false. */
  ring?: boolean
  /** The Android app's Firebase values (planning#1756): all four, or all empty for "not configured". */
  androidFirebase?: { projectId: string; applicationId: string; apiKey: string; senderId: string }
  /** Household walkie-talkie: a wake is a call push, so the app and the watch take `voip` (no Push to Talk channel). Default false. */
  walkie?: boolean
  /** Add the watchOS app target (companion, `<bundle id>.watchkitapp`). Default false. */
  watch?: boolean
  watchName?: string
  watchDisplayName?: string
  watchBundleSuffix?: string
  /** Default `11.0`. */
  watchDeploymentTarget?: string
  /** 1024 px source of the watch AppIcon, relative to the project root. Default `./assets/images/icon.png`. */
  watchIcon?: string
  /** Add a placeholder iOS WidgetKit extension (`<bundle id>.widgets`). Default false. */
  widgets?: boolean
  widgetsName?: string
  widgetsBundleSuffix?: string
  /** Default `18.0`. */
  widgetsDeploymentTarget?: string
  /** Add a placeholder watchOS WidgetKit extension inside the watch app; requires `watch`. Default false. */
  watchWidgets?: boolean
  watchWidgetsName?: string
  /** Default `<watchBundleSuffix>.widgets`. */
  watchWidgetsBundleSuffix?: string
  /** Default `11.0`. */
  watchWidgetsDeploymentTarget?: string
  /** The caller name when a ring names no camera. Default `Doorbell`. */
  ringCallerLabel?: string
}

export interface PushKitOptions {
  bundleIdentifier: string
  /** Empty when the app has no URL scheme. */
  scheme: string
  teamId: string
  extensionName: string
  extensionBundleSuffix: string
  contentExtensionName: string
  contentExtensionBundleSuffix: string
  appGroup: string
  keychainGroup: string
  servicePrefix: string
  databasePath: string
  darwinNotificationName: string
  categoryId: string
  mediaCategoryId: string
  communication: boolean
  deploymentTarget: string
  appAttestEnvironment: 'production' | 'development' | 'none'
  ring: boolean
  walkie: boolean
  ringCallerLabel: string
  watch: boolean
  watchName: string
  watchDisplayName: string
  watchBundleSuffix: string
  watchDeploymentTarget: string
  watchIcon: string
  widgets: boolean
  widgetsName: string
  widgetsBundleSuffix: string
  widgetsDeploymentTarget: string
  watchWidgets: boolean
  watchWidgetsName: string
  watchWidgetsBundleSuffix: string
  watchWidgetsDeploymentTarget: string
}

export type Entitlements = Record<string, unknown>

export function resolveOptions(
  expoConfig: { scheme?: unknown; ios?: { bundleIdentifier?: string; appleTeamId?: string } },
  props?: PushKitPluginProps,
): PushKitOptions
export function infoPlistKeys(options: PushKitOptions): Record<string, string>
export function liveActivityInfoPlistKeys(options: PushKitOptions): Record<string, boolean>
export function ringInfoPlistKeys(options: PushKitOptions): Record<string, string | boolean>
export function backgroundModes(existing: string[] | undefined, options: PushKitOptions): string[]
export function appEntitlements(existing: Entitlements, options: PushKitOptions): Entitlements
export function extensionEntitlements(options: PushKitOptions): Entitlements
export function extensionInfoPlist(options: PushKitOptions): Record<string, unknown>
export function contentExtensionInfoPlist(options: PushKitOptions): Record<string, unknown>
export function watchSpec(options: PushKitOptions): ExtensionSpec | null
export function watchLocalizedInfoPlist(catalogs: Record<string, unknown>): Record<string, Record<string, string>>
export function infoPlistStringsFile(entries: Record<string, string>): string
export const WATCH_ASSET_CATALOG: string
export function watchAssetContents(iconFileName: string): {
  catalog: Record<string, unknown>
  appIcon: Record<string, unknown>
}
export function watchInfoPlist(options: PushKitOptions): Record<string, unknown>
export interface WidgetSpec extends ExtensionSpec {
  platform: 'ios' | 'watchos'
  deploymentTarget: string
  /** Bundle suffix of the parent app, `null` when the parent is the iOS app. */
  parentSuffix: string | null
  /** Target name of the parent, set when it is not the iOS app. */
  parentName?: string
  /** True when the widget reads the watch app's keychain group (the watch widget, read only). */
  keychain?: boolean
}
export function widgetSpecs(options: PushKitOptions): WidgetSpec[]
export function widgetEntitlements(options: PushKitOptions, spec?: { keychain?: boolean }): Entitlements
export function widgetLocalizedStrings(catalogs: Record<string, unknown>): Record<string, Record<string, string>>
export function designWidgetLocalizedStrings(catalogs: Record<string, unknown>): Record<string, Record<string, string>>
export function calendarWidgetLocalizedStrings(catalogs: Record<string, unknown>): Record<string, Record<string, string>>
export function devicesWidgetLocalizedStrings(catalogs: Record<string, unknown>): Record<string, Record<string, string>>
/** The rows of the widgets that show the weather. */
export function weatherWidgetLocalizedStrings(catalogs: Record<string, unknown>): Record<string, Record<string, string>>
/** The rows of the "To fix" widget (`Widgets/DominevoAttentionWidget.swift`), keyed by the English text of each literal. */
export function attentionWidgetLocalizedStrings(catalogs: Record<string, unknown>): Record<string, Record<string, string>>
/** The literals of the app shortcut widgets, keyed by their English text. */
export function shortcutWidgetLocalizedStrings(catalogs: Record<string, unknown>): Record<string, Record<string, string>>
export function iosWidgetLocalizedStrings(catalogs: Record<string, unknown>): Record<string, Record<string, string>>
export function calendarUsageInfoPlist(catalogs: Record<string, unknown>): Record<string, string>
export function watchEntitlements(options: PushKitOptions): Entitlements
export interface ExtensionSpec {
  name: string
  bundleSuffix: string
  folders: string[]
  infoPlist: Record<string, unknown>
  /** Only the content extension: the storyboard it launches from. */
  storyboard?: { fileName: string; contents: string }
  /** Only the content extension: system frameworks linked explicitly (OTHER_LDFLAGS), as auto-linking drops them. */
  linkFrameworks?: string[]
  /** Only the watch app: folders whose files are bundled as resources, not compiled. */
  resourceFolders?: string[]
}
export function contentExtensionStoryboard(options: PushKitOptions): string
export function extensionSpecs(options: PushKitOptions): ExtensionSpec[]
export const INTENT_ACTIVITY: string
export const COMMUNICATION_ENTITLEMENT: string
export function unique<T>(list: T[]): T[]
