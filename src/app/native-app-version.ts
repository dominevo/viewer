/**
 * The version and build of the INSTALLED app, read from the binary itself (planning#909).
 *
 * `Constants.expoConfig.version` is the version of the JS that runs, and moves with every update over the air. The
 * module read here is in every native build already (it comes with the notifications package) and is optional: a
 * binary without it, or a browser, answers `null`, never the JS version.
 */
import { requireOptionalNativeModule } from 'expo-modules-core'

interface ExpoApplicationNative {
  readonly nativeApplicationVersion?: unknown
  readonly nativeBuildVersion?: unknown
}

const native = requireOptionalNativeModule<ExpoApplicationNative>('ExpoApplication')

const text = (value: unknown): string | null => (typeof value === 'string' && value !== '' ? value : null)

export function installedAppVersion(): string | null {
  return text(native?.nativeApplicationVersion)
}

export function installedAppBuild(): string | null {
  return text(native?.nativeBuildVersion)
}
