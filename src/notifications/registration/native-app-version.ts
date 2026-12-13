/**
 * The version the hub is told this phone runs. The hub gates richer notifications (more attachments, audio) on it,
 * and that depends on the NATIVE binary (the notification service extension), never on the JS bundle: an OTA bumps
 * the bundle's package version while the binary stays put, so on iOS/Android the binary's runtime version wins.
 */
export interface AppVersionSources {
  readonly os: string
  /** `expo-updates` runtimeVersion: pinned to the native release, fixed across OTAs. */
  readonly runtimeVersion: string | null | undefined
  /** `expoConfig.version`: the bundle's own version, moved by every OTA. */
  readonly bundleVersion: string | null | undefined
}

export function nativeAppVersion(sources: AppVersionSources): string {
  const bundle = sources.bundleVersion ?? ''
  if (sources.os === 'web') return bundle
  const runtime = sources.runtimeVersion?.trim() ?? ''
  return runtime !== '' ? runtime : bundle
}
